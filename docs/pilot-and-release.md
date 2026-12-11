# Enterprise procurement pilot

The public build is a static enterprise enquiry site. The local pilot connects that site to a separate Node.js API with simulated inventory, organizations, payments and handoffs.

The separate [enterprise ordering service](../orders-api/README.md) uses Cloudflare Access, D1 and Stripe Checkout. That release runs in a dedicated staging environment. This page documents the original loopback pilot and the production acceptance gates.

## Run the local pilot

Use Node.js 22.13 or later. From the source directory, install dependencies with `npm ci`. Run these in separate terminals:

```sh
REMOTEMAC_DEMO=1 node --env-file-if-exists=.env pilot-api/server.mjs
```

```sh
NEXT_PUBLIC_PILOT_API_ORIGIN=http://127.0.0.1:3031 npm run dev -- --hostname 127.0.0.1
```

The catalog lists six regions. The United States and South Korea have simulated prices and stock. Malaysia, Singapore, Vietnam, and the United Arab Emirates are planned: the site shows them as planned with pricing by quote, and the API returns no price or stock for them.

Open [the local console](http://127.0.0.1:3000/console). Choose the buyer role, create a scoped key in the console, and run the [agent ordering example](../pilot-api/README.md#try-the-workflow). The script prints a checkout path for the buyer. Use the same demo organization to open that link. Confirm simulated payment, switch to the operator role and mark the machine delivered. Switch back to the buyer and check the order and connection instructions. The role selector represents simulated users.

The console also offers the four member roles: host, renter, staff, and partner. A renter buys as a buyer does and staff operate as an operator does. To try membership, register a host and a renter, verify both as staff, list a machine as the host, approve it as staff, book and pay as the renter, and deliver as staff. The host and a certified partner then see their settlement records. The [membership section of the API guide](../pilot-api/README.md#membership-demo) lists each request.

Run `npm run lint`, `npm run build -- --webpack`, and `node --test pilot-api/pilot.test.mjs`. The [OpenAPI contract](../pilot-api/openapi.yaml) covers the demo and its errors. Keep real credentials outside this repository. The demo API binds to loopback and only accepts exact loopback browser origins. The public build requires `NEXT_PUBLIC_PILOT_API_ORIGIN` to be unset, including in any local Next.js environment files.

## Production acceptance

| Owner | Required evidence |
| --- | --- |
| Operations | Verify asset allocation, macOS version and license, remote access, recovery, a site visit path and an independently checked wipe for each region. Register actual inventory with the service. |
| Business | Confirm which Apple software terms apply, submit required advance notice, approve developer workload scope and approve the actual merchant, prices, invoice and refund terms. |
| Engineering | Provision a closed beta with real enterprise identity, transactional storage and backups, signed payment verification, an event outbox and scoped device access. Demonstrate a restore from backup. Keep the demo API out of the public deployment. |
| Finance | Reconcile an approved payment test, a duplicate or late event, a refund and a delivered invoice. Match organization, currency, amount and order before fulfillment. |
| Release owner | Preview the static build on the target host. Verify clean URLs with and without a trailing slash where used, direct reload, a missing URL returning 404, three languages and a public build with no reachable test checkout. Capture the version and the rollback target before publishing. |

Run one controlled live order per region before wider release. Measure time from payment to handoff, first successful connection and first successful developer task. If payments can succeed while fulfillment is disabled, reconcile refunds before accepting new orders. Keep checkout unavailable for any site that cannot verify inventory or recover access.

## AI content changes

Use this instruction for each content pass in the repository:

> Update only the requested pages or documents. Use the approved source and fact register below. Produce the English copy and equivalent Simplified Chinese and Korean copy for customer-facing flows. Report claim, source, evidence date and approved owner for each changed price, eligibility requirement, SLA, inventory claim, privacy commitment or policy. If a claim has no evidence, retain the current wording or mark it for review. Provide a preview and summarize reader-visible changes. Prepare a patch with no publishing action.

| Content or claim | Source and approval |
| --- | --- |
| Product and configuration | Device inventory and SKU catalog. Demo data is defined by the local pilot store; operators validate real devices before they appear in a production catalog. |
| Rates and terms | An approved commercial schedule, signed contract terms and local tax treatment. Record price currency, term, effective date, refund conditions and version. |
| Regions and status | Operations' site acceptance record and measured monitoring. Report verified location and observed service status. Describe site or machine readiness as planned until verified. Malaysia, Singapore, Vietnam, and the United Arab Emirates have no acceptance record: keep them marked planned with pricing by quote, and publish no rent or stock figure for them. |
| Membership terms | The signed host, renter, and partner agreements. The platform fee, partner share, deposit, settlement cycle, cancellation terms, delivery remedies, and Superhost thresholds are unconfirmed. Label any figure as demo data with the contract prevailing until the business owner approves it. |
| Eligibility and privacy | Applicable [Apple license](https://www.apple.com/legal/sla/) and approved seller and privacy policies. Review customer workloads, data flows and actual retention. |
| Product copy and navigation | `src/components/marketing.tsx`, `src/components/membership.tsx`, `src/components/site-shell.tsx` and `src/lib/locale.ts`. Confirm all three locales refer to the same price, workload and ordering rules. |
| API copy | The OpenAPI contract and working sample. Verify a human-pays order, an expired hold and a key revocation when changed API docs affect them. |

Review price and legal changes with the owners above. Preview desktop and mobile, follow links, and check CTA and screen-reader labels in all locales. The release owner approves the final version for publishing. Keep the approved revision and the prior archive for rollback. An agent that drafts copy needs code and approved facts, without production publication credentials.
