import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SCOPE_SET = ['catalog:read', 'quotes:write', 'orders:write', 'orders:read'];
// us and kr carry simulated prices and stock. The other regions are planned: no price, no stock.
export const REGIONS = ['us', 'kr', 'my', 'sg', 'vn', 'ae'];
const PILOT_REGIONS = ['us', 'kr'];
const MODELS = ['M4', 'M6'];
export const ORGANIZATIONS = ['demo-acme', 'demo-orbit'];
export const SESSION_ROLES = ['buyer', 'viewer', 'operator', 'host', 'renter', 'staff', 'partner'];
// Legacy console roles map onto member roles so the existing purchase flow keeps working.
const MEMBER_ROLE = { buyer: 'renter', renter: 'renter', operator: 'staff', staff: 'staff', host: 'host', partner: 'partner' };
const TIERS = {
  renter: ['guest', 'verified', 'enterprise'],
  host: ['new_host', 'verified_host', 'superhost'],
  partner: ['applicant', 'certified_partner', 'strategic_partner'],
  staff: ['internal'],
};
// Simulated figures for the local demo only. Real rates, deposits and settlement cycles come from the signed contract.
export const DEMO_TERMS = Object.freeze({
  demo: true,
  binding: false,
  notice: 'Demo data. The signed contract prevails.',
  currency: 'USD',
  platformFeeBps: 1000,
  partnerShareBps: 500,
  depositMonths: 1,
  settlementDelayDays: 7,
});
const ACTIVE_BOOKINGS = "('requested','accepted','paid','delivered')";

export class PilotError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function reject(status, code, message) {
  throw new PilotError(status, code, message);
}

function hash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function iso(millis) {
  return millis === null ? null : new Date(millis).toISOString();
}

const catalogTable = name => `
  CREATE TABLE IF NOT EXISTS ${name} (
    sku TEXT PRIMARY KEY, region TEXT NOT NULL, model TEXT NOT NULL,
    monthly_price_cents INTEGER CHECK(monthly_price_cents IS NULL OR monthly_price_cents > 0),
    status TEXT NOT NULL DEFAULT 'pilot' CHECK(status IN ('pilot','planned'))
  ) STRICT;
`;

const schema = `${catalogTable('catalog')}
  CREATE TABLE IF NOT EXISTS credentials (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, kind TEXT NOT NULL, role TEXT NOT NULL,
    name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, sku TEXT NOT NULL REFERENCES catalog(sku),
    quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 2), total_cents INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
    idem TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN (
      'pending_payment','paid','delivered','expired','returned','refunded'
    )), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    paid_at INTEGER, delivered_at INTEGER, due_back_at INTEGER, refunded_at INTEGER,
    UNIQUE(org, idem)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS machines (
    id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog(sku),
    state TEXT NOT NULL CHECK(state IN ('available','reserved','in_use','cleaning')),
    order_id TEXT REFERENCES orders(id),
    CHECK ((state IN ('reserved','in_use')) = (order_id IS NOT NULL))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, org TEXT NOT NULL, actor_id TEXT NOT NULL,
    action TEXT NOT NULL, subject_id TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY, org TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('host','renter','staff','partner')),
    display_name TEXT NOT NULL, tier TEXT NOT NULL, verified_at INTEGER, created_at INTEGER NOT NULL,
    UNIQUE(org, role)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY, host_id TEXT NOT NULL REFERENCES members(id), region TEXT NOT NULL, model TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
    monthly_price_cents INTEGER CHECK(monthly_price_cents IS NULL OR monthly_price_cents > 0),
    status TEXT NOT NULL CHECK(status IN ('pending_review','approved','rejected')),
    created_at INTEGER NOT NULL, reviewed_at INTEGER, reviewed_by TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES listings(id),
    renter_id TEXT NOT NULL REFERENCES members(id), partner_id TEXT REFERENCES members(id),
    months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 12),
    rent_cents INTEGER NOT NULL CHECK(rent_cents > 0), deposit_cents INTEGER NOT NULL CHECK(deposit_cents >= 0),
    status TEXT NOT NULL CHECK(status IN ('requested','accepted','paid','delivered','cancelled')),
    created_at INTEGER NOT NULL, accepted_at INTEGER, paid_at INTEGER, delivered_at INTEGER, cancelled_at INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS settlements (
    id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id),
    kind TEXT NOT NULL CHECK(kind IN ('platform_fee','host_payout','partner_share')),
    member_id TEXT REFERENCES members(id), amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
    due_at INTEGER NOT NULL, created_at INTEGER NOT NULL, UNIQUE(booking_id, kind)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bookings(id),
    author_id TEXT NOT NULL REFERENCES members(id), subject_id TEXT NOT NULL REFERENCES members(id),
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT NOT NULL,
    created_at INTEGER NOT NULL, UNIQUE(booking_id, author_id)
  ) STRICT;
`;

