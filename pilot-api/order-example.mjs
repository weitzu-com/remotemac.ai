import { randomUUID } from 'node:crypto';

const token = process.env.REMOTEMAC_AGENT_KEY;
const sku = process.argv[2];
if (!token?.startsWith('rmk_demo_') || !/^(us|kr|my|sg|vn|ae)-m[46]$/.test(sku ?? '')) {
  console.error('Set REMOTEMAC_AGENT_KEY to a demo key and pass a SKU, for example kr-m6.');
  process.exit(1);
}

const api = 'http://127.0.0.1:3031';
async function call(path, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const response = await fetch(`${api}${path}`, { method, headers, body: body && JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${result.error.code}: ${result.error.message}`);
  return result;
}

try {
  const { items } = await call('/api/v1/catalog');
  const item = items.find(item => item.sku === sku);
  if (item?.monthlyPriceCents === null) throw new Error('This region is planned and priced by quote. Contact the pilot team.');
  if (!item?.available) throw new Error('No test inventory available for this SKU.');
  const { quote } = await call('/api/v1/quotes', { method: 'POST', body: { sku, quantity: 1 } });
  const { order } = await call('/api/v1/orders', {
    method: 'POST', body: { quoteId: quote.id }, idempotencyKey: randomUUID(),
  });
  const current = await call(`/api/v1/orders/${order.id}`);
  console.log(JSON.stringify({
    orderId: order.id, status: current.order.status, currency: order.currency,
    totalCents: order.totalCents, checkoutPath: order.checkoutPath, expiresAt: order.expiresAt,
  }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
