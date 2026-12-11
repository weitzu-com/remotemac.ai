# Enterprise ordering

This Cloudflare Worker is independent of the Hostinger marketing site and of the loopback pilot. Its same-origin browser console supports English, Simplified Chinese and Korean. The [agent contract](openapi.yaml) covers scoped key requests.

The [hosted staging console](https://remotemac-orders-staging.kenny-bd6.workers.dev/console) has test ordering enabled with a separate D1 database. Sign in from the console with the allowlisted Cloudflare Access identity. The temporary [Stripe CLI Sandbox](https://docs.stripe.com/cli/sandbox) expires December 4, 2026. Refresh the Sandbox secrets and recreate the signed webhook destination before running a test after expiration.

## Test first

From the source directory with Node 22, run `npm ci` and `npm run test:orders`. The end-to-end tests run the Worker and a local D1 database, with a test-signed Access identity and synthetic Stripe network responses. They execute the purchase, human checkout, signed payment, and staff handoff routes for US M4 and KR M1. They do not submit charges or connect physical machines.

In the hosted pre-release, use a separate D1 database, Access audience, domain and Stripe Sandbox webhook secret. Start with `MODE=test` and `ORDERING_ENABLED=false`. Provision a test buyer and staff identity in the Access policy and the D1 organization/member tables. Keep the worker unlinked from the public Hostinger site. After connecting Stripe Sandbox, load labeled fixture stock with manually agreed test rates and set `ORDERING_ENABLED=true` **in staging only**.

Hosted staging has one U.S. M4 and two South Korean M1 fixtures, all with 256 GB SSD. The test totals for one unit are USD 129 and USD 89 respectively. Staff can deliver to the built-in `/sandbox-handoff/{orderId}` endpoint in test mode. It requires the buyer's session and shows the recorded delivery state. Physical equipment acceptance is tracked separately.

The pilot devices reported on November 27, 2026 are one U.S. M4 and two South Korean M1 units, all with 256 GB SSD. Delivery is expected December 1. Confirm the asset IDs, memory sizes, paid rates, local access and a named operator before inserting any production inventory. The migrations insert no accounts, credentials, rates or stock.

## Cloudflare runtime

| Binding | Purpose |
| --- | --- |
| `DB` | Dedicated D1 binding. Apply both SQL files in order to each separate environment. |
| `MODE` | `test` for Stripe Sandbox and `live` for the approved live account. |
| `APP_ORIGIN` | Exact HTTPS origin, with no path or trailing slash. Reject other hosts. |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUDIENCE` | Verified Cloudflare Access team domain and exact audience. Protect only `/auth/login` with the buyer/operator Access app. A valid signed identity also needs an active D1 organization/member. |
| `ORDERING_ENABLED` | Set to `true` only after the environment's prerequisites are verified. Leave off for the initial greenfield deployment. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Inject through Cloudflare secret bindings and use separate secrets for staging and production. Set up a Stripe HTTPS destination at `/webhooks/stripe` for `checkout.session.completed`. |
| `ORDER_WRITE_LIMITER` | Workers Rate Limiting binding, for example 30 quote/order/key/checkout writes per organization per minute. Required to enable live ordering. |
| `HANDOFF_ORIGIN` | Exact HTTPS origin of the authenticated device access portal. Staff can submit links only to this origin. Access to the device must still be enforced by that portal. |

The browser creates an HTTP-only cookie after validating Cloudflare Access JWT signature, audience, issuer and membership. Turn off a member or organization in D1 to disable their sessions on the next request. Staff accounts should be specifically allowlisted. API keys are organization-scoped, time-limited, stored as hashes and displayed on creation only. Give a key to the agent via its secret store.

## Sandbox acceptance and launch

1. Use a dedicated test buyer to create a key with catalog, quotes, order write and order read scopes. Create one US M4 order and one KR M1 order. Confirm the same idempotency key returns the same order, each region holds only its own stock, and another organization cannot read either order.
2. For each order, use a signed-in buyer and Stripe Sandbox test card on the hosted page. Confirm the app remains pending until a matching signed callback arrives. Redeliver the webhook and verify the same payment and inventory allocation. Verify the buyer receives no handoff before payment.
3. Verify the staff identity can inspect paid orders and supply a handoff to an authorized test portal. Confirm the buyer alone can see it, the two agents' keys cannot initiate checkout or delivery, and key revocation takes effect immediately.
4. Sign off actual device and contract readiness, tax and billing treatment, authorized payment account, configured Access policy, expiry, chargeback/refund reconciliation and D1 recovery. Do not import staging accounts, prices, machines or keys into the live database.
5. Deploy a live Worker with ordering disabled and verify hostname, TLS, authorization and backups. After the two full sandbox flows and approved commercial details, enable the first enterprise cohort. Verify controlled live transactions and asset connection before exposing the console from Hostinger.

Orders hold inventory for 45 minutes. A buyer must start Stripe checkout while enough of the hold remains for Stripe's minimum session duration. A verified paid order stays reserved until staff delivery. Delivered devices cannot re-enter stock automatically at term end. Expired or mismatched paid events go to operator review at `GET /api/v1/payment-reviews`; reconcile in the merchant dashboard and secure refunds according to the contract. Buyer-facing agents get status without customer connection details.

Disable new ordering to halt checkout and reservations while keeping webhook intake, order lookup and staff reconciliation available. Roll back production code via the prior Cloudflare deployment, retaining applied D1 data and the webhook destination. The Hostinger static public site has no production purchasing link until the separate launch passes.