const isStaff = actor => actor?.kind === 'session' && (actor.role === 'operator' || actor.role === 'staff');
const memberRole = actor => (actor?.kind === 'session' && MEMBER_ROLE[actor.role]) || null;

const orderSelect = `SELECT orders.*, quotes.sku, quotes.quantity, quotes.total_cents
  FROM orders JOIN quotes ON quotes.id = orders.quote_id`;

function quoteView(row) {
  return {
    id: row.id, sku: row.sku, quantity: row.quantity, totalCents: row.total_cents,
    currency: 'USD', expiresAt: iso(row.expires_at),
  };
}

function orderView(row, actor) {
  const result = {
    id: row.id, sku: row.sku, quantity: row.quantity, totalCents: row.total_cents,
    organizationId: row.org, currency: 'USD', status: row.status,
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
    paidAt: iso(row.paid_at), deliveredAt: iso(row.delivered_at),
    dueBackAt: iso(row.due_back_at), refundedAt: iso(row.refunded_at),
    checkoutPath: `/checkout/?order=${encodeURIComponent(row.id)}`,
  };
  if (row.status === 'delivered' && actor.kind === 'session' && !isStaff(actor)) {
    result.connection = {
      method: 'ssh',
      instructions: 'Delivery simulation. A live lease will show connection instructions after verification. No machine or SSH endpoint is allocated in this demo.',
    };
  }
  return result;
}

function keyView(row) {
  return {
    id: row.id, name: row.name, scopes: JSON.parse(row.scopes),
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
    revokedAt: iso(row.revoked_at),
  };
}

