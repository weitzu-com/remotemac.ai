"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { machineStatuses, orderStatuses, regionNames, roleNames, type Copy } from "@/lib/locale";
import { buyingScopes, money, pilotApi, PilotError, storedSession, type DemoAuditEvent, type DemoMachine, type Order, type PilotSession, type PurchasingKey, type Quote, type Role } from "@/lib/pilot";
import { ContentPage, useCatalog } from "./marketing";
import { useCopy, usePilotEnabled } from "./site-shell";

const sessionEvent = "remotemac:session";
const noSubscription = () => () => {};
let session: PilotSession | null | undefined;

function readSession() {
  return session === undefined ? (session = storedSession.read()) : session;
}

function subscribeSession(update: () => void) {
  window.addEventListener(sessionEvent, update);
  return () => window.removeEventListener(sessionEvent, update);
}

function setSession(next: PilotSession | null) {
  session = next;
  storedSession.write(next);
  window.dispatchEvent(new Event(sessionEvent));
}

function useBrowserQuery(key: string) {
  return useSyncExternalStore(noSubscription, () => new URLSearchParams(location.search).get(key) ?? "", () => "");
}

const unavailable: Copy = ["Start the local pilot API to use this console. For production inquiries, contact the pilot team.", "启用本地试点 API 后可使用控制台。正式服务请联系试点团队。", "콘솔을 사용하려면 로컬 파일럿 API를 시작하세요. 실제 서비스는 파일럿 팀에 문의하세요."];
const demoOnly: Copy = ["Local demo. Inventory, payment, and delivery are simulated.", "本地演示。库存、付款与交付均为模拟。", "로컬 데모입니다. 재고, 결제 및 인도는 모의 데이터입니다."];
const refresh: Copy = ["Refresh", "刷新", "새로 고침"];

function useErrorMessage() {
  const { t } = useCopy();
  return (error: unknown) => {
    if (error instanceof PilotError) {
      if (error.status === 401) return t(["Your demo session has expired. Start a new session.", "演示会话已过期。请开始新的会话。", "데모 세션이 만료되었습니다. 새 세션을 시작하세요."]);
      if (error.status === 404) return t(["This record is unavailable in the current organization.", "当前组织无法查看此记录。", "현재 조직에서 이 기록을 볼 수 없습니다."]);
      if (error.status === 0) return t(["Could not reach the local pilot API.", "无法连接本地试点 API。", "로컬 파일럿 API에 연결할 수 없습니다."]);
      return error.message;
    }
    return t(["The request could not be completed.", "请求未能完成。", "요청을 완료할 수 없습니다."]);
  };
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const message = useErrorMessage();
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(message(cause));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error };
}

function DemoGate({ children, checkout = false }: {
  children: (session: PilotSession) => ReactNode;
  checkout?: boolean;
}) {
  const current = useSyncExternalStore(subscribeSession, readSession, () => null);
  const enabled = usePilotEnabled();
  const { run, busy, error } = useAction();
  const { t } = useCopy();
  async function startSession(role: Role) {
    await run(async () => {
      const next = await pilotApi<PilotSession>("/api/pilot/session", { method: "POST", body: { role } });
      setSession(next);
    });
  }
  if (!enabled) return <><p className="rm-note">{t(unavailable)}</p><Link href="/enterprise" className="rm-button">{t(["Contact the pilot team", "联系试点团队", "파일럿 팀에 문의"])}</Link></>;
  return <>
    <p className="rm-note">{t(demoOnly)}</p>
    {error && <p role="alert" className="rm-error">{error}</p>}
    {current ? <div className="rm-session">
      <span><code>{current.organizationId}</code> · {t(roleNames[current.role])}</span>
      <button className="rm-button rm-secondary rm-small" onClick={() => setSession(null)}>{t(["End demo session", "结束演示会话", "데모 세션 종료"])}</button>
    </div> : <section className="rm-panel rm-signin">
      <h2>{t(["Start a demo session", "开始演示会话", "데모 세션 시작"])}</h2>
      <p>{t(["Choose a role in the sample organization.", "在示例组织中选择角色。", "샘플 조직에서 역할을 선택하세요."])}</p>
      <div className="rm-actions">
        {(checkout ? ["buyer"] as const : ["buyer", "viewer", "operator"] as const).map(role =>
          <button key={role} className="rm-button" disabled={busy} onClick={() => void startSession(role)}>{t(roleNames[role])}</button>
        )}
      </div>
    </section>}
    {current && <div key={current.token}>{children(current)}</div>}
  </>;
}

