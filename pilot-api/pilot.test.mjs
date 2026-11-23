import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createPilotHandler } from './server.mjs';
import { createPilotStore } from './store.mjs';

const MINUTE = 60_000;

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'remotemac-pilot-'));
  const path = join(directory, 'pilot.sqlite');
  let timestamp = Date.UTC(2026, 10, 23);
  const now = () => timestamp;
  let store = createPilotStore(path, { now });
  let handler = createPilotHandler({ store });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function request(pathname, { method = 'GET', token, body, idem, origin, host = '127.0.0.1:3031' } = {}) {
    const headers = { host };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (idem) headers['idempotency-key'] = idem;
    if (origin) headers.origin = origin;
    const input = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, headers, url: pathname, socket: { remoteAddress: '127.0.0.1' },
    });
    let json;
    const responseHeaders = new Map();
    const response = {
      setHeader(name, value) { responseHeaders.set(name, value); },
      end(body) { if (body !== undefined) json = JSON.parse(body); },
    };
    await handler(input, response);
    return { status: response.statusCode, json, headers: responseHeaders };
  }
  const ok = async (pathname, args, status = 200) => {
    const result = await request(pathname, args);
    assert.equal(result.status, status, JSON.stringify(result.json));
    return result.json;
  };
  const fail = async (pathname, args, status, code) => {
    const result = await request(pathname, args);
    assert.equal(result.status, status, JSON.stringify(result.json));
    assert.equal(result.json.error.code, code);
  };
  return {
    request, ok, fail,
    advance(minutes) { timestamp += minutes * MINUTE; },
    restart() {
      store.close();
      store = createPilotStore(path, { now });
      handler = createPilotHandler({ store });
    },
    async session(role, organizationId) {
      const session = await ok('/api/pilot/session', { method: 'POST', body: { role, organizationId } }, 201);
      return session.token;
    },
    async quote(token, sku = 'us-m4', quantity = 1) {
      const { quote } = await ok('/api/v1/quotes', { method: 'POST', token, body: { sku, quantity } }, 201);
      return quote;
    },
    async order(token, quoteId, idem = 'first-order', status = 201) {
      const { order } = await ok('/api/v1/orders', { method: 'POST', token, body: { quoteId }, idem }, status);
      return order;
    },
  };
}

test('an agent creates a durable order, a human pays, and an operator delivers', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const viewer = await api.session('viewer');
  const operator = await api.session('operator');
  const outsider = await api.session('buyer', 'demo-orbit');
  const catalog = await api.ok('/api/v1/catalog');
  assert.equal(catalog.demo, true);
  assert.equal(catalog.items.reduce((sum, row) => sum + row.available, 0), 8);

  const { key, token: agent } = await api.ok('/api/v1/keys', { method: 'POST', token: buyer, body: { name: 'Procurement' } }, 201);
  const { keys } = await api.ok('/api/v1/keys', { token: buyer });
  assert.deepEqual(keys, [key]);
  assert.ok(!JSON.stringify(keys).includes(agent));
  const quote = await api.quote(agent, 'kr-m6', 2);
  assert.equal(quote.totalCents, 33800);
  const order = await api.order(agent, quote.id);
  const orderPath = `/api/v1/orders/${order.id}`;
  const actions = `/api/pilot/orders/${order.id}`;
  assert.equal(order.status, 'pending_payment');
  assert.equal(order.checkoutPath, `/checkout/?order=${order.id}`);
  assert.equal(order.connection, undefined);
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'kr-m6').available, 0);
  await api.fail(orderPath, { token: outsider }, 404, 'order_not_found');
  await api.fail(`${actions}/pay`, { method: 'POST', token: agent }, 403, 'forbidden');
  await api.fail(`${actions}/pay`, { method: 'POST', token: outsider }, 404, 'order_not_found');
  await api.fail(`${actions}/pay`, { method: 'POST', token: viewer }, 403, 'forbidden');
  await api.fail(`${actions}/deliver`, { method: 'POST', token: operator }, 409, 'invalid_order_status');

  await api.restart();
  assert.equal((await api.order(agent, quote.id, 'first-order', 200)).id, order.id);
  const payment = await api.ok(`${actions}/pay`, { method: 'POST', token: buyer });
  assert.equal(payment.order.status, 'paid');
  assert.deepEqual(await api.ok(`${actions}/pay`, { method: 'POST', token: buyer }), payment);
  assert.equal((await api.ok(`${actions}/deliver`, { method: 'POST', token: operator })).order.status, 'delivered');
  assert.equal((await api.ok(orderPath, { token: buyer })).order.connection.method, 'ssh');
  assert.equal((await api.ok(orderPath, { token: agent })).order.connection, undefined);
  const audit = await api.ok('/api/pilot/audit', { token: operator });
  assert.ok(audit.events.some(event => event.action === 'order.delivered' && event.subjectId === order.id));
  assert.equal(audit.events.filter(event => event.action === 'order.paid').length, 1);
  assert.ok(!JSON.stringify(audit).includes(agent));
  await api.ok(`/api/v1/keys/${key.id}`, { method: 'DELETE', token: buyer });
  await api.fail(orderPath, { token: agent }, 401, 'unauthorized');
  await api.fail('/api/v1/catalog', { origin: 'https://untrusted.example' }, 403, 'origin_denied');
});

