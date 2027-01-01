# Social media workspace

Marketing → Social Media uses the existing Upload-Post profile default. Both platforms are individually checked against the exact Instagram handle (@steadyhandsop) and Facebook Page ID (1439095632612436). The Publishing Calendar remains at marketing.html.

The business owner can activate the integration directly in Social Media → Set up connection. Copy a key from the existing Upload-Post dashboard's API Keys area and paste it into the write-only password field. The server authenticates the active ADMIN, checks the owner's email, checks the exact provider profile, verifies at least one account responds, and saves only a validated key inside the encrypted Supabase Vault, named sh_admin_upload_post_api_key. The existing UPLOAD_POST_API_KEY Edge Function secret is the fallback. Neither credential is returned to a browser. Service-role-only, SECURITY INVOKER RPCs provide the key to admin-social and admin-marketing; anon and authenticated have no execute access.

The admin-social function limits comments, inbox, and analytics to the selected connected accounts; replies require owner access, and inbox text sends require an existing conversation with a recent incoming message. Meta and provider permission/plan limits still apply; use Meta Business Suite for other actions.

The Las Vegas prospect tracker is independent of the provider connection. It uses the RLS-protected admin_social_prospects table seeded with 50 candidate Instagram handles. Facebook prospects may be added manually. Follow/contact status is recorded manually and is not verified by Meta; there is no automated following or unsolicited messaging.

The portal uses its explicit light/dark theme (not the OS preference), locally hosted brand icons, responsive filters and paginated prospect records. To deploy, include the social provider key migration and deploy both Edge Functions with JWT verification enabled.
