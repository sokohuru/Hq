import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

const PROJECT_ID = "admin-sokohuru";
const DATABASE_URL = "https://admin-sokohuru-default-rtdb.firebaseio.com";
const ALLOWED_ORIGIN = new URL(process.env.HQ_ALLOWED_ORIGIN || "https://sokohuru.github.io").origin;
let app;

function adminApp() {
  if (app) return app;
  if (getApps().length) { app = getApps()[0]; return app; }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON environment variable.");
  const credentials = JSON.parse(raw);
  app = initializeApp({ credential: cert(credentials), projectId: PROJECT_ID, databaseURL: DATABASE_URL });
  return app;
}
const json = (statusCode, body, origin = ALLOWED_ORIGIN) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  },
  body: JSON.stringify(body)
});
const text = (value, max = 12000) => {
  if (typeof value !== "string" || value.length > max) {
    const error = new Error("Invalid or oversized text field."); error.statusCode = 400; throw error;
  }
  return value.trim();
};
async function authenticate(event, ownerBootstrap = false) {
  const header = event.headers?.authorization || event.headers?.Authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) { const e = new Error("Missing Firebase ID token."); e.statusCode = 401; throw e; }
  const decoded = await getAuth(adminApp()).verifyIdToken(match[1], true);
  if (ownerBootstrap) {
    if (!process.env.OWNER_UID || decoded.uid !== process.env.OWNER_UID) {
      const e = new Error("Only the configured owner may activate HQ access."); e.statusCode = 403; throw e;
    }
  } else if (decoded.admin !== true || decoded.aiHq !== true) {
    const e = new Error("AI HQ access is not authorised."); e.statusCode = 403; throw e;
  }
  return decoded;
}
async function businessRead() {
  const db = getDatabase(adminApp());
  const [productsSnap, sellersSnap, ordersSnap] = await Promise.all([
    db.ref("sh_products").get(), db.ref("sh_sellers").get(), db.ref("sh_orders").get()
  ]);
  const products = productsSnap.exists() ? Object.entries(productsSnap.val()).map(([id,p]) => ({
    id, name:String(p?.name||"").slice(0,160), category:String(p?.category||"").slice(0,80),
    price:Number(p?.price||0), stock:Number(p?.stock||0), sold:Number(p?.sold||0), sellerId:String(p?.sellerId||"")
  })) : [];
  const sellers = sellersSnap.exists() ? Object.entries(sellersSnap.val()).map(([id,s]) => ({
    id, name:String(s?.name||"").slice(0,120), category:String(s?.category||"").slice(0,80),
    location:String(s?.location||"").slice(0,160), status:String(s?.status||"unknown").slice(0,32)
  })) : [];
  const orders = ordersSnap.exists() ? Object.entries(ordersSnap.val()).map(([id,o]) => ({
    id, date:o?.date||null, status:String(o?.status||"unknown").slice(0,40),
    paymentStatus:String(o?.paymentStatus||"unknown").slice(0,40),
    subtotal:Number(o?.subtotal||0), deliveryFee:Number(o?.deliveryFee||0),
    itemCount:o?.items && typeof o.items==="object" ? Object.keys(o.items).length : 0
  })) : [];
  return { generatedAt:new Date().toISOString(), products, sellers, orders };
}
async function readRecent(db, path, limit=100) {
  const snap=await db.ref(path).orderByChild("createdAt").limitToLast(limit).get();
  if(!snap.exists()) return [];
  return Object.entries(snap.val()).map(([id,value])=>({id,...value}))
    .sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0));
}
async function workspaceRead() {
  const db=getDatabase(adminApp());
  const [tasks,approvals,reports,drafts,audit]=await Promise.all([
    readRecent(db,"ai_hq/tasks"),readRecent(db,"ai_hq/approval_requests"),
    readRecent(db,"ai_hq/reports"),readRecent(db,"ai_hq/content_drafts"),readRecent(db,"ai_hq/audit",50)
  ]);
  return {tasks,approvals,reports,drafts,audit};
}
async function writeRecord(uid, body) {
  const kind=body?.kind;
  if(!["task","report","content_draft","approval_request"].includes(kind)){
    const e=new Error("Unsupported HQ record type.");e.statusCode=400;throw e;
  }
  const title=text(body.title,180),content=text(body.content,12000);
  const now=Date.now();
  const record={title,content,createdAt:now,updatedAt:now,createdBy:uid,status:kind==="approval_request"?"pending_approval":"draft"};
  if(kind==="approval_request"){
    record.requestedAction=text(body.requestedAction||"unspecified",120);
    record.reason=text(body.reason||"",1000);
    record.requiresFounderApproval=true;
  }
  const db=getDatabase(adminApp()),ref=db.ref("ai_hq").child(kind+"s").push();
  await ref.set(record);
  await db.ref("ai_hq/audit").push({actorUid:uid,action:"create_"+kind,recordId:ref.key,at:now});
  return {ok:true,id:ref.key,status:record.status};
}
export const handler = async (event) => {
  const origin=event.headers?.origin||"";
  if(origin!==ALLOWED_ORIGIN) return json(403,{error:"Origin not allowed."},ALLOWED_ORIGIN);
  if(event.httpMethod==="OPTIONS") return {statusCode:204,headers:{"Access-Control-Allow-Origin":ALLOWED_ORIGIN,"Access-Control-Allow-Headers":"Content-Type, Authorization","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"}};
  if(event.httpMethod!=="POST") return json(405,{error:"Method not allowed."});
  try {
    const action=(event.path||"").split("/").filter(Boolean).pop();
    if(!["bootstrap","read","workspace","write"].includes(action)) return json(404,{error:"Unknown HQ endpoint."});
    if((event.body||"").length>30000) return json(413,{error:"Request too large."});
    const body=event.body?JSON.parse(event.body):{};
    if(action==="bootstrap"){
      const decoded=await authenticate(event,true);
      const auth=getAuth(adminApp()),user=await auth.getUser(decoded.uid);
      await auth.setCustomUserClaims(decoded.uid,{...(user.customClaims||{}),admin:true,aiHq:true});
      return json(200,{ok:true,message:"Owner claims assigned. Sign out and sign in again."});
    }
    const decoded=await authenticate(event,false);
    if(action==="read") return json(200,await businessRead());
    if(action==="workspace") return json(200,await workspaceRead());
    return json(200,await writeRecord(decoded.uid,body));
  } catch(error) {
    console.error("Soko Huru HQ API error:",error?.message||"unknown");
    return json(error.statusCode||400,{error:error.statusCode?error.message:"HQ API request failed. Check Netlify environment variables and function logs."});
  }
};
