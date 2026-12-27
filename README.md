# Soko Huru HQ

Mobile-first command centre for the existing Soko Huru Firebase project.

## Web deployment
GitHub Actions deploys the static app to GitHub Pages on pushes to `main`.
Expected URL: https://sokohuru.github.io/Hq/

## Firebase project
HQ targets the existing Firebase project `admin-sokohuru` and its Realtime Database. The browser must use Firebase Authentication and callable Cloud Functions; it must not read the database directly.

## Cloud Functions
The `functions/` directory contains:
- `aiHqRead`: authenticated, read-only operational summary.
- `aiHqWrite`: saves HQ-owned tasks, reports, content drafts and founder approval requests.
- `bootstrapOwnerClaims`: grants HQ claims only to the configured owner UID.
- `migrateSellerPublicProfiles`: copies approved public seller fields while retaining source records.

Before deploying:
1. Confirm the Firebase project and Realtime Database backup.
2. Enable Firebase Authentication and create/verify the founder's sign-in account.
3. Set the deployment parameter `OWNER_UID` to the founder's Firebase Auth UID. Do not commit the generated `.env.admin-sokohuru` file.
4. Review the current Realtime Database rules and verify they protect private records.
5. Deploy from a trusted environment with Firebase project access: `firebase deploy --only functions --project admin-sokohuru`.
6. Sign in as the founder and invoke `bootstrapOwnerClaims` once. Sign out and sign back in to refresh the ID token.
7. Test unauthorised access and the callable functions before enabling the live HQ dashboard.

Cloud Functions deployment requires an eligible Firebase billing plan. Never commit service-account keys, AI provider keys, database exports or generated environment files.

## Security boundaries
HQ is designed for read-only operational monitoring and saving HQ-owned drafts/tasks/reports. It deliberately excludes customer contact/address data and private staff information. It cannot directly change orders, payments, stock, prices, refunds or payouts. Founder-sensitive actions must remain approval requests until separately implemented and authorised.

## Current implementation status
The HQ web shell and Cloud Functions source are present. Firebase Authentication, deployed callable functions, live data rendering and persistent task/approval UI must each be verified before HQ is considered fully connected.
