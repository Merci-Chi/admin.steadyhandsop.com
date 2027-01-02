# Social media workspace

Marketing → Social Media uses the existing Upload-Post profile default. Both platforms are individually checked against the exact Instagram handle (@steadyhandsop) and Facebook Page ID (1439095632612436). The Publishing Calendar remains at marketing.html.

The business owner can activate the integration directly in Social Media → Set up connection. Copy a key from the existing Upload-Post dashboard's API Keys area and paste it into the write-only password field. The server authenticates the active ADMIN, checks the owner's email, checks the exact provider profile, verifies at least one account responds, and saves only a validated key inside the encrypted Supabase Vault, named sh_admin_upload_post_api_key. The existing UPLOAD_POST_API_KEY Edge Function secret is the fallback. Neither credential is returned to a browser. Service-role-only, SECURITY INVOKER RPCs provide the key to admin-social and admin-marketing; anon and authenticated have no execute access.

The admin-social function limits comments, inbox, and analytics to the selected connected accounts; replies require owner access, and inbox text sends require an existing conversation with a recent incoming message. Meta and provider permission/plan limits still apply; use Meta Business Suite for other actions.

The Las Vegas prospect tracker is independent of the provider connection. It uses the RLS-protected admin_social_prospects table seeded with 50 candidate Instagram handles. Facebook prospects may be added manually. Follow/contact status is recorded manually and is not verified by Meta; there is no automated following or unsolicited messaging.

The portal uses its explicit light/dark theme (not the OS preference), locally hosted brand icons, responsive filters and paginated prospect records. To deploy, include the social provider key migration and deploy both Edge Functions with JWT verification enabled.

## Direct Meta (optional)

The existing Steady Hands Marketing Meta app (ID 1150225441398545) supports read access to the pinned Facebook Page and linked Instagram business account (ID 17841421941184601). The site can use a dedicated, limited Meta credential in the server-only Edge Function secret `META_SOCIAL_ACCESS_TOKEN`. Configure it only through official Meta and Supabase credential controls; do not commit tokens. The server verifies both account identities and separately checks their post lists. Social Media then displays direct Meta Posts and current account counts. Direct Meta is intentionally read-only until further permissions, review, and publishing workflows are configured. Use Meta Business Suite for inbox, comments and publishing; Upload-Post publishing remains a separate existing integration. Without this secret, the existing Upload-Post integration continues unchanged.