function QuoteForm({ token, onOrderCreated }: { token: string; onOrderCreated: () => void }) {
  const catalog = useCatalog(true);
  const initialSku = useBrowserQuery("sku");
  const [requestedSku, setRequestedSku] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const retryKey = useRef("");
  const { t, locale } = useCopy();
  const { run, busy, error } = useAction();
  const items = catalog.items ?? [];
  const sku = [requestedSku, initialSku].find(candidate => items.some(item => item.sku === candidate)) ?? items[0]?.sku ?? "";
  function updateQuote(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const result = await pilotApi<{ quote: Quote }>("/api/v1/quotes", { token, method: "POST", body: { sku, quantity } });
      setQuote(result.quote);
      retryKey.current = crypto.randomUUID();
    });
  }
  function createOrder() {
    if (!quote) return;
    void run(async () => {
      const result = await pilotApi<{ order: Order }>("/api/v1/orders", {
        token, method: "POST", body: { quoteId: quote.id }, idempotencyKey: retryKey.current,
      });
      setOrder(result.order);
      onOrderCreated();
    });
  }
  return <section className="rm-panel">
    <h2>{t(["New quote", "新建报价", "새 견적"])}</h2>
    <form className="rm-form" onSubmit={updateQuote}>
      <label>{t(["Machine", "机型", "Mac 구성"])}<select value={sku} onChange={event => { setRequestedSku(event.target.value); setQuote(null); setOrder(null); }} disabled={busy}>
        {items.length === 0 && <option value="">{catalog.error ? t(["Catalog unavailable", "无法读取目录", "카탈로그 사용 불가"]) : t(["Loading machines…", "加载机型…", "Mac 구성 불러오는 중…"])}</option>}
        {items.map(item => <option key={item.sku} value={item.sku}>
          {t(regionNames[item.region])} · {item.model} · {money(item.monthlyPriceCents, locale)} · {item.available} {t(["available", "台可用", "대 가능"])}
        </option>)}
      </select></label>
      <label>{t(["Quantity", "数量", "수량"])}<select value={quantity} onChange={event => { setQuantity(Number(event.target.value)); setQuote(null); setOrder(null); }} disabled={busy}>
        <option value="1">1</option><option value="2">2</option>
      </select></label>
      <button className="rm-button" disabled={busy || !sku || Boolean(quote)}>{busy && !quote ? t(["Loading…", "加载中…", "불러오는 중…"]) : t(["Get quote", "获取报价", "견적 받기"])}</button>
    </form>
    {quote && <div className="rm-review">
      <p><strong>{money(quote.totalCents, locale)}</strong> · {quote.quantity} × <code>{quote.sku}</code></p>
      <p>{t(["Quote expires", "报价过期时间", "견적 만료"])} {new Date(quote.expiresAt).toLocaleString(locale)}</p>
      <p>{t(["An order holds available inventory until checkout expires.", "下单后，库存将保留至付款链接过期。", "주문은 결제 링크가 만료될 때까지 재고를 보류합니다."])}</p>
      <div className="rm-actions">
        {order ? <Link className="rm-button" href={checkoutUrl(order.id)}>{t(["Review checkout", "审阅付款", "결제 검토"])}</Link> :
          <button className="rm-button" type="button" onClick={createOrder} disabled={busy}>{t(["Create pending order", "生成待付款订单", "결제 대기 주문 생성"])}</button>}
        <button className="rm-button rm-secondary" type="button" disabled={busy} onClick={() => { setQuote(null); setOrder(null); }}>{t(["Start a new quote", "开始新报价", "새 견적 시작"])}</button>
      </div>
    </div>}
    {error && <p className="rm-error" role="alert">{error}</p>}
  </section>;
}

