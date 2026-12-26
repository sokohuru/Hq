# Soko Huru HQ

Mobile-first command centre for the existing Soko Huru Firebase project.

## Deployment
GitHub Actions deploys the static app to GitHub Pages on pushes to `main`.
Expected URL: https://sokohuru.github.io/Hq/

If Pages is not enabled automatically, open Settings → Pages and select GitHub Actions as the build and deployment source.

## Firebase connection
Uses the existing Firebase project `admin-sokohuru` and Realtime Database. The browser uses Firebase Authentication for sign-in and callable Cloud Functions for all HQ business data access. It does not read the database directly.

## Important status
The static front end is deployed separately from the secure backend. The following callable functions must be deployed to Firebase before live dashboards and HQ saves work:
- `aiHqRead`
- `aiHqWrite`
- `bootstrapOwnerClaims`

Backend source is maintained in the existing Admin repository's `security-migration-staging` branch under `functions/`. Deploying Cloud Functions requires the Firebase project to use the Blaze billing plan. Do not put service-account keys, AI provider keys or other secrets in this public repository.

## Security
HQ is designed for read-only operational monitoring and saving HQ-owned drafts/tasks/reports. It deliberately excludes customer contact/address data and private staff information. It cannot directly change orders, payments, stock, prices, refunds or payouts.