test('the last machine is held once, stale holds expire, and expired quotes cannot order', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const outside = await api.session('buyer', 'demo-orbit');
  const first = await api.quote(buyer, 'us-m4', 2);
  const second = await api.quote(outside, 'us-m4', 2);
  const tryOrder = (token, quoteId) => api.request('/api/v1/orders', {
    method: 'POST', token, body: { quoteId }, idem: 'request-1',
  });
  const results = await Promise.all([tryOrder(buyer, first.id), tryOrder(outside, second.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [201, 409]);
  const order = results.find(x => x.status === 201).json.order;
  const winner = order.organizationId === 'demo-acme' ? buyer : outside;
  const quoteId = winner === buyer ? first.id : second.id;
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId }, idem: 'other' }, 409, 'quote_used');
  const otherQuote = await api.quote(winner, 'us-m6');
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId: otherQuote.id }, idem: 'request-1' }, 409, 'idempotency_conflict');
  api.advance(31);
  assert.equal((await api.ok(`/api/v1/orders/${order.id}`, { token: winner })).order.status, 'expired');
  await api.fail(`/api/pilot/orders/${order.id}/pay`, { method: 'POST', token: winner }, 409, 'invalid_order_status');
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'us-m4').available, 2);
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId: otherQuote.id }, idem: 'other' }, 409, 'quote_expired');
});

test('machine stays unavailable after simulated lease end until operator resets it', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const operator = await api.session('operator');
  const reader = (await api.ok('/api/v1/keys', { method: 'POST', token: buyer, body: { name: 'Order reader', scopes: ['orders:read'] } }, 201)).token;
  await api.fail('/api/v1/quotes', { method: 'POST', token: reader, body: { sku: 'us-m4', quantity: 1 } }, 403, 'forbidden');
  const quote = await api.quote(buyer);
  const order = await api.order(buyer, quote.id);
  const actions = `/api/pilot/orders/${order.id}`;
  await api.ok(`${actions}/pay`, { method: 'POST', token: buyer });
  await api.ok(`${actions}/deliver`, { method: 'POST', token: operator });
  api.advance(30 * 24 * 60 + 1);
  const renewedBuyer = await api.session('buyer');
  const renewedOperator = await api.session('operator');
  const { order: returned } = await api.ok(`/api/v1/orders/${order.id}`, { token: renewedBuyer });
  assert.equal(returned.status, 'returned');
  assert.equal(returned.connection, undefined);
  const { machines } = await api.ok('/api/pilot/inventory', { token: renewedOperator });
  const affected = machines.find(machine => machine.sku === 'us-m4' && machine.state === 'cleaning');
  assert.ok(affected);
  await api.fail(`/api/pilot/machines/${affected.id}/reset`, { method: 'POST', token: renewedBuyer }, 403, 'forbidden');
  await api.ok(`/api/pilot/machines/${affected.id}/reset`, { method: 'POST', token: renewedOperator });
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'us-m4').available, 2);
});

test('the static frontend preflights procurement without opening browser access to other hosts', async t => {
  const api = await fixture(t);
  const origin = 'http://localhost:3000';
  const preflight = await api.request('/api/v1/orders', { method: 'OPTIONS', origin });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type, Idempotency-Key');
  await api.fail('/api/v1/catalog', { host: 'outside.example:3031' }, 403, 'invalid_host');
});
