# Preview developer requests
1. Run supabase/migrations/202612080005_preview_developer_requests.sql in project glonbvrcudwuzjundrii.
2. Create/deploy the Edge Function preview-developer-request with supabase/functions/preview-developer-request/index.ts. Disable Verify JWT (public website visitors are not authenticated). Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
3. Open a website preview and send a test message. Open https://admin.steadyhandsop.com/developer-requests.html as an active ADMIN.
Public submission uses a service-only RPC, input validation, honeypot, and IP-derived rate limiting. This is not CAPTCHA; add a challenge provider if abuse occurs. Developer assignment defaults to Kiara. No automatic email/SMS notifications are sent.
