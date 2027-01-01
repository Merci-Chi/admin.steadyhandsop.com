/* Shared allowlist for the persistent admin workspace. */
(() => {
  'use strict';
  const pages = new Set([
    'email-center.html','email-automations.html','newsletters.html','welcome-letters.html','email-settings.html',
    'social-media.html','marketing.html','index.html','category.html','admin.html','users.html','status.html','onboarding.html','agreement-actions.html',
    'client-websites.html','client-reviews.html','client-integrations.html','client-directory.html','clients.html','secrets.html','merchant-integrations.html','integrations.html',
    'preview-access.html','leads.html','requests.html','developer-requests.html','support-tickets.html',
    'bookings.html','develop.html','activity.html','work-hours.html','call-management.html','skills.html',
    'earnings.html','company-analytics.html','deals.html','pipeline.html','payouts.html','phones.html',
    'login-activity.html','audit.html','system.html','account.html','call.html','terms.html','terms-policies.html',
    'salesperson-progress.html','tasks.html',
    'action-center.html','company-calendar.html','follow-ups.html','dnc.html','data-management.html','finance-overview.html','finance-payments.html','finance-subscriptions.html','finance-expenses.html','client-documents.html'
  ]);
  const base = new URL('./',location.href);
  function normalize(value) {
    try {
      if(typeof value!=='string'||!value.trim())return null;
      const url = new URL(value,base);
      if(url.origin!==base.origin || !url.pathname.startsWith(base.pathname))return null;
      const name=url.pathname.slice(base.pathname.length)||'index.html';
      if(name==='other-actions.html'){url.searchParams.delete('standalone');return 'agreement-actions.html'+url.search+'#questionnaires';}
      if(name==='training.html'){url.searchParams.delete('standalone');return 'onboarding.html'+url.search+'#training';}
      if(name==='email-integrations.html')return 'merchant-integrations.html#email-integrations';
      if(!pages.has(name))return null;
      if(name==='category.html'&&!['requests','team','sales','clients','communications','finance','development','settings'].includes(url.searchParams.get('group')))return null;
      url.searchParams.delete('standalone');
      return name+url.search+url.hash;
    } catch {return null;}
  }
  function workspaceURL(route) {
    const url=new URL('workspace.html',base);
    url.searchParams.set('route',normalize(route)||'index.html');
    return url.href;
  }
  function clickable(event,anchor) {
    return !!anchor && !event.defaultPrevented && event.button===0 &&
      !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey &&
      !anchor.hasAttribute('download') && (!anchor.target||anchor.target==='_self');
  }
  window.SteadyHandsRoutes={normalize,workspaceURL,clickable};
})();