function checkoutUrl(id: string) {
  return { pathname: "/checkout", query: { order: id } };
}

function OrderSummary({ order }: { order: Order }) {
  const { locale, t } = useCopy();
  return <dl className="rm-order-summary">
    <div><dt>{t(["Order", "订单", "주문"])}</dt><dd><code>{order.id}</code></dd></div>
    <div><dt>{t(["Configuration", "配置", "구성"])}</dt><dd>{order.quantity} × <code>{order.sku}</code></dd></div>
    <div><dt>{t(["Total", "合计", "합계"])}</dt><dd>{money(order.totalCents, locale)}</dd></div>
    <div><dt>{t(["Status", "状态", "상태"])}</dt><dd className="rm-order-status">{t(orderStatuses[order.status])}</dd></div>
    {order.status === "pending_payment" && <div><dt>{t(["Checkout expires", "付款链接过期", "결제 링크 만료"])}</dt><dd>{new Date(order.expiresAt).toLocaleString(locale)}</dd></div>}
  </dl>;
}

function Connection({ order }: { order: Order }) {
  const { t } = useCopy();
  return order.connection ? <p className="rm-note"><strong>{t(["Connection guide", "连接指引", "접속 가이드"])} · {order.connection.method.toUpperCase()}</strong><br />{order.connection.instructions}</p> : null;
}

function OrderList({ auth, onOperation }: { auth: PilotSession; onOperation: () => void }) {
  const { t } = useCopy();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [reload, setReload] = useState(0);
  const [readError, setReadError] = useState("");
  const { run, busy, error } = useAction();
  const formatError = useRef(useErrorMessage());
  useEffect(() => {
    const controller = new AbortController();
    pilotApi<{ orders: Order[] }>("/api/v1/orders", { token: auth.token, signal: controller.signal })
      .then(result => { setOrders(result.orders); setReadError(""); })
      .catch(cause => { if (!controller.signal.aborted) setReadError(formatError.current(cause)); });
    return () => controller.abort();
  }, [auth.token, reload]);

  function operate(order: Order, action: "deliver" | "refund") {
    void run(async () => {
      const { order: updated } = await pilotApi<{ order: Order }>(`/api/pilot/orders/${encodeURIComponent(order.id)}/${action}`, { token: auth.token, method: "POST" });
      setOrders(previous => previous?.map(item => item.id === updated.id ? updated : item) ?? [updated]);
      onOperation();
    });
  }

  return <section className="rm-panel">
    <div className="rm-panel-heading">
      <h2>{t(["Orders and billing", "订单与账单", "주문 및 청구"])}</h2>
      <button className="rm-button rm-secondary rm-small" onClick={() => setReload(value => value + 1)} disabled={busy}>{t(refresh)}</button>
    </div>
    {(error || readError) && <p className="rm-error" role="alert">{error || readError}</p>}
    {!orders && !readError && <p role="status">{t(["Loading orders…", "加载订单…", "주문 불러오는 중…"])}</p>}
    {orders?.length === 0 && <p>{t(["No orders yet.", "暂时没有订单。", "주문이 없습니다."])}</p>}
    <ul className="rm-records">
      {orders?.map(order => <li key={order.id}>
        <OrderSummary order={order} />
        <Connection order={order} />
        {auth.role === "buyer" && order.status === "pending_payment" && <Link className="rm-button rm-small" href={checkoutUrl(order.id)}>{t(["Review checkout", "审阅付款", "결제 검토"])}</Link>}
        {auth.role === "operator" && (order.status === "paid" || order.status === "delivered") && <div className="rm-actions">
          {order.status === "paid" && <button className="rm-button rm-small" onClick={() => operate(order, "deliver")} disabled={busy}>{t(["Simulate delivery", "模拟交付", "인도 시뮬레이션"])}</button>}
          <button className="rm-button rm-secondary rm-small" onClick={() => operate(order, "refund")} disabled={busy}>{t(["Simulate refund", "模拟退款", "환불 시뮬레이션"])}</button>
        </div>}
      </li>)}
    </ul>
  </section>;
}

