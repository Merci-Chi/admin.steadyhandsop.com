# Marketing workspace setup

The Marketing rail opens `marketing.html` inside the existing admin workspace. No new database tables or changes to existing social accounts are required.

## Connect the existing Upload-Post account

1. Sign in at https://app.upload-post.com using the existing account. Generate an API key from its dashboard.
2. In the Steady Hands Supabase project (`glonbvrcudwuzjundrii`), open Edge Functions > Secrets and create `UPLOAD_POST_API_KEY`. Paste the key value there only. Never commit the key or expose it in browser JavaScript.
3. Open https://admin.steadyhandsop.com/marketing.html and click Refresh. The page verifies profile `default`, the pinned Facebook Page ID `1439095632612436`, and Instagram handle `steadyhandsop`. An account mismatch fails closed.

## Function and permissions

The `admin-marketing` Supabase Edge Function requires valid user authentication and a current active ADMIN permission. Only the existing owner account can change the queue. CORS is restricted to the admin site. Provider requests use the secret from the server environment. No provider secrets are returned to browsers. Deploy the source under `supabase/functions/admin-marketing/index.ts` using JWT verification.

## Features

- Live scheduled posts, monthly calendar, date and platform filters, signed media previews, and per-platform publishing history.
- Schedule a photo or carousel (up to 10 JPG/PNG files) or a reel (MP4/MOV), maximum 20 MB total. Schedule only: future time in America/Los_Angeles. Explicit confirmation and provider idempotency keys; no automatic retry or immediate publication.
- Reschedule or cancel an existing unstarted Facebook/Instagram job, with confirmation. The server checks job ownership and editability.
- Show Facebook, Instagram and Google Business connection status. Google Business is read only in this module. Following accounts is not supported by this publishing API; use the existing social Page directly.

The live connection is not verified until the website has its own server credential. Existing schedules should appear without being recreated. If an upload times out, check the queue before retrying.

## Tests

Run `node --test tests/marketing.test.mjs` with Node 24. Tests mock external calls and never post to social platforms.
