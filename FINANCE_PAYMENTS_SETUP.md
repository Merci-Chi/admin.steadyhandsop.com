# Payments & Invoices
The admin page is a read-only source ledger for Square `payments`, `square` checkout records without subscriptions, `portal_manual_payments`, and `resource_orders`. All records are paginated locally after complete paginated reads from Supabase. Manual and checkout/order totals never add to Square completed revenue. A duplicate Square provider ID contributes at most once to completed totals; conflicting amount/currency values make the total unavailable. Amounts are grouped by currency.

Payment review is an independent workflow using the existing `admin_action_payment_reviews` table and `sh_admin_review_payment_attempts` RPC. The Finance sidebar uses the count of failed/declined attempts without an active review. Going to the sidebar badge opens the review list. Reviewing or reopening does not modify transactions.

Client relationships use explicit CRM, Square customer, Square record, portal account and exact provider order/payment references, with conflicting links treated as unresolved. The page never matches customers by names, guessed emails, or amounts. Email Center recipient review uses the existing server-side directory resolution and private per-recipient messages. Finance template fields are person-specific, and a checkout link is not described as an outstanding balance. Receipt acceptance by the mail provider is not confirmation of delivery.

## Square invoice integration
Deploy `admin-finance-invoices` with JWT verification enabled. It requires an active ADMIN from the project's own team permissions. It uses only Steady Hands' server-side `SQUARE_ACCESS_TOKEN`, refuses sandbox, and makes GET-only calls to Square's production locations and invoices endpoints. The token requires invoice read permission (`INVOICES_READ`) and location access. No client merchant token is used and no payment or invoice is created, modified, canceled, or charged.

The Invoices tab retrieves all location/cursor pages on demand. If access fails or pagination cannot complete, the count and amounts are unavailable rather than zero. Invoice payment-request amounts must have consistent currency and explicit completed amounts before an outstanding amount is shown. Draft, canceled, scheduled, pending-charge and other non-open states are not classified as debts. The page does not generate overdue alerts from non-invoice checkout attempts.

## Database
Migration `20261229141551_admin_finance_read_access.sql` adds admin SELECT access to manual payments, leaving customer-owned reads intact. The service-only receipt-state RPC reads only metadata from the existing private receipt job table. No payment rows, receipt jobs, checkout records, customer data or invoice rows are inserted or changed by this migration.
