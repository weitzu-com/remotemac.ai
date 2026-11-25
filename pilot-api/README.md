# remotemac.ai procurement pilot API

Run from the `source` directory with Node.js 22.13 or later:

```sh
REMOTEMAC_DEMO=1 node --env-file-if-exists=.env pilot-api/server.mjs
```

The service listens on `http://127.0.0.1:3031`. The explicit demo flag and loopback address are required because the simulated login allows the caller to choose its role and organization. Leave this service off public hosts. Your local use creates a SQLite file in `pilot-api/.state/`. Set `REMOTEMAC_DEMO_DB` to use a separate file or `REMOTEMAC_API_PORT` to change the port. If the frontend runs on a different port, set `REMOTEMAC_DEMO_ORIGINS` to its exact loopback origin and configure the frontend API URL to match.

The seeded catalog lists six regions: `us`, `kr`, `my`, `sg`, `vn`, and `ae`. It has eight simulated machines, two per US/KR and M4/M6 SKU. Malaysia, Singapore, Vietnam, and the UAE are planned regions: their SKUs have `status: "planned"`, no machines, and a null `monthlyPriceCents`, and quoting one returns `409 quote_required`. A database created by the two-region pilot is upgraded when the service starts. Prices are simulated USD cents. A quote lasts 15 minutes and does not reserve a unit. A pending order reserves units for 30 minutes. A paid order becomes rentable when the operator advances it to delivered. The 30-day demo lease begins then. Returned machines await a simulated reset before becoming available again. A refund of a delivered machine also requires reset.

## Try the workflow

1. Open the local web console as a buyer and create a key named `Procurement`. Copy it once into the secret input or environment of your agent.
2. Run the Node.js sample below. It checks the catalog, creates a quote and order, and prints a checkout path for the buyer. Use `us-m4`, `us-m6`, `kr-m4`, or `kr-m6` as the sample argument. A planned-region SKU such as `sg-m6` reports that the price is by quote.
3. Open the checkout path under the local frontend as a buyer in the same demo organization (`demo-acme` by default). Confirm the simulated payment. Switch to the operator console and mark it delivered. Use the agent credential to query the order again. The human buyer can open connection guidance after delivery.

```sh
# Paste the key at the masked zsh prompt. The sample does not print it.
read -rs 'REMOTEMAC_AGENT_KEY?Demo procurement key: '
export REMOTEMAC_AGENT_KEY
node pilot-api/order-example.mjs kr-m6
unset REMOTEMAC_AGENT_KEY
```

Read the [OpenAPI contract](openapi.yaml) for request and response models. Buyers can select key scopes, issue a replacement before revoking an old key, or revoke immediately. A key cannot pay, issue another key, exceed two units per order, enter an operator route, or query another organization's order. Operators can inspect `/api/pilot/inventory` and `/api/pilot/audit`, and record a simulated reset via `POST /api/pilot/machines/{machineId}/reset`.

## Membership demo

The demo session accepts four member roles besides `buyer`, `viewer`, and `operator`. A `renter` has the buyer's permissions and `staff` has the operator's, so the purchase flow above works unchanged for them. A `host` or `partner` cannot read orders, quote, or manage keys. Each organization has one member profile per role, and a `buyer` session shares the renter profile.

| Step | Role | Request |
| --- | --- | --- |
| Register | any member role | `POST /api/v1/members` with `displayName` |
| Verify or change tier | staff | `POST /api/pilot/members/{id}/verify` |
| List a machine | host | `POST /api/v1/listings` with `region`, `model`, optional `quantity` and `monthlyPriceCents` |
| Review the listing | staff | `POST /api/pilot/listings/{id}/review` with `decision` |
| Book | renter | `POST /api/v1/bookings` with `listingId` and `months` |
| Accept, pay, cancel | host, renter, either or staff | `POST /api/v1/bookings/{id}/accept`, `/pay`, `/cancel` |
| Deliver | staff | `POST /api/pilot/bookings/{id}/deliver` with optional `partnerMemberId` |
| Review each other | host and renter | `POST /api/v1/bookings/{id}/reviews` with `rating` |
| Read settlement | host, partner, staff | `GET /api/v1/settlements` |

Tiers are guest, verified, and enterprise for renters; new host, verified host, and superhost for hosts; applicant, certified partner, and strategic partner for partners. Staff is internal. A listing is approved only for a verified host, a renter pays only after verification, and only a certified partner can share in a delivery. Both reviews of a booking are published together.

`GET /api/v1/membership/terms` returns the figures the demo uses: a 10% platform fee, a 5% partner share paid from that fee, a deposit hold of one month of rent, and settlement due 7 days after delivery. They are demo data with `binding: false`. The actual rates, deposit, settlement cycle, and cancellation terms come from the signed contract.

Run `node --test pilot-api/pilot.test.mjs` to exercise the HTTP request handler and persistent database without opening a socket. The tests cover organization boundaries, human payment, key revocation, concurrent reservation, timeouts, database restart, and release after reset. They also cover planned regions, the upgrade of a two-region database, the membership flow from registration to settlement, and the limits of each member role.

This pilot uses fake inventory, fake payment, placeholder SSH instructions and fake wipe events. A live service requires verified enterprise identity, an approved payment provider and payment confirmation, the warehouse inventory feed, independently verified handoff and wipe, and production monitoring.
