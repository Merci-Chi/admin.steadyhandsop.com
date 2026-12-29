// Admin-only authentication gate for admin.steadyhandsop.com
(() => {
  if (location.pathname.endsWith('/login.html') || window.steadyHandsRedirecting) return;
  const workspaceHost=window.steadyHandsWorkspaceHost;
  function returnToLogin() {
    if(!workspaceHost?.authLostFrom(window))location.replace('login.html');
  }

  const ADMIN_ROLE = 'ADMIN';
  const CHECK_TIMEOUT_MS = 30000;
  let attempt = 0;
  document.documentElement.classList.add('auth-checking');

  function escapeHtml(value) {
    const div = document.createElement('div');
    div.textContent = String(value || '');
    return div.innerHTML;
  }

  function showCheckError(message) {
    document.documentElement.classList.remove('auth-checking');
    document.body.innerHTML = `
      <main class="admin-access-screen">
        <section class="admin-access-card">
          <div class="admin-access-icon"><i data-lucide="shield-alert"></i></div>
          <h1>Unable to verify administrator access</h1>
          <p>${escapeHtml(message || 'The sign-in check could not finish. Your account has not been signed out.')}</p>
          <button type="button" id="adminAccessRetry">Try again</button>
          <button type="button" id="adminAccessSignOut">Return to sign in</button>
        </section>
      </main>`;
    window.lucide?.createIcons();
    document.getElementById('adminAccessRetry')?.addEventListener('click', () => location.reload());
    document.getElementById('adminAccessSignOut')?.addEventListener('click', async () => {
      try { await window.steadyHandsCRMClient?.auth.signOut(); } catch (error) {
        console.warn('Admin sign-out failed:', error);
      }
      returnToLogin();
    });
  }

  function withTimeout(promise, label) {
    let timer;
    return Promise.race([
      Promise.resolve(promise),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + ' timed out. Check your connection and try again.')), CHECK_TIMEOUT_MS);
      })
    ]).finally(() => clearTimeout(timer));
  }

  async function runAdminAccessCheck() {
    const currentAttempt = ++attempt;
    const loading = document.createElement('main');
    loading.className = 'admin-access-screen';
    loading.style.cssText = 'position:fixed;inset:0;z-index:9999';
    loading.innerHTML = '<section class="admin-access-card" role="status" aria-live="polite"><h1>Checking administrator access…</h1><p id="adminAccessProgress">Connecting to your workspace. Please stay on this page.</p></section>';
    document.body.appendChild(loading);
    try {
      // Only the active same-origin workspace panel can borrow the already
      // initialized Supabase client. Every panel still verifies a fresh active
      // ADMIN permission against the server before its data is displayed.
      const workspaceClient=workspaceHost?.clientFor(window);
      if (!workspaceClient && !window.supabase && !window.steadyHandsCRMClient) throw new Error('Sign-in library unavailable. Reload the page.');
      const client = workspaceClient || window.steadyHandsCRMClient || window.supabase.createClient(
        'https://glonbvrcudwuzjundrii.supabase.co',
        'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr',
        { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
      );
      window.steadyHandsCRMClient = client;

      const { data: sessionData, error: sessionError } = await withTimeout(
        client.auth.getSession(), 'Session check'
      );
      if (sessionError) throw sessionError;
      if (currentAttempt !== attempt) return;
      const session = sessionData?.session;
      if (!session?.user?.id) {
        returnToLogin();
        return;
      }

      // Query RLS-protected permissions with the authenticated session token.
      // An abortable network request avoids a stalled Supabase query hanging the app.
      let permission;
      for (let retry = 0; retry < 3; retry++) {
       const controller = new AbortController();
       const permissionTimer = setTimeout(() => controller.abort(), 15000);
       try {
        const params = new URLSearchParams({
          select: 'role,active',
          user_id: 'eq.' + session.user.id,
          limit: '1'
        });
        const response = await fetch(
          'https://glonbvrcudwuzjundrii.supabase.co/rest/v1/team_permissions?' + params.toString(),
          {
            headers: {
              apikey: 'sb_publishable_VZbed_uuOXSE744UrAfHXw_z2xDdYtr',
              Authorization: 'Bearer ' + session.access_token,
              Accept: 'application/json'
            },
            cache: 'no-store',
            signal: controller.signal
          }
        );
        if (!response.ok) {
          const details = await response.text();
          const error = new Error('Permission request failed (' + response.status + '): ' + details.slice(0, 240));
          error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
          throw error;
        }
        const rows = await response.json();
        permission = Array.isArray(rows) ? rows[0] : null;
        break;
       } catch (error) {
        const transient = error?.name === 'AbortError' || error instanceof TypeError || error?.retryable;
        if (transient && retry < 2) {
          document.getElementById('adminAccessProgress').textContent = 'The connection is slow. Retrying access check (' + (retry + 2) + ' of 3)…';
          continue;
        }
        if (error?.name === 'AbortError') throw new Error('Permission check is still unavailable after three attempts. Please try again shortly.');
        throw error;
       } finally {
        clearTimeout(permissionTimer);
       }
      }

      if (currentAttempt !== attempt) return;

      if (permission?.active !== true ||
          String(permission?.role || '').toUpperCase() !== ADMIN_ROLE) {
        showCheckError('Unauthorized — this account does not have active ADMIN access.');
        return;
      }

      window.steadyHandsAdminSession = { user: session.user, permission };
      loading.remove();
      document.documentElement.classList.remove('auth-checking');
      window.dispatchEvent(new CustomEvent('steadyhands:admin-ready', {
        detail: window.steadyHandsAdminSession
      }));
    } catch (error) {
      if (currentAttempt !== attempt) return;
      console.error('Admin access check failed:', error);
      showCheckError(error?.message || 'Unable to verify administrator access.');
    }
  }

  // Begin when the DOM is usable; each async operation has its own timeout.
  // A fixed page-load timer previously replaced the dashboard during slow sign-ins.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runAdminAccessCheck, { once: true });
  } else {
    runAdminAccessCheck();
  }
})();

/* Steady Hands shared support reporting (safe diagnostic categories only). */
;(()=>{if(window.SHSupport||window.__shSupportLoading)return;window.__shSupportLoading=true;const s=document.createElement('script');s.src='/support-reporter.js?v=20261229-support-v1';s.async=true;s.onerror=()=>{window.__shSupportLoading=false};(document.head||document.documentElement)?.appendChild?.(s)})();
