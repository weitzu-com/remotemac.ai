export const sessionRoles = ["buyer", "viewer", "operator", "host", "renter", "staff", "partner"] as const;
export type Role = (typeof sessionRoles)[number];
export type MemberRole = "host" | "renter" | "staff" | "partner";
export const regions = ["us", "kr", "my", "sg", "vn", "ae"] as const;
export type Region = (typeof regions)[number];
// Site acceptance is recorded for no region yet. These four also have no published price or demo stock.
export const plannedRegions: readonly Region[] = ["my", "sg", "vn", "ae"];
export type Locale = "en" | "zh-CN" | "ko";

export interface PilotSession {
  token: string;
  role: Role;
  organizationId: string;
}

export interface MachineSku {
  sku: string;
  region: Region;
  model: "M4" | "M6";
  memoryGb: number;
  storageGb: number;
  status: "pilot" | "planned";
  available: number;
  /** Null while the region is planned: the price is quoted on request. */
  monthlyPriceCents: number | null;
  currency: "USD";
}

export interface Member {
  id: string;
  organizationId: string;
  role: MemberRole;
  displayName: string;
  tier: string;
  verified: boolean;
  rating: { count: number; average: number | null };
}

export interface Listing {
  id: string;
  hostMemberId: string;
  hostName: string;
  hostTier: string;
  region: Region;
  model: "M4" | "M6";
  quantity: number;
  availableQuantity: number;
  monthlyPriceCents: number | null;
  status: "pending_review" | "approved" | "rejected";
}

export interface Booking {
  id: string;
  listingId: string;
  region: Region;
  model: "M4" | "M6";
  renterMemberId: string;
  hostMemberId: string;
  partnerMemberId: string | null;
  months: number;
  rentCents: number;
  depositCents: number;
  depositStatus: "not_held" | "held" | "released";
  status: "requested" | "accepted" | "paid" | "delivered" | "cancelled";
  reviews: { authorMemberId: string; subjectMemberId: string; rating: number; comment: string }[];
}

export interface Settlement {
  id: string;
  bookingId: string;
  kind: "platform_fee" | "host_payout" | "partner_share";
  memberId: string | null;
  amountCents: number;
  dueAt: string;
}

export interface Quote {
  id: string;
  sku: string;
  quantity: number;
  totalCents: number;
  currency: "USD";
  expiresAt: string;
}

export interface Order {
  id: string;
  sku: string;
  quantity: number;
  totalCents: number;
  currency: "USD";
  status: "pending_payment" | "paid" | "delivered" | "refunded" | "expired" | "returned";
  expiresAt: string;
  checkoutPath: string | null;
  connection?: { method: string; instructions: string };
}

export interface DemoMachine {
  id: string;
  sku: string;
  state: "available" | "reserved" | "in_use" | "cleaning";
  orderId: string | null;
}

export interface DemoAuditEvent {
  at: string;
  organizationId: string;
  actorId: string;
  action: string;
  subjectId: string;
}

const locales: Locale[] = ["en", "zh-CN", "ko"];
export const requestQuote = ["Request quote", "询价", "견적 문의"] as const;

export const buyingScopes = ["catalog:read", "quotes:write", "orders:write", "orders:read"] as const;

export interface PurchasingKey {
  id: string;
  name: string;
  scopes: string[];
  createdAt: string;
  expiresAt: string;
  revokedAt?: string | null;
}

const configuredOrigin = process.env.NEXT_PUBLIC_PILOT_API_ORIGIN?.trim();

export const pilotOrigin = (() => {
  if (!configuredOrigin) return null;
  try {
    const url = new URL(configuredOrigin);
    return url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.port && url.href === url.origin + "/"
      ? url.origin
      : null;
  } catch {
    return null;
  }
})();

export function pilotEnabled() {
  return Boolean(
    pilotOrigin &&
    (typeof window === "undefined" ||
      ["localhost", "127.0.0.1"].includes(window.location.hostname))
  );
}

export function money(cents: number | null | undefined, locale: Locale) {
  // A missing price means "quote on request", never a zero or NaN amount.
  if (typeof cents !== "number" || !Number.isFinite(cents)) return requestQuote[locales.indexOf(locale)] ?? requestQuote[0];
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
  }).format(cents / 100);
}

export class PilotError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function pilotApi<T>(
  path: string,
  options: {
    token?: string;
    method?: "GET" | "POST" | "DELETE";
    body?: object;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  if (!pilotOrigin || !pilotEnabled()) throw new Error("The local pilot API is disabled.");
  let response: Response;
  try {
    response = await fetch(pilotOrigin + path, {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(options.body && { "Content-Type": "application/json" }),
        ...(options.token && { Authorization: "Bearer " + options.token }),
        ...(options.idempotencyKey && { "Idempotency-Key": options.idempotencyKey }),
      },
      ...(options.body && { body: JSON.stringify(options.body) }),
      cache: "no-store",
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw new PilotError(0, "offline", "The local pilot service could not be reached.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new PilotError(response.status, data?.error?.code ?? "request_failed",
      data?.error?.message ?? "The pilot service could not complete this request.");
  }
  return data as T;
}

export const storedSession = {
  read(): PilotSession | null {
    try {
      const raw = sessionStorage.getItem("remotemac.demo.session");
      if (!raw) return null;
      const value = JSON.parse(raw) as PilotSession;
      return (sessionRoles as readonly string[]).includes(value.role) && typeof value.token === "string"
        && typeof value.organizationId === "string" ? value : null;
    } catch {
      return null;
    }
  },
  write(value: PilotSession | null) {
    try {
      if (value) sessionStorage.setItem("remotemac.demo.session", JSON.stringify(value));
      else sessionStorage.removeItem("remotemac.demo.session");
    } catch {
      // The interactive demo still works in the current page when storage is unavailable.
    }
  },
};