export function createPilotStore(filename, { now = Date.now } = {}) {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  // Databases from the two-region pilot required a price on every SKU. Rebuild that table once so
  // planned regions can be listed without a price. Foreign keys stay off during the rebuild.
  const legacy = db.prepare("SELECT name FROM pragma_table_info('catalog')").all().map(column => column.name);
  if (legacy.length && !legacy.includes('status')) {
    db.exec(`PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE; ${catalogTable('catalog_next')}
      INSERT INTO catalog_next SELECT sku, region, model, monthly_price_cents, 'pilot' FROM catalog;
      DROP TABLE catalog; ALTER TABLE catalog_next RENAME TO catalog; COMMIT;`);
  }
  db.exec('PRAGMA foreign_keys=ON;');
  db.exec(schema);
  const get = (query, ...args) => db.prepare(query).get(...args);
  const all = (query, ...args) => db.prepare(query).all(...args);
  const run = (query, ...args) => db.prepare(query).run(...args);

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    for (const region of REGIONS) {
      for (const model of MODELS) {
        const sku = `${region}-${model.toLowerCase()}`;
        const pilot = PILOT_REGIONS.includes(region);
        run('INSERT OR IGNORE INTO catalog VALUES (?, ?, ?, ?, ?)', sku, region, model,
          pilot ? (model === 'M4' ? 12900 : 16900) : null, pilot ? 'pilot' : 'planned');
        for (let number = 1; pilot && number <= 2; number++) {
          run("INSERT OR IGNORE INTO machines VALUES (?, ?, 'available', NULL)", `${sku}-${number}`, sku);
        }
      }
    }
  });

  function audit(actorId, org, action, subjectId, at = now()) {
    run('INSERT INTO audit(at, org, actor_id, action, subject_id) VALUES (?, ?, ?, ?, ?)', at, org, actorId, action, subjectId);
  }

  function createCredential(kind, role, org, name, scopes) {
    const id = randomUUID();
    const token = `${kind === 'session' ? 'rms_demo' : 'rmk_demo'}_${randomBytes(32).toString('base64url')}`;
    const at = now();
    const expires = at + (kind === 'session' ? 8 * 60 * MINUTE : 30 * DAY);
    run('INSERT INTO credentials VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)', id, org, kind, role, name, hash(token), JSON.stringify(scopes), at, expires);
    return { token, row: get('SELECT * FROM credentials WHERE id = ?', id) };
  }

  function expireLeases() {
    const at = now();
    transaction(() => {
      const expired = all(`SELECT id, org, status FROM orders
        WHERE (status = 'pending_payment' AND expires_at <= ?)
          OR (status = 'delivered' AND due_back_at <= ?)`, at, at);
      for (const order of expired) {
        const returned = order.status === 'delivered';
        const state = returned ? 'returned' : 'expired';
        run('UPDATE orders SET status = ? WHERE id = ?', state, order.id);
        run('UPDATE machines SET state = ?, order_id = NULL WHERE order_id = ?', returned ? 'cleaning' : 'available', order.id);
        audit('system', order.org, `order.${state}`, order.id, at);
      }
    });
  }

  function findOrder(actor, id) {
    const row = get(`${orderSelect} WHERE orders.id = ?`, id);
    if (!row || (row.org !== actor.org && !isStaff(actor))) {
      reject(404, 'order_not_found', 'Order not found.');
    }
    return row;
  }

  function changeOrder(actor, id, action) {
    expireLeases();
    return transaction(() => {
      const order = findOrder(actor, id);
      const at = now();
      if (action === 'pay' && order.status === 'pending_payment' && order.expires_at <= at) {
        reject(409, 'order_expired', 'The payment window has expired. Request a fresh quote.');
      }
      const transitions = {
        pay: { from: ['pending_payment'], to: 'paid' },
        deliver: { from: ['paid'], to: 'delivered' },
        refund: { from: ['paid', 'delivered'], to: 'refunded' },
      };
      const { from, to } = transitions[action];
      if (order.status === to || (action === 'pay' && order.status === 'delivered')) {
        return orderView(order, actor);
      }
      if (!from.includes(order.status)) {
        reject(409, 'invalid_order_status', `You cannot ${action} an order in status ${order.status}.`);
      }
      if (action === 'pay') {
        run("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ?", at, id);
      } else if (action === 'deliver') {
        run("UPDATE orders SET status = 'delivered', delivered_at = ?, due_back_at = ? WHERE id = ?", at, at + 30 * DAY, id);
        run("UPDATE machines SET state = 'in_use' WHERE order_id = ?", id);
      } else {
        run("UPDATE orders SET status = 'refunded', refunded_at = ? WHERE id = ?", at, id);
        run('UPDATE machines SET state = ?, order_id = NULL WHERE order_id = ?', order.status === 'delivered' ? 'cleaning' : 'available', id);
      }
      audit(actor.id, order.org, `order.${to}`, id, at);
      return orderView(findOrder(actor, id), actor);
    });
  }

  // ── Membership demo: members, host listings, renter bookings, staff review and delivery, settlement records ──
  const forbidden = () => reject(403, 'forbidden', 'This action requires a different role or scope.');

  function ownMember(actor) {
    const role = memberRole(actor);
    return role ? get('SELECT * FROM members WHERE org = ? AND role = ?', actor.org, role) : undefined;
  }

  function requireMember(actor, roles) {
    if (!roles.includes(memberRole(actor))) forbidden();
    return ownMember(actor) ?? reject(409, 'member_required', 'Register a member profile for this role first.');
  }

  function memberView(row) {
    const rating = get('SELECT COUNT(*) AS count, AVG(rating) AS average FROM reviews WHERE subject_id = ?', row.id);
    return {
      id: row.id, organizationId: row.org, role: row.role, displayName: row.display_name, tier: row.tier,
      verified: row.verified_at !== null, verifiedAt: iso(row.verified_at), createdAt: iso(row.created_at),
      rating: { count: rating.count, average: rating.count ? Math.round(rating.average * 10) / 10 : null },
    };
  }

  const listingSelect = `SELECT l.*, m.display_name AS host_name, m.tier AS host_tier, m.org AS host_org,
    l.quantity - (SELECT COUNT(*) FROM bookings b WHERE b.listing_id = l.id AND b.status IN ${ACTIVE_BOOKINGS}) AS open_quantity
    FROM listings l JOIN members m ON m.id = l.host_id`;

  function listingView(row) {
    return {
      id: row.id, hostMemberId: row.host_id, hostName: row.host_name, hostTier: row.host_tier,
      region: row.region, model: row.model, quantity: row.quantity, availableQuantity: Math.max(row.open_quantity, 0),
      monthlyPriceCents: row.monthly_price_cents, currency: 'USD', status: row.status,
      createdAt: iso(row.created_at), reviewedAt: iso(row.reviewed_at), demo: true,
    };
  }

  const bookingSelect = `SELECT b.*, l.host_id, l.region, l.model FROM bookings b JOIN listings l ON l.id = b.listing_id`;

  function bookingView(row, actor) {
    const viewer = ownMember(actor)?.id;
    const reviews = all('SELECT * FROM reviews WHERE booking_id = ? ORDER BY created_at', row.id);
    // Reviews are published together once both sides have written one. Until then an author sees only their own.
    const visible = reviews.length === 2 || isStaff(actor) ? reviews : reviews.filter(review => review.author_id === viewer);
    return {
      id: row.id, listingId: row.listing_id, region: row.region, model: row.model,
      renterMemberId: row.renter_id, hostMemberId: row.host_id, partnerMemberId: row.partner_id,
      months: row.months, rentCents: row.rent_cents, depositCents: row.deposit_cents,
      depositStatus: { paid: 'held', delivered: 'held', cancelled: 'released' }[row.status] ?? 'not_held',
      currency: 'USD', status: row.status, createdAt: iso(row.created_at), acceptedAt: iso(row.accepted_at),
      paidAt: iso(row.paid_at), deliveredAt: iso(row.delivered_at), cancelledAt: iso(row.cancelled_at),
      reviews: visible.map(review => ({
        authorMemberId: review.author_id, subjectMemberId: review.subject_id, rating: review.rating,
        comment: review.comment, createdAt: iso(review.created_at),
      })),
      demo: true,
    };
  }

  function findBooking(actor, id) {
    const row = get(`${bookingSelect} WHERE b.id = ?`, id);
    const viewer = ownMember(actor)?.id;
    if (!row || !(isStaff(actor) || (viewer && [row.renter_id, row.host_id, row.partner_id].includes(viewer)))) {
      reject(404, 'booking_not_found', 'Booking not found.');
    }
    return row;
  }

  const membership = {
    membershipTerms: () => ({ ...DEMO_TERMS, tiers: TIERS }),
    registerMember(actor, displayName) {
      const role = memberRole(actor);
      if (!role) forbidden();
      if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 80 || /[\x00-\x1f\x7f]/.test(displayName)) {
        reject(400, 'invalid_member', 'Provide a display name from 1 to 80 characters.');
      }
      return transaction(() => {
        const existing = ownMember(actor);
        if (existing) return { member: memberView(existing), created: false };
        const id = randomUUID();
        const at = now();
        // Staff is an internal permission, so there is nothing for a reviewer to verify.
        run('INSERT INTO members VALUES (?, ?, ?, ?, ?, ?, ?)', id, actor.org, role, displayName.trim(), TIERS[role][0], role === 'staff' ? at : null, at);
        audit(actor.id, actor.org, 'member.registered', id, at);
        return { member: memberView(get('SELECT * FROM members WHERE id = ?', id)), created: true };
      });
    },
    member(actor) {
      if (!memberRole(actor)) forbidden();
      const row = ownMember(actor);
      return row ? memberView(row) : null;
    },
    members(actor) {
      if (!isStaff(actor)) forbidden();
      return all('SELECT * FROM members ORDER BY created_at, id LIMIT 200').map(memberView);
    },
    verifyMember(actor, id, tier) {
      if (!isStaff(actor)) forbidden();
      return transaction(() => {
        const row = get('SELECT * FROM members WHERE id = ?', id);
        if (!row) reject(404, 'member_not_found', 'Member not found.');
        const next = tier ?? (row.role === 'staff' ? 'internal' : TIERS[row.role][Math.max(1, TIERS[row.role].indexOf(row.tier))]);
        if (!TIERS[row.role].includes(next) || (row.role !== 'staff' && next === TIERS[row.role][0])) {
          reject(400, 'invalid_tier', `Choose a verified tier for a ${row.role}: ${TIERS[row.role].slice(row.role === 'staff' ? 0 : 1).join(', ')}.`);
        }
        const at = now();
        run('UPDATE members SET tier = ?, verified_at = COALESCE(verified_at, ?) WHERE id = ?', next, at, id);
        audit(actor.id, row.org, 'member.verified', id, at);
        return memberView(get('SELECT * FROM members WHERE id = ?', id));
      });
    },
    createListing(actor, { region, model, quantity = 1, monthlyPriceCents = null }) {
      const host = requireMember(actor, ['host']);
      if (!REGIONS.includes(region) || !MODELS.includes(model) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20
        || !(monthlyPriceCents === null || (Number.isInteger(monthlyPriceCents) && monthlyPriceCents > 0 && monthlyPriceCents <= 10_000_000))) {
        reject(400, 'invalid_listing', 'Provide a supported region and model, a quantity from 1 to 20, and a positive price in cents or null for quote on request.');
      }
      const id = randomUUID();
      const at = now();
      run("INSERT INTO listings VALUES (?, ?, ?, ?, ?, ?, 'pending_review', ?, NULL, NULL)", id, host.id, region, model, quantity, monthlyPriceCents, at);
      audit(actor.id, actor.org, 'listing.created', id, at);
      return listingView(get(`${listingSelect} WHERE l.id = ?`, id));
    },
    listings(actor) {
      const role = memberRole(actor);
      if (!role) forbidden();
      const rows = role === 'staff' ? all(`${listingSelect} ORDER BY l.created_at DESC LIMIT 100`)
        : role === 'host' ? all(`${listingSelect} WHERE l.host_id = ? ORDER BY l.created_at DESC LIMIT 100`, ownMember(actor)?.id ?? '')
          : all(`${listingSelect} WHERE l.status = 'approved' ORDER BY l.created_at DESC LIMIT 100`);
      return rows.map(listingView);
    },
    reviewListing(actor, id, decision) {
      if (!isStaff(actor)) forbidden();
      if (!['approve', 'reject'].includes(decision)) reject(400, 'invalid_decision', 'Send decision approve or reject.');
      return transaction(() => {
        const row = get(`${listingSelect} WHERE l.id = ?`, id);
        if (!row) reject(404, 'listing_not_found', 'Listing not found.');
        const status = decision === 'approve' ? 'approved' : 'rejected';
        if (row.status === status) return listingView(row);
        if (row.status !== 'pending_review') reject(409, 'invalid_listing_status', `This listing is already ${row.status}.`);
        if (decision === 'approve' && get('SELECT verified_at FROM members WHERE id = ?', row.host_id).verified_at === null) {
          reject(409, 'host_unverified', 'Verify the host before approving a listing.');
        }
        const at = now();
        run('UPDATE listings SET status = ?, reviewed_at = ?, reviewed_by = ? WHERE id = ?', status, at, actor.id, id);
        audit(actor.id, row.host_org, `listing.${status}`, id, at);
        return listingView(get(`${listingSelect} WHERE l.id = ?`, id));
      });
    },
    createBooking(actor, { listingId, months = 1 }) {
      const renter = requireMember(actor, ['renter']);
      if (typeof listingId !== 'string' || !Number.isInteger(months) || months < 1 || months > 12) {
        reject(400, 'invalid_booking', 'A listingId and a whole number of months from 1 to 12 are required.');
      }
      return transaction(() => {
        const listing = get(`${listingSelect} WHERE l.id = ? AND l.status = 'approved'`, listingId);
        if (!listing) reject(404, 'listing_not_found', 'Listing not found.');
        if (listing.monthly_price_cents === null) reject(409, 'quote_required', 'This listing is priced on request. Ask the pilot team for a quote.');
        if (listing.open_quantity < 1) reject(409, 'out_of_stock', 'This listing has no machine left to book.');
        const id = randomUUID();
        const at = now();
        run("INSERT INTO bookings VALUES (?, ?, ?, NULL, ?, ?, ?, 'requested', ?, NULL, NULL, NULL, NULL)", id, listingId, renter.id, months,
          listing.monthly_price_cents * months, listing.monthly_price_cents * DEMO_TERMS.depositMonths, at);
        audit(actor.id, actor.org, 'booking.requested', id, at);
        return bookingView(findBooking(actor, id), actor);
      });
    },
    bookings(actor) {
      const role = memberRole(actor);
      if (!role) forbidden();
      const mine = ownMember(actor)?.id ?? '';
      const column = { renter: 'b.renter_id', host: 'l.host_id', partner: 'b.partner_id' }[role];
      const rows = role === 'staff' ? all(`${bookingSelect} ORDER BY b.created_at DESC LIMIT 100`)
        : all(`${bookingSelect} WHERE ${column} = ? ORDER BY b.created_at DESC LIMIT 100`, mine);
      return rows.map(row => bookingView(row, actor));
    },
    changeBooking(actor, id, action, { partnerMemberId } = {}) {
      return transaction(() => {
        const booking = findBooking(actor, id);
        const me = ownMember(actor);
        const staff = isStaff(actor);
        const isRenter = me?.id === booking.renter_id;
        const isHost = me?.id === booking.host_id;
        const rules = {
          accept: { allowed: isHost, from: ['requested'], to: 'accepted', column: 'accepted_at' },
          pay: { allowed: isRenter, from: ['accepted'], to: 'paid', column: 'paid_at' },
          deliver: { allowed: staff, from: ['paid'], to: 'delivered', column: 'delivered_at' },
          cancel: { allowed: isRenter || isHost || staff, from: ['requested', 'accepted', 'paid'], to: 'cancelled', column: 'cancelled_at' },
        };
        const rule = rules[action];
        if (!rule.allowed) forbidden();
        if (booking.status === rule.to) return bookingView(booking, actor);
        if (!rule.from.includes(booking.status)) reject(409, 'invalid_booking_status', `You cannot ${action} a booking in status ${booking.status}.`);
        if (action === 'pay' && me.verified_at === null) {
          reject(409, 'verification_required', 'Identity verification is required before payment.');
        }
        const at = now();
        if (action === 'deliver') {
          let partner = null;
          if (partnerMemberId !== undefined && partnerMemberId !== null) {
            partner = get("SELECT * FROM members WHERE id = ? AND role = 'partner'", partnerMemberId);
            if (!partner) reject(404, 'member_not_found', 'Partner member not found.');
            if (partner.verified_at === null) reject(409, 'partner_unverified', 'Only a certified partner can share in a delivery.');
          }
          const fee = Math.round(booking.rent_cents * DEMO_TERMS.platformFeeBps / 10_000);
          const due = at + DEMO_TERMS.settlementDelayDays * DAY;
          const record = (kind, memberId, amount) => run('INSERT INTO settlements VALUES (?, ?, ?, ?, ?, ?, ?)', randomUUID(), id, kind, memberId, amount, due, at);
          record('platform_fee', null, fee);
          record('host_payout', booking.host_id, booking.rent_cents - fee);
          // The partner share is carved out of the platform fee, so the renter and host amounts do not change.
          if (partner) record('partner_share', partner.id, Math.round(booking.rent_cents * DEMO_TERMS.partnerShareBps / 10_000));
          run('UPDATE bookings SET partner_id = ? WHERE id = ?', partner?.id ?? null, id);
        }
        run(`UPDATE bookings SET status = ?, ${rule.column} = ? WHERE id = ?`, rule.to, at, id);
        audit(actor.id, actor.org, `booking.${rule.to}`, id, at);
        return bookingView(findBooking(actor, id), actor);
      });
    },
    createReview(actor, bookingId, { rating, comment = '' }) {
      const author = requireMember(actor, ['host', 'renter']);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof comment !== 'string' || comment.length > 500 || /[\x00-\x08\x0b-\x1f\x7f]/.test(comment)) {
        reject(400, 'invalid_review', 'Send an integer rating from 1 to 5 and an optional comment of up to 500 characters.');
      }
      return transaction(() => {
        const booking = findBooking(actor, bookingId);
        if (![booking.renter_id, booking.host_id].includes(author.id)) forbidden();
        if (booking.status !== 'delivered') reject(409, 'invalid_booking_status', 'Reviews open after delivery.');
        if (get('SELECT id FROM reviews WHERE booking_id = ? AND author_id = ?', bookingId, author.id)) {
          reject(409, 'review_exists', 'You have already reviewed this booking.');
        }
        const at = now();
        const id = randomUUID();
        run('INSERT INTO reviews VALUES (?, ?, ?, ?, ?, ?, ?)', id, bookingId, author.id,
          author.id === booking.renter_id ? booking.host_id : booking.renter_id, rating, comment.trim(), at);
        audit(actor.id, actor.org, 'review.created', id, at);
        return bookingView(findBooking(actor, bookingId), actor);
      });
    },
    settlements(actor) {
      const role = memberRole(actor);
      if (!['staff', 'host', 'partner'].includes(role)) forbidden();
      const rows = role === 'staff' ? all('SELECT * FROM settlements ORDER BY created_at DESC, kind LIMIT 200')
        : all('SELECT * FROM settlements WHERE member_id = ? ORDER BY created_at DESC, kind LIMIT 200', ownMember(actor)?.id ?? '');
      return rows.map(row => ({
        id: row.id, bookingId: row.booking_id, kind: row.kind, memberId: row.member_id, amountCents: row.amount_cents,
        currency: 'USD', dueAt: iso(row.due_at), createdAt: iso(row.created_at), status: 'demo_recorded', demo: true,
      }));
    },
  };

  return {
    ...membership,
    close: () => db.close(),
    authenticate(token) {
      if (typeof token !== 'string' || !/^rm[sk]_demo_[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
      const row = get('SELECT * FROM credentials WHERE hash = ? AND revoked_at IS NULL AND expires_at > ?', hash(token), now());
      return row && { id: row.id, kind: row.kind, role: row.role, org: row.org, scopes: JSON.parse(row.scopes) };
    },
    startSession(role, org) {
      if (!SESSION_ROLES.includes(role)) reject(400, 'invalid_role', `Select one of: ${SESSION_ROLES.join(', ')}.`);
      if (!ORGANIZATIONS.includes(org)) reject(400, 'invalid_organization', 'Unknown demo organization.');
      const { token } = createCredential('session', role, org, role, []);
      return { token, role, organizationId: org };
    },
    catalog() {
      expireLeases();
      return all(`SELECT c.*, COUNT(m.id) AS available FROM catalog c
        LEFT JOIN machines m ON m.sku = c.sku AND m.state = 'available'
        GROUP BY c.sku ORDER BY c.model`).map(row => ({
        sku: row.sku, region: row.region, model: row.model, status: row.status, available: row.available,
        memoryGb: 16, storageGb: 256, monthlyPriceCents: row.monthly_price_cents, currency: 'USD',
      })).sort((a, b) => REGIONS.indexOf(a.region) - REGIONS.indexOf(b.region));
    },
    createQuote(actor, sku, quantity) {
      if (typeof sku !== 'string' || !Number.isInteger(quantity) || quantity < 1 || quantity > 2) {
        reject(400, 'invalid_quote', 'A SKU and an integer quantity from 1 to 2 are required.');
      }
      const item = get('SELECT * FROM catalog WHERE sku = ?', sku);
      if (!item) reject(404, 'sku_not_found', 'SKU not found.');
      if (item.monthly_price_cents === null) {
        reject(409, 'quote_required', 'This region is planned and has no published price. Request a quote from the pilot team.');
      }
      expireLeases();
      const stock = get("SELECT COUNT(*) AS count FROM machines WHERE sku = ? AND state = 'available'", sku);
      if (stock.count < quantity) reject(409, 'out_of_stock', 'This region and model do not have enough stock.');
      const id = randomUUID();
      const at = now();
      run('INSERT INTO quotes VALUES (?, ?, ?, ?, ?, ?)', id, actor.org, sku, quantity, quantity * item.monthly_price_cents, at + 15 * MINUTE);
      audit(actor.id, actor.org, 'quote.created', id, at);
      return quoteView(get('SELECT * FROM quotes WHERE id = ?', id));
    },
    createOrder(actor, quoteId, idemKey) {
      if (typeof quoteId !== 'string' || typeof idemKey !== 'string' || !/^[\w.-]{1,128}$/.test(idemKey)) {
        reject(400, 'invalid_order', 'A quoteId and an Idempotency-Key with 1–128 letters, numbers, dots, underscores, or dashes are required.');
      }
      expireLeases();
      return transaction(() => {
        const existing = get(`${orderSelect} WHERE orders.org = ? AND orders.idem = ?`, actor.org, idemKey);
        if (existing) {
          if (existing.quote_id !== quoteId) reject(409, 'idempotency_conflict', 'This key already belongs to a different request.');
          return { order: orderView(existing, actor), created: false };
        }
        const quote = get('SELECT * FROM quotes WHERE id = ? AND org = ?', quoteId, actor.org);
        if (!quote) reject(404, 'quote_not_found', 'Quote not found.');
        if (get('SELECT id FROM orders WHERE quote_id = ?', quoteId)) reject(409, 'quote_used', 'This quote already has an order.');
        const at = now();
        if (quote.expires_at <= at) reject(409, 'quote_expired', 'Request a fresh quote before ordering.');
        const machines = all("SELECT id FROM machines WHERE sku = ? AND state = 'available' ORDER BY id LIMIT ?", quote.sku, quote.quantity);
        if (machines.length < quote.quantity) reject(409, 'out_of_stock', 'This configuration is no longer available.');
        const id = randomUUID();
        run(`INSERT INTO orders(id, org, quote_id, idem, status, created_at, expires_at)
          VALUES (?, ?, ?, ?, 'pending_payment', ?, ?)`, id, actor.org, quoteId, idemKey, at, at + 30 * MINUTE);
        for (const machine of machines) run("UPDATE machines SET state = 'reserved', order_id = ? WHERE id = ?", id, machine.id);
        audit(actor.id, actor.org, 'order.created', id, at);
        return { order: orderView(findOrder(actor, id), actor), created: true };
      });
    },
    orders(actor) {
      expireLeases();
      const rows = isStaff(actor)
        ? all(`${orderSelect} ORDER BY orders.created_at DESC LIMIT 100`)
        : all(`${orderSelect} WHERE orders.org = ? ORDER BY orders.created_at DESC LIMIT 100`, actor.org);
      return rows.map(row => orderView(row, actor));
    },
    order(actor, id) {
      expireLeases();
      return orderView(findOrder(actor, id), actor);
    },
    changeOrder,
    keys(actor) {
      return all("SELECT * FROM credentials WHERE org = ? AND kind = 'key' ORDER BY created_at DESC", actor.org).map(keyView);
    },
    createKey(actor, name, scopes = SCOPE_SET) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
        reject(400, 'invalid_key_name', 'Provide a name from 1 to 80 characters.');
      }
      if (!Array.isArray(scopes) || !scopes.length || scopes.length > SCOPE_SET.length || !scopes.every(scope => SCOPE_SET.includes(scope))) {
        reject(400, 'invalid_scopes', 'Provide one or more supported procurement scopes.');
      }
      return transaction(() => {
        const active = get("SELECT COUNT(*) AS count FROM credentials WHERE org = ? AND kind = 'key' AND revoked_at IS NULL AND expires_at > ?", actor.org, now());
        if (active.count >= 10) reject(409, 'key_limit', 'Revoke an existing key before creating another.');
        const { token, row } = createCredential('key', 'agent', actor.org, name.trim(), [...new Set(scopes)]);
        audit(actor.id, actor.org, 'key.created', row.id);
        return { key: keyView(row), token };
      });
    },
    revokeKey(actor, id) {
      return transaction(() => {
        const row = get("SELECT * FROM credentials WHERE org = ? AND kind = 'key' AND id = ?", actor.org, id);
        if (!row) reject(404, 'key_not_found', 'Key not found.');
        if (row.revoked_at === null) {
          row.revoked_at = now();
          run('UPDATE credentials SET revoked_at = ? WHERE id = ?', row.revoked_at, id);
          audit(actor.id, actor.org, 'key.revoked', id, row.revoked_at);
        }
        return keyView(row);
      });
    },
    inventory() {
      expireLeases();
      return all('SELECT id, sku, state, order_id AS orderId FROM machines ORDER BY sku, id');
    },
    resetMachine(actor, id) {
      expireLeases();
      return transaction(() => {
        const row = get('SELECT id, sku, state, order_id AS orderId FROM machines WHERE id = ?', id);
        if (!row) reject(404, 'machine_not_found', 'Machine not found.');
        if (row.state !== 'cleaning') reject(409, 'invalid_machine_state', 'Only returned machines awaiting a reset can be re-listed.');
        run("UPDATE machines SET state = 'available' WHERE id = ?", id);
        audit(actor.id, actor.org, 'machine.simulated_reset', id);
        return { ...row, state: 'available' };
      });
    },
    auditEvents() {
      expireLeases();
      return all('SELECT * FROM audit ORDER BY id DESC LIMIT 100').map(row => ({
        at: iso(row.at), organizationId: row.org, actorId: row.actor_id, action: row.action, subjectId: row.subject_id,
      }));
    },
  };
}
