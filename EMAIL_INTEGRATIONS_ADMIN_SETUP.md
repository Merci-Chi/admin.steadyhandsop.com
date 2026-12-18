# Admin email integrations

This branch adds a read-only Email Integrations section at /merchant-integrations.html#email-integrations (the old /email-integrations.html redirects here). It displays the business profile, provider, authorized email address and saved authorization date. It does not show passwords, access tokens, refresh tokens or encryption keys, and cannot modify client connections.

## Backend
The admin and client portal share Supabase project glonbvrcudwuzjundrii. Apply the portal's supabase/email-account-connect-setup.sql first if you have not already done so. No additional SQL is necessary. Keep the underlying connections table inaccessible to anon and authenticated roles.

Deploy the new Edge Function:
```
supabase functions deploy admin-email-integrations --project-ref glonbvrcudwuzjundrii
```
Leave JWT verification enabled if the gateway accepts the project's user JWTs. The function also checks the JWT with Auth and requires an active ADMIN entry in team_permissions on every request. It uses service role only server-side, queries only the four non-secret fields, and sends a no-store response. Configure no additional secrets.

Check that test admin can retrieve saved rows; unauthenticated and inactive/non-admin users must be denied. Verify the response never contains credential fields. Authorization saved is a database record, not a real-time provider health check or evidence that sending is configured.

The Git branch must be merged and deployed before the live admin site displays the combined page. The backend has not been deployed by this commit. No changes to existing merchant integration or secrets vault.