function KeyManager({ token }: { token: string }) {
  const { t, locale } = useCopy();
  const { run, busy, error } = useAction();
  const [keys, setKeys] = useState<PurchasingKey[] | null>(null);
  const [readError, setReadError] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([...buyingScopes]);
  const [newToken, setNewToken] = useState("");
  const [reload, setReload] = useState(0);
  const formatError = useRef(useErrorMessage());
  useEffect(() => {
    const controller = new AbortController();
    pilotApi<{ keys: PurchasingKey[] }>("/api/v1/keys", { token, signal: controller.signal })
      .then(result => { setKeys(result.keys); setReadError(""); })
      .catch(cause => { if (!controller.signal.aborted) setReadError(formatError.current(cause)); });
    return () => controller.abort();
  }, [token, reload]);

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    void run(async () => {
      const result = await pilotApi<{ token: string; key: PurchasingKey }>("/api/v1/keys", { token, method: "POST", body: { name: name.trim(), scopes } });
      setKeys(previous => [result.key, ...(previous ?? [])]);
      setNewToken(result.token);
      setName("");
    });
  }
  function revoke(id: string) {
    void run(async () => {
      const { key } = await pilotApi<{ key: PurchasingKey }>(`/api/v1/keys/${encodeURIComponent(id)}`, { token, method: "DELETE" });
      setKeys(previous => previous?.map(item => id === item.id ? key : item) ?? [key]);
      setNewToken("");
    });
  }
  return <section className="rm-panel">
    <div className="rm-panel-heading">
      <h2>{t(["Purchasing API keys", "采购 API 密钥", "구매 API 키"])}</h2>
      <button className="rm-button rm-secondary rm-small" onClick={() => setReload(value => value + 1)} disabled={busy}>{t(refresh)}</button>
    </div>
    <form className="rm-form" onSubmit={create}>
      <label>{t(["Key name", "密钥名称", "키 이름"])}<input type="text" required value={name} onChange={event => setName(event.target.value)} maxLength={60} autoComplete="off" /></label>
      <fieldset className="rm-scope-picker"><legend>{t(["Allow these actions", "允许的操作", "허용할 작업"])}</legend>
        {buyingScopes.map(scope => <label key={scope}><input type="checkbox" value={scope} checked={scopes.includes(scope)}
          onChange={event => setScopes(values => event.target.checked ? [...values, scope] : values.filter(value => value !== scope))} /><code>{scope}</code></label>)}
      </fieldset>
      <button className="rm-button" disabled={busy || !name.trim() || !scopes.length}>{t(["Create demo key", "创建演示密钥", "데모 키 만들기"])}</button>
    </form>
    {newToken && <div className="rm-note" aria-live="polite">
      <p>{t(["Copy this key to your agent’s secret store now. This is its only display.", "请立即复制到 Agent 的密钥库。此密钥仅显示一次。", "지금 에이전트의 비밀 저장소에 복사하세요. 이 화면에 한 번만 표시됩니다."])}</p>
      <code className="rm-token">{newToken}</code>
      <button className="rm-button rm-secondary rm-small" onClick={() => setNewToken("")}>{t(["Hide key", "隐藏密钥", "키 숨기기"])}</button>
    </div>}
    {(error || readError) && <p className="rm-error" role="alert">{error || readError}</p>}
    {keys?.length === 0 && <p>{t(["No keys yet.", "暂时没有密钥。", "키가 없습니다."])}</p>}
    <ul className="rm-records rm-keys">{keys?.map(key => <li key={key.id}>
      <div><strong>{key.name}</strong><p><code>{key.scopes.join(", ")}</code></p>
        <p>{key.revokedAt ? t(["Revoked", "已撤销", "폐기됨"]) : t(["Expires", "过期时间", "만료"])} {new Date(key.revokedAt || key.expiresAt).toLocaleString(locale)}</p>
      </div>
      {!key.revokedAt && <button className="rm-button rm-secondary rm-small" onClick={() => revoke(key.id)} disabled={busy}>{t(["Revoke", "撤销", "폐기"])}</button>}
    </li>)}</ul>
  </section>;
}

