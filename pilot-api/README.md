# remotemac.ai procurement pilot API

Run from the `source` directory with Node.js 22.13 or later:

```sh
REMOTEMAC_DEMO=1 node --env-file-if-exists=.env pilot-api/server.mjs
```

The service listens on `http://127.0.0.1:3031`. The explicit demo flag and loopback address are required because the simulated login allows the caller to choose its role and organization. Leave this service off public hosts. Your local use creates a SQLite file in `pilot-api/.state/`. Set `REMOTEMAC_DEMO_DB` to use a separate file or `REMOTEMAC_API_PORT` to change the port. If the frontend runs on a different port, set `REMOTEMAC_DEMO_ORIGINS` to its exact loopback origin and configure the frontend API URL to match.

The seeded catalog has eight simulated machines, two per US/KR and M4/M6 SKU. Prices are simulated USD cents. A quote lasts 15 minutes and does not reserve a unit. A pending order reserves units for 30 minutes. A paid order becomes rentable when the operator advances it to delivered. The 30-day demo lease begins then. Returned machines await a simulated reset before becoming available again. A refund of a delivered machine also requires reset.

## Try the workflow

1. Open the local web console as a buyer and create a key named `Procurement`. Copy it once into the secret input or environment of your agent.
2. Run the Node.js sample below. It checks the catalog, creates a quote and order, and prints a checkout path for the buyer. Use `us-m4`, `us-m6`, `kr-m4`, or `kr-m6` as the sample argument.
3. Open the checkout path under the local frontend as a buyer in the same demo organization (`demo-acme` by default). Confirm the simulated payment. Switch to the operator console and mark it delivered. Use the agent credential to query the order again. The human buyer can open connection guidance after delivery.

```sh
# Paste the key at the masked zsh prompt. The sample does not print it.
read -rs 'REMOTEMAC_AGENT_KEY?Demo procurement key: '
export REMOTEMAC_AGENT_KEY
node pilot-api/order-example.mjs kr-m6
unset REMOTEMAC_AGENT_KEY
```

Read the [OpenAPI contract](openapi.yaml) for request and response models. Buyers can select key scopes, issue a replacement before revoking an old key, or revoke immediately. A key cannot pay, issue another key, exceed two units per order, enter an operator route, or query another organization's order. Operators can inspect `/api/pilot/inventory` and `/api/pilot/audit`, and record a simulated reset via `POST /api/pilot/machines/{machineId}/reset`.

Run `node --test pilot-api/pilot.test.mjs` to exercise the HTTP request handler and persistent database without opening a socket. The tests cover organization boundaries, human payment, key revocation, concurrent reservation, timeouts, database restart, and release after reset.

This pilot uses fake inventory, fake payment, placeholder SSH instructions and fake wipe events. A live service requires verified enterprise identity, an approved payment provider and payment confirmation, the warehouse inventory feed, independently verified handoff and wipe, and production monitoring.
