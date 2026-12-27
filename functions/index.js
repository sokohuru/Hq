"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineString } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { getAuth } = require("firebase-admin/auth");

initializeApp({ databaseURL: "https://admin-sokohuru-default-rtdb.firebaseio.com" });
const OWNER_UID = defineString("OWNER_UID", { description: "Firebase Auth UID of the Soko Huru owner" });

function requireHq(context) {
  const token = context.auth && context.auth.token;
  if (!context.auth || token.admin !== true || token.aiHq !== true) {
    throw new HttpsError("permission-denied", "AI Headquarters access is not authorised.");
  }
  return context.auth.uid;
}

function clean(value, max = 12000) {
  if (typeof value !== "string" || value.length > max) {
    throw new HttpsError("invalid-argument", "Text field is invalid or too long.");
  }
  return value.trim();
}

/**
 * Run once by the owner after setting OWNER_UID during deployment.
 * It grants only the owner the admin + aiHq custom claims.
 * It does not expose a general-purpose role-management endpoint.
 */
exports.bootstrapOwnerClaims = onCall({ region: "us-central1" }, async (request) => {
  if (!request.auth || request.auth.uid !== OWNER_UID.value()) {
    throw new HttpsError("permission-denied", "Only the configured owner can bootstrap claims.");
  }
  const auth = getAuth();
  const user = await auth.getUser(request.auth.uid);
  await auth.setCustomUserClaims(request.auth.uid, {
    ...(user.customClaims || {}),
    admin: true,
    aiHq: true
  });
  return { ok: true, message: "Owner admin and AI HQ claims assigned. Sign out and sign in again." };
});

/**
 * Read-only business intelligence view. Customer contact/address data,
 * seller/rider PINs, commissions and private notes are deliberately omitted.
 */
exports.aiHqRead = onCall({ region: "us-central1" }, async (request) => {
  requireHq(request);
  const db = getDatabase();
  const [productsSnap, sellersSnap, ordersSnap] = await Promise.all([
    db.ref("sh_products").get(),
    db.ref("sh_sellers").get(),
    db.ref("sh_orders").get()
  ]);

  const products = productsSnap.exists() ? Object.entries(productsSnap.val()).map(([id, p]) => ({
    id, name: p.name || "", category: p.category || "", price: Number(p.price || 0),
    stock: Number(p.stock || 0), sold: Number(p.sold || 0), sellerId: p.sellerId || ""
  })) : [];

  const sellers = sellersSnap.exists() ? Object.entries(sellersSnap.val()).map(([id, s]) => ({
    id, name: s.name || "", category: s.category || "", location: s.location || "",
    status: s.status || "unknown"
  })) : [];

  const orders = ordersSnap.exists() ? Object.entries(ordersSnap.val()).map(([id, o]) => ({
    id, date: o.date || null, status: o.status || "unknown",
    paymentStatus: o.paymentStatus || "unknown",
    subtotal: Number(o.subtotal || 0), deliveryFee: Number(o.deliveryFee || 0),
    itemCount: o.items && typeof o.items === "object" ? Object.keys(o.items).length : 0
  })) : [];

  return { generatedAt: new Date().toISOString(), products, sellers, orders };
});

/**
 * AI HQ can write its own work products, but not live orders, balances,
 * payouts, commissions, product prices, stock, user roles or payment state.
 * Founder-sensitive actions are recorded as pending approval requests.
 */
exports.aiHqWrite = onCall({ region: "us-central1" }, async (request) => {
  const uid = requireHq(request);
  const body = request.data || {};
  const kind = body.kind;
  const allowed = ["task", "report", "content_draft", "approval_request"];
  if (!allowed.includes(kind)) throw new HttpsError("invalid-argument", "Unsupported AI HQ record type.");

  const title = clean(body.title, 180);
  const content = clean(body.content, 12000);
  const record = {
    title, content, createdAt: Date.now(), updatedAt: Date.now(),
    createdBy: uid, status: kind === "approval_request" ? "pending_approval" : "draft"
  };
  if (kind === "approval_request") {
    record.requestedAction = clean(body.requestedAction || "unspecified", 120);
    record.reason = clean(body.reason || "", 1000);
    record.requiresFounderApproval = true;
  }
  const ref = getDatabase().ref("ai_hq").child(kind + "s").push();
  await ref.set(record);
  await getDatabase().ref("ai_hq/audit").push({
    actorUid: uid, action: "create_" + kind, recordId: ref.key, at: Date.now()
  });
  return { ok: true, id: ref.key, status: record.status };
});


/**
 * One-time safe seller-profile migration. Copies only approved public fields
 * from legacy sh_sellers records into sh_sellers_public. Original records are
 * deliberately retained for rollback and private admin operations.
 */
exports.migrateSellerPublicProfiles = onCall({ region: "us-central1" }, async (request) => {
  requireHq(request);
  const db = getDatabase();
  const snap = await db.ref("sh_sellers").get();
  const legacy = snap.exists() ? snap.val() : {};
  const updates = {};
  for (const [id, s] of Object.entries(legacy)) {
    if (!s || typeof s !== "object") continue;
    updates["sh_sellers_public/" + id] = {
      id,
      name: String(s.name || "").slice(0, 120),
      category: String(s.category || "").slice(0, 80),
      location: String(s.location || "").slice(0, 160),
      pic: typeof s.pic === "string" ? s.pic : "",
      online: s.online === true,
      tagline: String(s.tagline || "").slice(0, 240),
      whatsapp: "", // Never publish a seller phone number without explicit consent.
      status: String(s.status || "active").slice(0, 32)
    };
  }
  if (Object.keys(updates).length) await db.ref().update(updates);
  return { ok: true, migrated: Object.keys(updates).length, sourceRetained: true };
});


/** Read HQ-owned work records for the authenticated founder workspace. */
exports.aiHqWorkspaceRead = onCall({ region: "us-central1" }, async (request) => {
  requireHq(request);
  const db = getDatabase();
  const readRecent = async (path, limit = 100) => {
    const snap = await db.ref(path).orderByChild("createdAt").limitToLast(limit).get();
    if (!snap.exists()) return [];
    return Object.entries(snap.val()).map(([id, value]) => ({ id, ...value }))
      .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  };
  const [tasks, approvals, reports, drafts, audit] = await Promise.all([
    readRecent("ai_hq/tasks"), readRecent("ai_hq/approval_requests"),
    readRecent("ai_hq/reports"), readRecent("ai_hq/content_drafts"),
    readRecent("ai_hq/audit", 50)
  ]);
  return { tasks, approvals, reports, drafts, audit };
});