function Operations({ token, ordersRevision }: { token: string; ordersRevision: number }) {
  const { locale, t } = useCopy();
  const [data, setData] = useState<{ machines: DemoMachine[]; events: DemoAuditEvent[] } | null>(null);
  const [readError, setReadError] = useState("");
  const [reload, setReload] = useState(0);
  const { run, busy, error } = useAction();
  const formatError = useRef(useErrorMessage());
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      pilotApi<{ machines: DemoMachine[] }>("/api/pilot/inventory", { token, signal: controller.signal }),
      pilotApi<{ events: DemoAuditEvent[] }>("/api/pilot/audit", { token, signal: controller.signal }),
    ]).then(([inventory, audit]) => {
      setData({ machines: inventory.machines, events: audit.events });
      setReadError("");
    }).catch(cause => { if (!controller.signal.aborted) setReadError(formatError.current(cause)); });
    return () => controller.abort();
  }, [token, reload, ordersRevision]);

  function reset(machine: DemoMachine) {
    void run(async () => {
      await pilotApi(`/api/pilot/machines/${encodeURIComponent(machine.id)}/reset`, { token, method: "POST" });
      setReload(value => value + 1);
    });
  }

  return <>
    <section className="rm-panel">
      <div className="rm-panel-heading">
        <h2>{t(["Machine inventory", "机器库存", "Mac 재고"])}</h2>
        <button className="rm-button rm-secondary rm-small" onClick={() => setReload(value => value + 1)} disabled={busy}>{t(refresh)}</button>
      </div>
      {(readError || error) && <p className="rm-error" role="alert">{readError || error}</p>}
      {!data && !readError && <p role="status">{t(["Loading inventory…", "加载库存…", "재고 불러오는 중…"])}</p>}
      <ul className="rm-records rm-keys">{data?.machines.map(machine => <li key={machine.id}>
        <div><strong><code>{machine.id}</code></strong><p>{machine.sku} · {t(machineStatuses[machine.state])}</p></div>
        {machine.state === "cleaning" && <button className="rm-button rm-secondary rm-small" onClick={() => reset(machine)} disabled={busy}>{t(["Simulate reset", "模拟重置", "초기화 시뮬레이션"])}</button>}
      </li>)}</ul>
    </section>
    <section className="rm-panel">
      <h2>{t(["Recent audit events", "近期审计事件", "최근 감사 이벤트"])}</h2>
      {data?.events.length === 0 && <p>{t(["No events yet.", "暂时没有事件。", "이벤트가 없습니다."])}</p>}
      <ul className="rm-records rm-keys">{data?.events.map((event, index) => <li key={event.at + event.subjectId + index}>
        <div><strong><code>{event.action}</code></strong><p><code>{event.organizationId} · {event.subjectId}</code></p></div>
        <time dateTime={event.at}>{new Date(event.at).toLocaleString(locale)}</time>
      </li>)}</ul>
    </section>
  </>;
}

