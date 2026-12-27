# Soko Huru AI HQ

Private, mobile-first HQ frontend hosted on GitHub Pages with a separate Netlify Functions API. The existing Firebase Authentication and Realtime Database remain the source of truth.

## Hosting layout
- Frontend: GitHub Pages at https://sokohuru.github.io/Hq/
- API: Netlify Functions, routed under /api/hq/*
- Identity and data: existing Firebase project admin-sokohuru

The frontend uses same-origin API requests. For production, configure a Netlify site at the HQ custom domain or use the Netlify site URL and update the frontend API base URL/CORS allowlist consistently. GitHub Pages cannot proxy requests to Netlify; the /api/hq route in netlify.toml works only when the page itself is served by Netlify. **Therefore deploy the HQ frontend and functions together on Netlify** (GitHub remains the source repository and GitHub Pages workflow may be disabled after Netlify is verified).

## Netlify setup (no Firebase Blaze required)
1. Import the `sokohuru/Hq` repository into Netlify.
2. Build settings: publish directory `.`; functions directory `netlify/functions`; no build command required.
3. In Netlify site environment variables, add:
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete Firebase service-account JSON (single-line JSON is easiest).
   - `OWNER_UID`: the founder's Firebase Authentication UID.
   - `HQ_ALLOWED_ORIGIN`: the exact deployed Netlify site origin, e.g. `https://your-site-name.netlify.app` (no trailing slash).
   - Set variable scope to Functions and deploy contexts as required.
4. Obtain the service-account JSON from Firebase Console → Project settings → Service accounts → Generate new private key. Store it only in Netlify environment variables; never commit it, put it in the frontend, or paste it into chat.
5. Redeploy the site after setting variables.
6. Sign in to HQ using the existing Firebase Email/Password account. If it is the configured owner account, use **Activate owner HQ access**, then sign out and sign in again.
7. Test login, read-only business snapshot, task creation, and unauthorised access before operational use.

## API endpoints
- `POST /api/hq/bootstrap`: only the UID configured as `OWNER_UID` can set its own `admin` and `aiHq` custom claims.
- `POST /api/hq/read`: reads limited product, seller and order summaries from Realtime Database.
- `POST /api/hq/workspace`: reads HQ-owned tasks, approvals, reports, drafts and audit entries.
- `POST /api/hq/write`: creates only task, report, content_draft or approval_request records.

Every protected request verifies a Firebase ID token server-side (including revocation check) and checks custom claims. API calls are restricted to the configured HQ web origin. Customer contact/address data, seller/rider PINs and private notes are excluded from business snapshots. This API cannot directly alter orders, payments, stock, prices, refunds, payouts or user roles.

## Important deployment note
The GitHub Pages site does not execute Netlify Functions and cannot use Netlify rewrite rules. Netlify must serve both the HQ static files and the Functions from the same origin. Keep GitHub as source control; after confirming Netlify deployment, turn off the GitHub Pages deployment workflow or clearly label its URL as the static preview.

## Existing Firebase Cloud Functions
The old `functions/` folder is retained as a reference only and is not deployed by Netlify. Do not run `firebase deploy --only functions` for this alternative architecture. No Firebase billing-plan upgrade is required for this Netlify API design, but Netlify function usage is subject to its current plan limits.

## Security
- Never commit service-account credentials, database exports, AI provider keys or generated environment files.
- Keep Firebase Realtime Database rules restrictive; HQ accesses data through the server.
- Treat M-Pesa evidence as verified only when confirmed in authoritative payment records.
- Refunds, payouts, transfers, financial changes, public publishing, sensitive customer-data access and policy changes remain founder-approval actions.
