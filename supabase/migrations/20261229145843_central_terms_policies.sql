-- Central legal document editor. Existing signed agreements and legal pages
-- remain unchanged. A draft is never public until an administrator publishes it.
create table public.sh_policy_documents (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(trim(title)) between 1 and 180),
 sites text[] not null check (cardinality(sites) between 1 and 10 and sites <@ array['main','admin','email','portal','outreach','team','onboard','training','demo','checkout']::text[]),
 source_url text check (source_url is null or source_url ~ '^https://([a-z]+\.)?steadyhandsop\.com/'),
 source_version text,
 document_kind text not null default 'policy' check(document_kind in ('policy','reference')),
 draft_content text not null default '' check(length(draft_content)<=150000),
 request_ack boolean not null default false,
 archived boolean not null default false,
 revision bigint not null default 0,
 updated_at timestamptz not null default now(),
 created_by uuid default auth.uid()
);
create table public.sh_policy_versions (
 id uuid primary key default gen_random_uuid(),
 document_id uuid not null references public.sh_policy_documents(id),
 version_no integer not null check(version_no>0),
 title text not null,
 sites text[] not null check(cardinality(sites) between 1 and 10 and sites <@ array['main','admin','email','portal','outreach','team','onboard','training','demo','checkout']::text[]),
 content text not null check(length(trim(content)) between 1 and 150000),
 request_ack boolean not null default false,
 published_at timestamptz not null default now(),
 published_by uuid default auth.uid(),
 unique(document_id,version_no),
 unique(document_id,id)
);
create table public.sh_policy_current (
 document_id uuid primary key references public.sh_policy_documents(id),
 version_id uuid not null unique,
 foreign key(document_id,version_id) references public.sh_policy_versions(document_id,id)
);
create table public.sh_policy_acknowledgments (
 version_id uuid not null references public.sh_policy_versions(id),
 user_id uuid not null default auth.uid(),
 acknowledged_at timestamptz not null default now(),
 primary key(version_id,user_id)
);
create index sh_policy_ack_user_idx on public.sh_policy_acknowledgments(user_id);
alter table public.sh_policy_documents enable row level security;
alter table public.sh_policy_versions enable row level security;
alter table public.sh_policy_current enable row level security;
alter table public.sh_policy_acknowledgments enable row level security;
revoke all on public.sh_policy_documents,public.sh_policy_versions,public.sh_policy_current,public.sh_policy_acknowledgments from anon,authenticated;
grant select,insert,update on public.sh_policy_documents to authenticated;
grant select(id,document_id,version_no,title,sites,content,request_ack,published_at) on public.sh_policy_versions to anon,authenticated;
grant select on public.sh_policy_current to anon,authenticated;
-- Publish needs insert/update capability but RLS restricts these to active admins.
grant insert on public.sh_policy_versions to authenticated;
grant insert,update on public.sh_policy_current to authenticated;
grant select on public.sh_policy_acknowledgments to authenticated;
grant insert(version_id) on public.sh_policy_acknowledgments to authenticated;
create policy sh_policy_doc_admin_read on public.sh_policy_documents for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_doc_admin_insert on public.sh_policy_documents for insert to authenticated with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_doc_admin_update on public.sh_policy_documents for update to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN')) with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_current_public on public.sh_policy_current for select to anon,authenticated using (true);
create policy sh_policy_current_admin_insert on public.sh_policy_current for insert to authenticated with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_current_admin_update on public.sh_policy_current for update to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN')) with check (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_version_public on public.sh_policy_versions for select to anon,authenticated using (exists(select 1 from public.sh_policy_current c where c.version_id=sh_policy_versions.id));
create policy sh_policy_version_admin_read on public.sh_policy_versions for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_version_admin_insert on public.sh_policy_versions for insert to authenticated with check (published_by=(select auth.uid()) and exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_ack_own_read on public.sh_policy_acknowledgments for select to authenticated using (user_id=(select auth.uid()));
create policy sh_policy_ack_admin_read on public.sh_policy_acknowledgments for select to authenticated using (exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN'));
create policy sh_policy_ack_current_insert on public.sh_policy_acknowledgments for insert to authenticated with check (user_id=(select auth.uid()) and exists(select 1 from public.sh_policy_versions v join public.sh_policy_current c on c.version_id=v.id where v.id=sh_policy_acknowledgments.version_id and v.request_ack));
-- Do not grant UPDATE/DELETE on historical versions or acceptance records.
create function public.sh_policy_publish(p_document_id uuid,p_revision bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare d public.sh_policy_documents%rowtype; v uuid; n integer;
begin
 if not exists(select 1 from public.team_permissions p where p.user_id=(select auth.uid()) and p.active and p.role='ADMIN') then raise exception 'Administrator access required'; end if;
 select * into d from public.sh_policy_documents where id=p_document_id for update;
 if not found or d.archived or d.document_kind<>'policy' then raise exception 'Select an active editable policy'; end if;
 if d.revision<>p_revision then raise exception 'The draft changed. Refresh before publishing.'; end if;
 if length(trim(d.draft_content))=0 then raise exception 'Add draft content before publishing'; end if;
 select coalesce(max(version_no),0)+1 into n from public.sh_policy_versions where document_id=d.id;
 insert into public.sh_policy_versions(document_id,version_no,title,sites,content,request_ack,published_by)
 values(d.id,n,d.title,d.sites,d.draft_content,d.request_ack,auth.uid()) returning id into v;
 insert into public.sh_policy_current(document_id,version_id) values(d.id,v)
 on conflict(document_id) do update set version_id=excluded.version_id;
 update public.sh_policy_documents set revision=revision+1,updated_at=now() where id=d.id;
 return v;
end $$;
revoke all on function public.sh_policy_publish(uuid,bigint) from public,anon;
grant execute on function public.sh_policy_publish(uuid,bigint) to authenticated;

-- Existing source snapshots are editable drafts only; no new publications.
insert into public.sh_policy_documents(title,sites,source_url,source_version,document_kind,draft_content) values
('Website & Services — Terms & Conditions',array['main']::text[],'https://steadyhandsop.com/terms-and-conditions.html#website','1.0 · December 18, 2026','policy','Website & Services

These general terms cover website use and business services. Your signed project agreement may include additional terms.

1. Introduction and Acceptance

Steady Hands provides business operations, administrative, digital, marketing, design, and support services. These Terms govern general website use, consultations, inquiries, and business interactions. Purchasing services may require separate acceptance of a proposal, invoice, or agreement. Browsing the website alone does not authorize purchases, fees, or subscriptions.

2. Services Offered

Services may include business registration and licensing assistance; EIN application assistance; websites and hosting; domains and professional email; CRM, booking, and automation; marketing, SEO, and outreach; print, signage, and graphic design; nonprofit support; and related business services. Availability, suitability, and scope vary by engagement.

3. Consultations and Requests

Booking a consultation does not automatically create a paid service agreement or guarantee project acceptance. Customers should provide accurate contact and project information. We may decline work outside our capabilities, lacking required authorization, or involving unlawful activities. Any appointment-related fees must be disclosed in advance.

4. Quotes and Scope

Quotes reflect the information available when issued. Specific deliverables, fees, schedules, and included revisions should be confirmed in an approved written proposal or service agreement. Additional services are not included unless explicitly approved.

5. Revisions and Additional Work

Changes beyond an approved scope may require a new timeline and quote. We will disclose and obtain approval for additional charges before undertaking chargeable out-of-scope work. A service purchase does not automatically include unlimited revisions.

6. Payments and Invoices

Agreed deposits, milestone payments, and invoices are due under the applicable order terms. Government fees, software, printing, advertising, and other third-party costs may be separate when disclosed and approved. We may pause affected work for material nonpayment of an undisputed amount, subject to the agreement and law, with reasonable notice where practicable. Late fees apply only when lawfully disclosed and agreed.

7. Recurring Subscriptions

Some services may renew automatically, including hosting, maintenance, professional email, software, and ongoing support. Price, billing frequency, renewal terms, and cancellation methods must be disclosed at enrollment; any recurring charge requires the customer''s appropriate authorization. These Terms alone do not authorize recurring billing.

8. Cancellation and Refunds

Refunds, deposits, cancellations, and project-specific payment conditions are governed by the written project agreement or order terms accepted for each service, subject to applicable law. Any third-party fees or cancellation restrictions will be disclosed when applicable before purchase. Nothing in these Terms limits refunds or remedies required by law.

9. Customer Responsibilities

Customers must provide accurate materials, information, and permissions; safeguard accounts; review requested approvals; and comply with laws applicable to their businesses. We may ask for written authorization before publishing, filing, ordering, or accessing customer accounts. We remain responsible for mistakes caused by our own actions.

10. Delays and Inactive Projects

Schedules are estimates unless confirmed otherwise. We may revise delivery timelines when required materials, permissions, or approvals are delayed. Repeated inactivity may place a project on hold with notice, and resumption may require a revised schedule. Any inactivity or restart fee must be approved in advance.

11. Government Filing Assistance

We provide administrative assistance and are not a government agency. Government bodies decide eligibility, processing, and approvals. We do not promise approval or processing times. Unless expressly provided by a qualified licensed professional, our service is not legal, accounting, or tax advice. Customers should review all information before submission.

12. Marketing and Outreach

Marketing outcomes depend on many external factors. Unless expressly agreed, we do not guarantee sales, leads, appointments, rankings, reviews, or revenue. We will not knowingly create fake reviews or unlawful campaigns. Each party must comply with applicable marketing, telemarketing, privacy, consent, and opt-out requirements for activities under its control.

13. Design, Printing, and Products

Where proofs are offered, customers should review and approve final versions before production. Approved custom work may not be changeable after production starts. Reasonable production tolerances may apply when disclosed. We will address defects and materially incorrect orders according to the order terms and law.

14. Third-Party Providers

Our services may involve payment processors, software vendors, registrars, government offices, printers, booking providers, and other parties whose separate terms apply. We cannot guarantee their independent decisions or uptime, but will exercise reasonable care in third-party services we agree to configure or manage.

15. Ownership and Intellectual Property

Customers retain their original logos, content, and business materials. We retain preexisting Steady Hands tools, trademarks, processes, and templates unless expressly agreed otherwise. Ownership or licensing of custom deliverables depends on the written project terms, payment, and third-party licenses. Customers do not automatically receive ownership of proprietary systems or third-party products.

16. Confidentiality and Sensitive Information

We will use reasonable care with confidential business information for authorized purposes. Do not send sensitive IDs, tax records, or financial details through unsecured forms or ordinary email. Secure collection may be arranged when needed. Disclosures may occur to authorized service providers or where legally required.

17. Privacy and Cookies

Our separate Privacy Policy describes personal information practices. Essential storage may support site functions; optional cookies and third-party tools are managed according to applicable privacy rules and available Cookie Settings. These Terms do not replace a privacy notice.

18. Availability and Security

We aim for dependable service but cannot promise uninterrupted websites, networks, or third-party platforms. Outages, maintenance, and security events may affect access. We will use reasonable care in the technical services we undertake. Specific uptime commitments or service credits apply only when separately agreed.

19. Suspension and Termination

Affected services may be paused or ended for material unpaid obligations, unlawful conduct, serious security concerns, or material contractual breaches. We will provide notice and an opportunity to address correctable issues where practicable. Existing lawful payment obligations and nonwaivable rights survive termination.

20. Professional Advice and Outcomes

General operational information is not a substitute for licensed legal, tax, accounting, or other regulated professional advice. Specific government, commercial, and platform outcomes are not guaranteed.

21. Liability

To the extent permitted by law, neither party is responsible to the other for indirect or consequential losses from ordinary breach. Any monetary liability cap for a paid engagement must be separately disclosed and agreed. Nothing excludes liability or remedies that law prohibits excluding, including liability for fraud or intentional misconduct.

22. Disputes

Please contact Steady Hands with a description of the concern so both parties can try to resolve disputes in good faith. Nevada law is intended to govern where permitted, without overriding mandatory rights under other applicable laws. These Terms do not impose arbitration or waive nonwaivable rights.

23. Indemnification

To the extent law permits, customers are responsible for third-party claims caused by their unlawful conduct, material misrepresentations, or infringement in materials they supplied. This does not extend to claims caused by Steady Hands'' negligence, misconduct, or unauthorized actions.

24. Independent Relationship

Steady Hands is an independent service provider unless a signed agreement states otherwise. No partnership, employment, franchise, or general agency relationship is created. Filing or acting for a client requires the appropriate separate authorization.

25. Updates to Terms

We may revise these Terms and update the effective date. Material changes will be communicated when required. Updates do not retroactively alter signed contracts, existing charges, or vested rights without appropriate agreement.

26. Separate Service Agreements

A separately accepted proposal, statement of work, or service contract controls its specific project where it conflicts with these general Terms, subject to law. These general Terms alone do not authorize extra purchases, changes in scope, or recurring charges.

27. Severability

If a provision is unenforceable, the remaining provisions continue to the extent permitted by law. A decision not to enforce a provision once does not automatically waive it for the future.

28. Optional business integrations

You may ask us to link an email or Square account to a specific business profile. You may decline and continue using unrelated services. Linking an account does not order a service, send a message, turn on checkout or authorize a charge to you.

29. Integration-specific agreements

The Email Integration Terms apply to connected mailboxes. The Square Integration Terms apply to connected merchant accounts. Those terms supplement these general Terms and govern integration-specific conflicts, subject to applicable law and the separately signed project agreement described in section 26. Each integration has a separate privacy notice.

30. Electronic acceptance

Before connecting, review the permissions and linked documents, confirm your authority and select the required boxes. Continuing records your acceptance for that business profile, even if you later cancel provider authorization. A successful connection is recorded separately. Save a PDF for your records. A new connection, additional permissions or materially revised terms may require fresh acceptance.

31. Contact

If you have questions about these Terms & Conditions, please contact Steady Hands LLC through the contact options available on our website. Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Email Integration — Terms & Conditions',array['main','portal','email']::text[],'https://steadyhandsop.com/terms-and-conditions.html#email','1.0 · December 18, 2026','policy','Email Integration

Your responsibilities when connecting a mailbox and authorizing business messages.

1. Scope of this agreement

These terms supplement the Steady Hands Website & Services Terms for the business profile you select. Read the Email Integration Privacy Policy before connecting. The terms apply to Gmail, Google Workspace, Outlook, Microsoft 365 and custom SMTP and IMAP accounts.

2. Authority to connect

Connect only a mailbox you own or are authorized to manage. Confirm that you can act for the named business and have any required administrator approval. Stop if you see the wrong business or account. A personal mailbox may contain information unrelated to the business.

3. What you authorize

You authorize us to verify the account, store and renew access as permitted, show the connection in your profile and carry out approved email features. Selecting Continue records acceptance. Provider approval or successful server verification is a separate step. You can cancel before granting access.

4. Google and Microsoft accounts

You allow identification of the mailbox and sending on your behalf, including access while signed out. The requested permissions do not include browsing your inbox or deleting messages. Sign in directly with the provider. Its terms and organization policies also apply.

5. SMTP and IMAP accounts

Provide approved secure servers and a dedicated app password when supported. You authorize delivery of those settings to our verification relay and encrypted storage after successful testing. IMAP credentials may grant broad access to mailbox contents and folders. Do not provide credentials you lack permission to share.

6. Sending and automation

Connecting does not start a campaign, inbox sync or automatic reply. Before enabling a workflow, agree on its trigger, sending address, recipients and content. An enabled workflow can send each time the approved event occurs without asking you to confirm each message. Review a sample and report unintended sends promptly.

7. Recipient rights

You are responsible for the accuracy of your recipient list, the right to use its information and the permissions required for each message. Respect unsubscribe requests, suppression lists and applicable marketing rules. A service inquiry does not by itself give permission for unrelated marketing.

8. Prohibited use

Do not use the connection for unsolicited bulk mail, phishing, impersonation, harassment, malware, deceptive messages, unauthorized disclosure or attempts to bypass provider limits. We may restrict affected access to contain misuse or a security incident.

9. Message content

Review templates, sender names, links and attachments. Supply only information you have the right to use. Avoid sending passwords, payment credentials or sensitive records through ordinary email. Each party remains responsible for its own actions and instructions.

10. Availability and delivery

Providers can refuse, quarantine, delay or limit mail. Tokens can expire and administrators may restrict access. Monitor important communications and maintain a backup way to reach customers. We cannot guarantee inbox placement or recall messages already delivered.

11. Fees and subscriptions

Connecting does not authorize new charges. Provider subscriptions and any separately approved development, mailbox or automation fees remain governed by their own agreements. Removing a connection does not cancel those subscriptions.

12. Security and disconnection

Protect your portal account. Disconnect the mailbox under Integrations when authority ends or compromise is suspected. Revoke the provider grant or app password and notify us. Removing the connection can stop related services. Previously submitted messages may still be delivered.

13. Changes and disputes

A reconnection or material change in permissions or terms may require fresh acceptance. Keep a copy of this version. The general Terms address service interruptions, liability and disputes. Nothing here removes mandatory rights or excuses unauthorized use by Steady Hands.

14. Contact

Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Square Integration — Terms & Conditions',array['main','portal','checkout']::text[],'https://steadyhandsop.com/terms-and-conditions.html#square','1.0 · December 18, 2026','policy','Square Integration

What you authorize when linking a live Square account and how payment instructions work.

1. Scope of this agreement

These terms supplement the Steady Hands Website & Services Terms for the selected business profile. They cover linking a Square merchant account and using any separately enabled payment features. Read the Square Integration Privacy Policy before connecting.

2. Merchant authority

You confirm that you own or have authority to connect the Square account and grant order, payment and refund permissions for the selected business. Check the business name and Square account before approving. Obtain any required internal approvals first.

3. Live environment

This is a production connection to a real merchant account. Continuing records your acceptance. Square separately asks for approval. A successful link establishes access. It does not turn on checkout, submit a charge, issue a refund or begin a subscription.

4. Merchant information

You authorize access to profile and location details to identify the merchant, confirm that the intended business is linked, display connection information and support configuration. Notify us immediately if you see a different merchant or unexpected account activity.

5. Payment visibility

You authorize access to payment and refund information for approved services, reconciliation and support. The permission can cover transactions outside this website. Share access only if you are authorized to make those records available.

6. Order management

You authorize us to read, create and update orders for approved checkout and support workflows. This may include item details, totals and fulfillment information for orders created elsewhere in Square. Confirm prices and items before launch and review unexpected changes in Square.

7. Payment and refund authority

You acknowledge that the granted permissions can create, complete or cancel payments and issue refunds. We may use them only for transactions or workflows authorized by the merchant. The connection alone gives no instruction to move money. We may require additional verification for sensitive requests.

8. Enabling transactions

Before launch, confirm the correct merchant, amounts, currency, taxes, customer notices, refund rules and workflow. A configured workflow can act on customer or merchant instructions without a separate manual approval for every event. Review results in Square before retrying an uncertain transaction.

9. Merchant responsibilities

You are responsible for your products, accurate pricing, customer authorization, order fulfillment, receipts, taxes, returns and customer service. Maintain records needed to resolve complaints. Steady Hands remains responsible for its own acts and the services it agrees to provide.

10. Square services and fees

Your Square agreement governs processor fees, settlement, reserves, account eligibility and related restrictions. Square may delay or deny transactions. We do not control payout timing. Any separate Steady Hands charges require their own approval.

11. Refunds and disputes

Use your approved refund process and check the original transaction first. A request alone does not establish that funds were returned. Review disputes and chargebacks in Square and respond by its deadlines. Disconnecting does not reverse payments or release existing obligations.

12. Restricted activities

Do not use this link for unauthorized charges, deceptive sales, prohibited goods, fraudulent transactions, unapproved transfers, evasion of provider controls or access to another merchant’s records. We may restrict the affected service when reasonably needed to prevent harm.

13. Account protection

Protect portal and Square credentials, limit staff access and report suspected compromise immediately. Authorized Steady Hands personnel may configure approved services using controlled, logged access to a live token. Never send tokens or full payment credentials through ordinary email.

14. Service interruptions

Expired authorization, provider outages or revoked permissions may interrupt payment features. Check transaction status directly with Square and have another way to serve customers. Report discrepancies promptly and avoid submitting duplicate payments or refunds.

15. Revocation and termination

Disconnect in the client portal (https://portal.steadyhandsop.com/#integrations) or revoke the app through Square. Revocation can affect every workflow using this app for that merchant. Check for confirmation and contact us if it fails. Removing access does not cancel separate service contracts or resolve outstanding disputes.

16. Changes and remedies

Reconnecting or expanding access may require new acceptance. Save this version for your records. The general Terms address disputes and liability, subject to applicable law and any controlling signed agreement. Neither party waives rights that cannot legally be waived.

17. Contact

Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Website & Cookies — Privacy Policy',array['main']::text[],'https://steadyhandsop.com/privacy-policy.html#website','1.0 · December 18, 2026','policy','Website & Cookies

How we use personal information, remember your choices and handle requests.

1. Introduction

Steady Hands LLC ("Steady Hands," "we," "us," or "our") respects your privacy. This Privacy Policy explains how information may be collected, used, stored, disclosed, and protected when you visit our website, book consultations, access our client portal (https://portal.steadyhandsop.com/#integrations), or use our business services. Client-owned websites and services may have separate privacy notices.

2. Information We Collect

Depending on how you use our services, we may collect contact information (including your name, business name, email, phone, and addresses); business and project details; consultation information; documents and materials you choose to submit; portal account information; service requests, approvals, invoice and transaction records; and technical information such as browser/device type, IP address, page usage, and session identifiers. We seek sensitive registration or identification details only when they are necessary for an authorized service.

3. How We Use Information

We may use information to answer inquiries, manage appointments, prepare proposals, deliver agreed services, maintain accounts and projects, process or reconcile approved payments, communicate with clients, administer requested filings, maintain security, prevent misuse, improve our services, and comply with legal obligations. We do not knowingly use information for unrelated purposes without appropriate notice or permission when required.

4. Consultations and Booking

When you book a consultation, we or our scheduling provider may process your name, contact details, appointment choices, requested services, and any notes you provide. We use this information to arrange, prepare for, and follow up on the appointment. Booking providers may handle information under their own published policies.

5. Client Portal and Accounts

The client portal (https://portal.steadyhandsop.com/#integrations) may store account identifiers, authentication and security records, project requests, submitted materials, approvals, account activity, and payment or subscription status. Access is intended for authorized individuals and service providers with a business need. Do not share your login credentials. Connecting a mailbox or Square merchant account is optional. The corresponding integration policy explains the information received, permission records, and how to disconnect.

6. Payments and Subscriptions

Authorized payments may be handled by independent payment processors. Steady Hands may receive transaction confirmations, invoice details, billing status, and limited payment metadata needed to provide support and maintain records. A processor’s collection and retention of payment credentials is governed by its own applicable terms and privacy practices.

7. Cookies and browser storage

We use essential storage for site choices, account sessions and security. Your cart can remain in this browser between visits. We save your optional cookie choice and the date in local storage. Closing the banner without choosing dismisses it for this tab’s session. You can clear these records in your browser, which may reset preferences or sign you out.

8. Optional tools and your choices

Use Cookie Settings in the site footer to accept, decline or change optional features. With permission, Google Translate and live client previews may receive page content, your IP address and browser details and may use cookies. Other sites may track visits across sites over time. Declining leaves essential features available. Changing your choice cannot recall information already sent. Reload the page and clear third-party cookies if needed. Avoid translating confidential information.

9. Third-Party Services and Embedded Content

We may use service providers for hosting, databases and authentication, scheduling, payment processing, communication, email and domain services, print production, client website previews, and other customer-authorized operations. Embedded websites and third-party tools may collect information independently if loaded. Their separate privacy terms can apply; optional embeds may require a visitor choice before they load.

10. Business Registration and Administrative Assistance

When asked to assist with filings or business setup, we may need information about business owners, business activities, registrations, or supporting documents. Such information may be passed to authorized agencies, professionals, or providers when necessary to carry out the requested service. We encourage use of appropriate secure channels for highly sensitive records rather than general contact forms.

11. Marketing and Service Communications

We may send communications about inquiries, bookings, project activity, billing, and service notices. Promotional messages, where used, will be handled according to applicable consent and opt-out requirements. You may opt out of marketing through the method provided in a message or by contacting us; transactional or account-related communications may still be necessary.

12. When Information Is Shared

Information may be disclosed to providers assisting with requested services, payment processors, authorized contractors or advisers, government agencies for approved filings, or parties to whom disclosure is legally required. We may also disclose information to address fraud, security threats, or lawful legal proceedings. If we engage in activity legally considered a sale or sharing of personal information for targeted advertising, we will provide notices and choices required by applicable law.

13. Data Security

We use reasonable administrative and technical safeguards intended to help protect information, including appropriate account access restrictions and use of service providers. No electronic transmission or storage system is completely secure. Please report suspected unauthorized access through the contact options on our website. We will handle relevant incidents consistent with applicable legal requirements.

14. Data Retention

We retain information for as long as reasonably needed for the services requested, customer support, legitimate recordkeeping, compliance, security, and dispute resolution. Actual periods may depend on the information type, legal requirements, provider settings, and backup cycles. When appropriate, information may be deleted, anonymized, or otherwise disposed of.

15. Your Privacy Rights and Choices

Depending on your location and the laws applying to our business, you may be able to request access, correction, deletion, or information about certain disclosures, or to opt out of certain uses of personal information. Requests can be sent through the contact options on our website. We may verify identity or authority and may retain records where legally permitted or required. We will respond to qualifying requests according to applicable law. Send verified requests, including any applicable request to opt out of a sale, to support@steadyhandsop.com (mailto:support@steadyhandsop.com). Include enough information to locate your record without sending identity documents by ordinary email.

16. External Websites and Client Projects

Links, embedded websites, and client website examples may take you to or load third-party sites with privacy practices independent of Steady Hands. Review their privacy notices before providing personal information. Our policy does not control those independent sites.

17. Children’s Privacy

Our business services are intended for adults and business representatives and are not directed to children under 13. We do not knowingly solicit personal information from children under 13 through our general business website. If we learn of collection requiring removal, we will respond in accordance with applicable law.

18. Updates to This Policy

We may update this Privacy Policy as our systems, services, or legal obligations change. An updated date will be displayed when we publish a revised policy, and material changes will be communicated when legally required.

19. Contact

Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Email Integration — Privacy Policy',array['main','portal','email']::text[],'https://steadyhandsop.com/privacy-policy.html#email','1.0 · December 18, 2026','policy','Email Integration

What each mailbox connection permits, how we use the information and how to remove access.

1. Who this covers

This notice supplements our Website & Cookies Privacy Policy. It applies when a business representative connects a mailbox to a Steady Hands client portal (https://portal.steadyhandsop.com/#integrations) profile. The business chooses the mailbox, recipients and purposes for any service it enables.

2. What connecting does

We verify the selected account and store a connection for the named business. This step does not send a test message, start automatic replies or copy an inbox. Sending requires a separately configured feature and instructions from the business.

3. Gmail and Google Workspace

Google provides account identity and a verified email address through openid and email. The gmail.send permission allows sending as that mailbox. These permissions do not let us browse your inbox, retrieve existing threads, delete mail or manage contacts. Google issues tokens so authorized tasks can run when you are signed out.

4. Outlook and Microsoft 365

Microsoft User.Read permits basic profile access. We request the email or sign-in address. Mail.Send permits sending as the signed-in user and offline_access permits renewed access. We do not request permission to read or delete inbox messages, manage contacts or read calendars.

5. Other business mailboxes

For custom accounts we collect the email address, login, app password, server names and ports. Our relay receives them over HTTPS to test secure SMTP and IMAP sign-in with approved servers. SMTP permits sending. IMAP credentials may permit reading, changing or deleting messages and folders. Setup tests authentication only. Do not connect if that access is inappropriate.

6. Information used for sending

If you enable a sending feature, we may process the recipient, sender, subject, message, attachments you supply and delivery details. For example, a website inquiry can supply a return address and information for an acknowledgment. Your provider may retain sent messages, logs and delivery reports.

7. Use of Google data

Steady Hands’ use and transfer of information received through Google APIs adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements. We use the information only to provide or improve the user-facing features you authorize. We do not sell it, use it for advertising, or use it to train generalized AI or machine learning models.

8. Sharing and human access

Our hosting, database and relay providers process data needed to operate and protect the connection. Messages go to the intended recipients and their providers. We limit Google data transfers and human review to cases allowed by Google, such as explicit permission for specific support, necessary security work or a legal obligation.

9. Security and administration

We encrypt saved mailbox credentials and OAuth tokens. Authorized administrators can see profile names, connected addresses, providers and dates for support. The mailbox list does not show passwords, tokens or message bodies. A compromised app password can grant broad access. Report suspicious activity promptly.

10. Agreement records

We record the portal user and profile identifiers, selected provider, permissions shown, agreement versions, confirmations and acceptance time. We distinguish accepting the terms from completing authorization. We use the history to answer questions and investigate improper access.

11. How long we keep information

We keep connection information while the mailbox is linked. Disconnecting removes the active stored connection. Agreement history, support correspondence, delivery records and security logs may remain as needed for disputes, compliance and security. Backup copies expire under provider retention cycles.

12. How to revoke access

In the client portal (https://portal.steadyhandsop.com/#integrations), select Integrations, choose the business and mailbox, then Disconnect. Also remove Steady Hands in Google Account connections (https://myaccount.google.com/connections) or Microsoft app permissions (https://account.live.com/consent/Manage), or revoke the custom app password with your provider. Ask a company administrator for help if access is centrally managed.

13. Requests and changes

Contact us to request access, correction or deletion of eligible records. We may need to verify your identity and authority. We cannot recall delivered mail or remove another provider’s records. We will update this notice when practices change and seek additional permission for new access where required.

14. Contact

Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Square Integration — Privacy Policy',array['main','portal','checkout']::text[],'https://steadyhandsop.com/privacy-policy.html#square','1.0 · December 18, 2026','policy','Square Integration

Which merchant, order and payment records we can access and how to revoke that access.

1. Who this covers

This notice supplements the Website & Cookies Privacy Policy for businesses linking a Square merchant account to Steady Hands. It also describes information that may be processed about a buyer if the merchant later enables a payment service.

2. Choosing a merchant account

You sign in with Square and choose whether to allow access. Square supplies a merchant identifier, access and refresh tokens and expiration information. We associate the connection with the selected business profile. We do not receive your Square sign-in password.

3. Merchant profile access

MERCHANT_PROFILE_READ lets us identify your business and access merchant and location information. We use the merchant identifier and may request your business name to show which account is connected and to help resolve setup issues.

4. Payments and refund records

PAYMENTS_READ allows access to payments and refunds, including records outside the website checkout. Records may contain amounts, dates, currencies, statuses, references, receipts, limited payment method details and buyer information. Connecting alone does not import a payment history.

5. Order access

ORDERS_READ lets us view order details, including items, quantities, prices and fulfillment or customer information associated with orders. ORDERS_WRITE allows us to create and update orders and checkout links. These permissions can apply to orders outside this website. We use them for approved checkout and support tasks.

6. Permission to act

PAYMENTS_WRITE permits actions such as creating, completing and canceling payments and issuing refunds. We request this access for merchant-approved payment features. Linking alone does not enable checkout, initiate a payment, issue a refund or authorize Steady Hands to bill the merchant.

7. Buyer and card information

When a payment feature is enabled, Square may collect payment credentials directly. We may receive payment references and results needed to display status, reconcile orders or resolve errors. The account connection form does not ask for full card numbers, security codes or bank credentials.

8. Service providers and disclosure

We share necessary identifiers and requests with Square and use hosting and database services to support the connection. We may provide relevant records to authorized support personnel or when legally required. Square processes information under its own agreements and privacy notices.

9. Administrative access

We encrypt stored tokens. Authorized administrators can review connection details. Specifically permitted administrators may reveal the live access token for configuration through an audited process. A token can act within the granted permissions. Report suspected exposure promptly.

10. Acceptance records

We record the portal user, business profile, provider, requested permissions, terms and policy versions, confirmations and acceptance time. We separately track successful connection and disconnection. These records help investigate authorization questions without including tokens or card data in the agreement history.

11. Retention

We keep the active connection while linked. After a successful disconnect we remove its stored tokens. We may retain payment references, approvals, support records, security logs or backups as needed for accounting, disputes, legal obligations and security. Square maintains its own records.

12. Disconnecting Square

Select the business under Integrations in the client portal (https://portal.steadyhandsop.com/#integrations), then choose Manage connection and Disconnect Square. We request revocation from Square. If it fails, the connection record may remain. You can remove app access in Square and contact us for help. Revocation may affect other features using the same app and merchant.

13. Privacy requests and updates

Contact us to request access, correction or deletion, subject to verification and applicable recordkeeping duties. A buyer should also contact the merchant about its order records. We will update this policy when practices change and request further permission for expanded access where needed.

14. Contact

Contact Steady Hands LLC in Las Vegas, Nevada at support@steadyhandsop.com (mailto:support@steadyhandsop.com) or (702) 372-6399 (tel:+17023726399). Identify the business profile and the service involved. Never send passwords, verification codes, access tokens or full card numbers.'),
('Admin Terms & Conditions',array['admin']::text[],'https://admin.steadyhandsop.com/terms.html?embedded=1','October 3, 2026','policy','STEADY HANDS ADMIN

Effective October 3, 2026

These Terms & Conditions apply to use of the Steady Hands Admin application. By signing in and using the application, you agree to follow these terms.

Authorized use

The application is intended only for authorized Steady Hands users and approved team members. Do not share your login credentials or allow unauthorized people to access your account.

Account security

You are responsible for keeping your password and account access secure. Notify Steady Hands if you believe your account or login credentials have been compromised.

Outreach and calling

Users are responsible for using calling, messaging, lead, and outreach features lawfully and appropriately. Do not use the application for harassment, fraud, deceptive communications, or unlawful contact.

Lead and customer information

Information available through the application may contain business or customer contact details. Use this information only for authorized business purposes and do not improperly disclose or misuse it.

Call notes and transcripts

The application may allow users to create notes, activity records, or transcripts. Users are responsible for following applicable requirements before recording, transcribing, storing, or sharing communications.

Availability and changes

Features may be changed, updated, suspended, or removed as the application develops. Steady Hands does not guarantee uninterrupted availability of every feature or third-party service.

Third-party services

The application may rely on third-party providers for services such as authentication, communications, hosting, or data storage. Use of those services may also be subject to the provider''s own terms and policies.

Acceptable use

Do not attempt to bypass account permissions or security controls.

Do not intentionally damage, disrupt, overload, or misuse the application.

Do not use another person''s account without authorization.

Do not upload or transmit unlawful, malicious, or deceptive content.

Termination of access

Access may be suspended or removed when a user is no longer authorized to use the application or when these terms are violated.

Updates to these terms

These terms may be updated as the application or its services change. The current version will be made available from the sign-in screen.

Contact

Questions about these terms can be directed to Steady Hands LLC.'),
('Outreach Terms & Conditions',array['outreach']::text[],'https://outreach.steadyhandsop.com/terms.html','October 3, 2026','policy','STEADY HANDS OUTREACH

Effective October 3, 2026

These Terms & Conditions apply to use of the Steady Hands Outreach application. By signing in and using the application, you agree to follow these terms.

Authorized use

The application is intended only for authorized Steady Hands users and approved team members. Do not share your login credentials or allow unauthorized people to access your account.

Account security

You are responsible for keeping your password and account access secure. Notify Steady Hands if you believe your account or login credentials have been compromised.

Outreach and calling

Users are responsible for using calling, messaging, lead, and outreach features lawfully and appropriately. Do not use the application for harassment, fraud, deceptive communications, or unlawful contact.

Lead and customer information

Information available through the application may contain business or customer contact details. Use this information only for authorized business purposes and do not improperly disclose or misuse it.

Call notes and transcripts

The application may allow users to create notes, activity records, or transcripts. Users are responsible for following applicable requirements before recording, transcribing, storing, or sharing communications.

Availability and changes

Features may be changed, updated, suspended, or removed as the application develops. Steady Hands does not guarantee uninterrupted availability of every feature or third-party service.

Third-party services

The application may rely on third-party providers for services such as authentication, communications, hosting, or data storage. Use of those services may also be subject to the provider''s own terms and policies.

Acceptable use

Do not attempt to bypass account permissions or security controls.

Do not intentionally damage, disrupt, overload, or misuse the application.

Do not use another person''s account without authorization.

Do not upload or transmit unlawful, malicious, or deceptive content.

Termination of access

Access may be suspended or removed when a user is no longer authorized to use the application or when these terms are violated.

Updates to these terms

These terms may be updated as the application or its services change. The current version will be made available from the sign-in screen.

Contact

Questions about these terms can be directed to Steady Hands LLC.'),
('Demo Terms & Conditions',array['demo']::text[],'https://demo.steadyhandsop.com/terms.html','October 3, 2026','policy','STEADY HANDS OUTREACH

Effective October 3, 2026

These Terms & Conditions apply to use of the Steady Hands Outreach application. By signing in and using the application, you agree to follow these terms.

Authorized use

The application is intended only for authorized Steady Hands users and approved team members. Do not share your login credentials or allow unauthorized people to access your account.

Account security

You are responsible for keeping your password and account access secure. Notify Steady Hands if you believe your account or login credentials have been compromised.

Outreach and calling

Users are responsible for using calling, messaging, lead, and outreach features lawfully and appropriately. Do not use the application for harassment, fraud, deceptive communications, or unlawful contact.

Lead and customer information

Information available through the application may contain business or customer contact details. Use this information only for authorized business purposes and do not improperly disclose or misuse it.

Call notes and transcripts

The application may allow users to create notes, activity records, or transcripts. Users are responsible for following applicable requirements before recording, transcribing, storing, or sharing communications.

Availability and changes

Features may be changed, updated, suspended, or removed as the application develops. Steady Hands does not guarantee uninterrupted availability of every feature or third-party service.

Third-party services

The application may rely on third-party providers for services such as authentication, communications, hosting, or data storage. Use of those services may also be subject to the provider''s own terms and policies.

Acceptable use

Do not attempt to bypass account permissions or security controls.

Do not intentionally damage, disrupt, overload, or misuse the application.

Do not use another person''s account without authorization.

Do not upload or transmit unlawful, malicious, or deceptive content.

Termination of access

Access may be suspended or removed when a user is no longer authorized to use the application or when these terms are violated.

Updates to these terms

These terms may be updated as the application or its services change. The current version will be made available from the sign-in screen.

Contact

Questions about these terms can be directed to Steady Hands LLC.'),
('Website-Specific Services Agreement',array['portal']::text[],'https://portal.steadyhandsop.com/terms-and-conditions.html','2026-10-14-project-v1','reference','Steady Hands LLCWebsite-Specific Services Agreement

Version: October 14, 2026 · Agreement version 2026-10-14-project-v1

One agreement for each website.This agreement applies solely to the website project named in the Client Portal immediately before electronic signature. A second website requires its own signed agreement, development payment and hosting subscription.

Development: $100 one-time per website, unless an expressly approved website-specific promotion applies.

Hosting: Standard $20/month or Business $30/month per website, depending on the plan selected at checkout. Any applicable taxes or additional charges must be disclosed before payment.

1. Parties, Project and Scope

This Agreement is between Steady Hands LLC (“Steady Hands,” “we”) and the individual or organization accepting through the Client Portal (“Client,” “you”). It covers only the identified website project (“Website”). The project brief submitted in the portal describes your requested pages, design preferences, supplied materials and requested functions. Features that are not expressly approved are not promised. Changes to scope or price require Client approval before additional charges.

2. Development Fee and Timeline

A $100 one-time website-development fee applies to each Website unless an authorized promotion states otherwise. Payment is due before development begins. A quote for work outside the agreed scope must be approved separately. Any estimated timeline depends on Client providing requested materials, approvals and access promptly; no launch date is guaranteed unless confirmed in writing.

3. Monthly Hosting and Automatic Renewal

Hosting is purchased separately for each Website: Standard Hosting is $20/month; Business Hosting is $30/month. Each Website has its own recurring subscription. Hosting automatically renews monthly until canceled. The applicable price, billing start date, billing interval and any tax will be presented for approval at checkout. By completing the subscription checkout, Client separately authorizes the stated recurring charges. A signed Agreement by itself does not authorize a charge.

4. Hosting Plans, Updates and Extras

Standard Hosting includes website hosting, maintenance and content-update requests through the portal. Business Hosting includes Standard Hosting and supported admin-dashboard capabilities, subject to the Website''s technical features. Neither plan includes unlimited redesigns, third-party subscriptions, custom integrations or new features unless specifically agreed. We may quote additional services separately and will not charge for unapproved extras.

5. Cancellation and Service End

Client may request cancellation in the Client Portal or by emailing the support contact shown there. Cancellation of one Website does not cancel any other Website. Unless stated otherwise at checkout, cancellation stops future renewals and service continues until the end of the paid billing period. We do not refund elapsed or partially used billing periods except where required by law or where an express refund promise applies. After service ends, the hosted Website may stop being publicly accessible. Client should request an export before the paid term ends; available export formats depend on the technology and third-party licenses involved.

6. Development Refunds and Acceptance

The one-time development fee becomes nonrefundable after substantive work begins, except where required by applicable law or where we fail to provide an agreed remedy. If work has not begun, Client may request cancellation and a refund of the development fee. Client will have a reasonable opportunity to review a preview and report material issues against the approved scope. We will work in good faith to correct verified issues within that scope.

7. Ownership, Domains and Content

Client retains ownership of original content, logos, trademarks and materials Client supplies. Client is responsible for having rights to those materials. Ownership of a custom Website deliverable, source code and design assets depends on what is expressly identified as transferable in the project scope and on payment in full; third-party templates, software, fonts, plugins, subscriptions and Steady Hands preexisting tools remain subject to their respective licenses and ownership. Client-owned domain names remain Client property; Steady Hands will provide reasonable cooperation for transfer of a domain under Client ownership, subject to registrar requirements and amounts due. This Agreement does not promise transfer of proprietary hosting infrastructure or licensed third-party software.

8. Client Responsibilities and Content

Client must provide accurate information and timely decisions, maintain account security, and obtain required permissions for content and images. Client is responsible for the legality of information published at Client''s direction, including required privacy notices, terms, accessibility obligations and industry-specific disclosures. Steady Hands is responsible for its own work and will not exclude liability that cannot lawfully be excluded.

9. Security, Availability and Third Parties

We will use reasonable care to operate hosting and maintain access controls, but cannot guarantee uninterrupted availability or security. Internet networks and outside services may interrupt availability. Client should retain independent copies of essential materials. Each party will promptly notify the other upon learning of a material security issue involving the Website. Separate privacy terms may apply to personal information processed through the portal or Website.

10. Changes, Suspension and Disputes

We may suspend service for material nonpayment, unlawful use or immediate security threats, with notice when reasonably practicable. We will provide notice of material hosting-price changes before they take effect, and Client may cancel before the new price applies. The parties agree to attempt to resolve disputes through good-faith written notice first. Neither party waives any nonwaivable consumer protection, statutory remedy or legal right.

11. Liability

Neither party is responsible for indirect or consequential losses to the extent the law permits. Nothing in this Agreement limits liability for fraud, willful misconduct, gross negligence, infringement or any other liability that cannot lawfully be restricted. Any additional limitation of liability must be separately agreed in writing and consistent with applicable law.

12. Electronic Signature and Records

Client may review and retain this Agreement before signing. By checking the acknowledgment and drawing an electronic signature, Client intends to sign this Agreement for the specific Website identified in the portal. Steady Hands should retain a durable copy of the signed version, project identity, signature and timestamp and make a copy available to Client. Electronic signatures are governed by applicable law. Checkout provides separate payment and recurring-billing consent.

13. Entire Agreement and Contact

This Agreement, the identified Website''s approved scope and any separately accepted checkout terms form the agreement for that Website. In the event of a conflict over price or recurring billing, the terms explicitly accepted at checkout govern those charges, subject to law. Updates to this Agreement do not retroactively change a signed Website agreement without Client consent. Notices and cancellation requests may be sent using the contact information provided in the Client Portal.

Steady Hands LLCAgreement version: 2026-10-14-project-v1. This document is a draft for legal review; review applicable state law before production use.'),
('Website Services Agreement PDF',array['portal']::text[],'https://portal.steadyhandsop.com/website-services-agreement.pdf','Existing signed-agreement source','reference',''),
('Sales Associate Agreement 10 Hours',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Associate-Agreement-10-Hours.pdf','Existing agreement PDF','reference',''),
('Sales Associate Agreement 20 Hours',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Associate-Agreement-20-Hours.pdf','Existing agreement PDF','reference',''),
('Sales Associate Agreement Commission',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Associate-Agreement-Commission.pdf','Existing agreement PDF','reference',''),
('Sales Associate Trial 10 Hour Hourly',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Associate-Trial-10-Hour-Hourly.pdf','Existing agreement PDF','reference',''),
('Sales Associate Trial Commission',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Associate-Trial-Commission.pdf','Existing agreement PDF','reference',''),
('Sales Manager Outline 10 Hours',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Manager-Outline-10-Hours.pdf','Existing agreement PDF','reference',''),
('Sales Manager Track 10 Hours',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Manager-Track-10-Hours.pdf','Existing agreement PDF','reference',''),
('Sales Manager Track 20 Hours',array['onboard','team']::text[],'https://onboard.steadyhandsop.com/agreements/pdfs/Sales-Manager-Track-20-Hours.pdf','Existing agreement PDF','reference','');