function Workspace({ auth }: { auth: PilotSession }) {
  const [ordersRevision, setOrdersRevision] = useState(0);
  const [operationsRevision, setOperationsRevision] = useState(0);
  return <div className="rm-stack">
    {auth.role === "buyer" && <QuoteForm token={auth.token} onOrderCreated={() => setOrdersRevision(value => value + 1)} />}
    <OrderList auth={auth} key={ordersRevision} onOperation={() => setOperationsRevision(value => value + 1)} />
    {auth.role === "operator" && <Operations token={auth.token} ordersRevision={operationsRevision} />}
    {auth.role === "buyer" && <KeyManager token={auth.token} />}
  </div>;
}

export function Console() {
  return <ContentPage title={["Pilot console", "试点控制台", "파일럿 콘솔"]}>
    <DemoGate>{auth => <Workspace auth={auth} />}</DemoGate>
  </ContentPage>;
}

function CheckoutOrder({ auth, id }: { auth: PilotSession; id: string }) {
  const { run, busy, error } = useAction();
  const { t } = useCopy();
  const [order, setOrder] = useState<Order | null>(null);
  const [readError, setReadError] = useState("");
  const [approved, setApproved] = useState(false);
  const [reload, setReload] = useState(0);
  const formatError = useRef(useErrorMessage());
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    pilotApi<{ order: Order }>(`/api/v1/orders/${encodeURIComponent(id)}`, { token: auth.token, signal: controller.signal })
      .then(result => { setOrder(result.order); setReadError(""); })
      .catch(cause => { if (!controller.signal.aborted) setReadError(formatError.current(cause)); });
    return () => controller.abort();
  }, [id, auth.token, reload]);
  function pay() {
    void run(async () => {
      const result = await pilotApi<{ order: Order }>(`/api/pilot/orders/${encodeURIComponent(id)}/pay`, { token: auth.token, method: "POST" });
      setOrder(result.order);
      setApproved(false);
    });
  }
  return <section className="rm-panel">
    {id && <div className="rm-panel-heading"><h2>{t(["Order summary", "订单摘要", "주문 요약"])}</h2>
      <button className="rm-button rm-secondary rm-small" onClick={() => setReload(value => value + 1)} disabled={busy}>{t(refresh)}</button>
    </div>}
    {!id && <p>{t(["Open the checkout link from your order.", "请通过订单中的付款链接打开此页。", "주문의 결제 링크를 이용하세요."])}</p>}
    {id && !order && !readError && <p role="status">{t(["Loading order…", "加载订单…", "주문 불러오는 중…"])}</p>}
    {(error || readError) && <p className="rm-error" role="alert">{error || readError}</p>}
    {order && <>
      <OrderSummary order={order} />
      <Connection order={order} />
      {order.status === "pending_payment" && (auth.role === "buyer" ? <div className="rm-review">
        <label className="rm-check"><input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} />{t(["I confirm the configuration and amount for this simulated payment.", "我已确认本次模拟付款的配置与金额。", "모의 결제의 구성과 금액을 확인했습니다."])}</label>
        <button type="button" className="rm-button" onClick={pay} disabled={!approved || busy}>{t(["Confirm simulated payment", "确认模拟付款", "모의 결제 확인"])}</button>
      </div> : <p>{t(["Sign in as a buyer to approve payment.", "请以采购人身份确认付款。", "결제를 승인하려면 구매 담당자 역할로 시작하세요."])}</p>)}
    </>}
    <Link className="rm-back" href="/console">← {t(["Pilot console", "试点控制台", "파일럿 콘솔"])}</Link>
  </section>;
}

export function Checkout() {
  const id = useBrowserQuery("order");
  return <ContentPage title={["Review and pay", "审阅并付款", "검토 및 결제"]}>
    <DemoGate checkout>{auth => <CheckoutOrder auth={auth} id={id} />}</DemoGate>
  </ContentPage>;
}
