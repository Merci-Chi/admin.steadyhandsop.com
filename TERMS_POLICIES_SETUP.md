# Central policy library and unified workspace

The existing persistent workspace remains mounted. The shared design activates
only outside the Performance and legacy terms pages. The interactive Terms &
Policies screen is `terms-policies.html`; the public reader is
`legal-current.html` on each Steady Hands domain.

The central migration imports the original documents as draft snapshots or
reference-only agreements. Source text is converted to editable plain text;
links to the exact original HTML/PDF and source version remain available.
Existing legal documents and signatures are not rewritten and no new version is
published on installation. The administrator must save and explicitly publish
a policy. Publish atomically creates an immutable version with its site scope
and updates the public version pointer. Drafts and history are admin-only,
public readers can read only the current publication, and acknowledgments are
recorded against the exact version for signed-in users. This is an explicit
acknowledgment tool, not a replacement for the existing portal agreements,
checkout acceptance, integration consent or login agreement workflows.

All sites share the same database. The public reader includes original source
links, so existing policies remain available if the database cannot be reached.
An unrecognized or absent local session may read public policies but cannot
record acknowledgment. Demo acknowledgments are disabled.

Automations reuse sh-email-control, current mailbox settings and the existing
worker. Verified built-in event producers are request_received,
project_completed, booking_confirmed and appointment_tomorrow. Other presets
require a matching authorized producer; no production rules are enabled by
this update. Support-related presets intentionally remain unconnected until
the production event-source change is separately verified and approved.
