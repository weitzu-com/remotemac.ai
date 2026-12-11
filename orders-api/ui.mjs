const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>Procurement Console · remotemac.ai</title>
  <link rel="stylesheet" href="/ui.css">
  <script type="module" src="/ui.js"></script>
</head>
<body>
  <a href="#main" class="skip" id="skip">Skip to content</a>
  <header class="header"><div class="wrap bar">
    <a class="brand" href="https://www.remotemac.ai/"><span aria-hidden="true" class="mark"></span>remotemac.ai</a>
    <nav class="nav" aria-label="Procurement">
      <a href="/console" id="console-link">Console</a>
      <label class="sr-only" for="language" id="language-label">Language</label>
      <select id="language">
        <option value="en">EN</option>
        <option value="zh-CN">中文</option>
        <option value="ko">한국어</option>
      </select>
    </nav>
  </div></header>
  <main id="main" class="wrap main">
    <p id="area" class="overline">Enterprise procurement</p>
    <h1 id="page-title">Procurement console</h1>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="content"></div>
    <noscript>Enable JavaScript to review orders and manage your company’s Macs.</noscript>
  </main>
  <footer class="wrap footer"><a href="https://www.remotemac.ai/">remotemac.ai</a><a href="mailto:hello@remotemac.ai">hello@remotemac.ai</a></footer>
</body></html>`;

const css = `
:root {
  color-scheme: light;
  --background: #f7f8f7;
  --surface: #fff;
  --foreground: #191c1b;
  --muted: #525b56;
  --line: #d2dbd5;
  --accent: #1b624a;
  --wash: #ebf2ed;
  font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", sans-serif;
  color: var(--foreground);
  background: var(--background);
}
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; }
h1, h2, h3, form, p, dl, dd, ul { margin: 0; }
button, select, input { color: inherit; font: inherit; }
button:not(:disabled), select:not(:disabled) { cursor: pointer; }
a { color: var(--accent); text-underline-offset: .17em; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.sr-only, .skip:not(:focus) { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; white-space: nowrap; }
.skip:focus { position: fixed; top: 8px; left: 8px; padding: 7px 14px; background: white; z-index: 5; }
.wrap { width: min(100% - 44px, 1150px); margin-inline: auto; }
.header { border-bottom: 1px solid var(--line); }
.bar, .nav, .brand, .row, .actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.bar { min-height: 68px; justify-content: space-between; padding: 8px 0; }
.nav { gap: 18px; }
.nav a { color: var(--foreground); }
.brand { gap: 8px; font-size: 1.12rem; font-weight: 700; letter-spacing: -.045em; color: var(--foreground); text-decoration: none; }
.mark { width: 22px; height: 17px; position: relative; border: 1.4px solid; border-radius: 4px; box-shadow: inset 0 -3px #dce4df; }
.mark::after, .overline::before { content: ""; width: 6px; height: 6px; display: inline-block; background: var(--accent); border-radius: 50%; }
.mark::after { width: 4px; height: 4px; position: absolute; right: 3px; bottom: 2px; }
.overline { display: flex; align-items: center; gap: 8px; color: var(--accent); font: 600 .76rem/1.6 ui-monospace, monospace; }
.main { padding-block: clamp(32px, 6vw, 68px) 58px; min-height: 70vh; }
h1 { margin: 8px 0 22px; font-size: clamp(2.25rem, 6vw, 4rem); font-weight: 580; letter-spacing: -.048em; line-height: 1.09; }
h2 { font-size: clamp(1.35rem, 3vw, 1.8rem); font-weight: 620; letter-spacing: -.035em; line-height: 1.22; }
h3 { font-size: 1rem; }
code, time { font-family: ui-monospace, Consolas, monospace; font-size: .86em; overflow-wrap: anywhere; }
.notice, .error, .success { border: 1px solid var(--line); padding: 11px 13px; margin: 12px 0; background: var(--wash); color: #264334; overflow-wrap: anywhere; }
.error { color: #79231e; background: #fff0ef; border-color: #e0b7b3; }
.success { color: var(--accent); }
.stack { display: grid; gap: 16px; }
.panel { border: 1px solid var(--line); padding: clamp(15px, 3vw, 29px); min-width: 0; background: var(--surface); }
.panel > p, .muted { color: var(--muted); }
.panel > p + p, .panel h2 + p { margin-top: 9px; }
.content-center { max-width: 800px; }
.session { display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 13px; }
.row { justify-content: space-between; margin-bottom: 11px; }
.actions { margin-top: 14px; }
.button { display: inline-flex; min-height: 44px; justify-content: center; align-items: center; padding: 9px 15px; width: fit-content; text-align: center; text-decoration: none; border: 1px solid var(--foreground); border-radius: 6px; background: var(--foreground); color: white; font-weight: 650; font-size: .88rem; }
.button:not(:disabled):hover { background: #343a36; }
.button.secondary { background: transparent; border-color: #afbcb4; color: var(--foreground); }
.button.secondary:not(:disabled):hover { background: var(--wash); }
.button.small { min-height: 37px; padding: 7px 11px; }
.button:disabled { opacity: .55; }
input:not([type=checkbox]), select { border: 1px solid #a8b7ae; border-radius: 5px; padding: 8px; min-height: 44px; width: auto; max-width: 100%; background: white; }
.nav select { min-height: 36px; font-size: .79rem; }
.form { display: flex; gap: 9px 12px; flex-wrap: wrap; align-items: flex-end; margin-top: 16px; }
.form label { display: grid; gap: 4px; font-size: .9rem; min-width: 0; max-width: 100%; }
.form label.wide { flex: 1 1 290px; }
.form label input:not([type=checkbox]) { width: 100%; }
.form label input[type=checkbox] { min-width: 16px; min-height: 16px; accent-color: var(--accent); }
.check { display: flex; align-items: center; gap: 8px; }
.check input { width: 18px; height: 18px; accent-color: var(--accent); }
.form fieldset { margin: 0; border: 0; padding: 0; min-width: 0; }
.form fieldset legend { margin-bottom: 4px; font-size: .9rem; }
.form fieldset > div { display: flex; gap: 4px 8px; flex-wrap: wrap; }
.form fieldset label { color: var(--muted); }
.review { background: var(--background); border: 1px solid var(--line); padding: 12px 14px; margin-top: 14px; }
.summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr)); gap: 12px 16px; margin: 8px 0; }
.summary dt { color: var(--muted); font-size: .86rem; }
.summary dd { font-weight: 620; overflow-wrap: anywhere; }
.summary .state { color: var(--accent); }
.records { list-style: none; padding: 0; }
.records > li { border-top: 1px solid var(--line); padding: 13px 0; overflow-wrap: anywhere; }
.records > li:last-child { padding-bottom: 0; }
.records > li .row { margin: 0; }
.token { display: block; user-select: all; margin: 7px 0; overflow-wrap: anywhere; }
.footer { border-top: 1px solid var(--line); display: flex; gap: 12px 20px; flex-wrap: wrap; justify-content: space-between; padding: 16px 0 28px; font-size: .88rem; }
@media (max-width: 580px) { .wrap { width: calc(100% - 28px); } .nav { gap: 8px; } .summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

export function renderUi(request) {
  const path = new URL(request.url).pathname;
  const isPage = ["/console", "/console/", "/checkout", "/checkout/"].includes(path);
  const isScript = path === "/ui.js";
  const isStyle = path === "/ui.css";
  if (!isPage && !isScript && !isStyle) return null;
  const headers = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": csp,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const contentType = isPage ? "text/html" : isScript ? "text/javascript" : "text/css";
  const body = isPage ? page : isScript ? script : css;
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { ...headers, "Content-Type": contentType + "; charset=utf-8" },
  });
}

// Keep browser code as standalone source so Worker bundling cannot inject references to its own scope.
const script = String.raw`(() => {
  const locales = ["en", "zh-CN", "ko"];
  const scopes = ["catalog:read", "quotes:write", "orders:write", "orders:read"];
  const params = new URLSearchParams(location.search);
  const checkout = location.pathname.replace(/\/$/, "") === "/checkout";
  const orderId = params.get("order") ?? "";
  const validOrderId = /^[A-Za-z0-9_-]{1,80}$/.test(orderId);
  const roleNames = {
    buyer: ["Buyer", "采购人", "구매 담당자"],
    viewer: ["Viewer", "只读成员", "조회 담당자"],
    operator: ["Operator", "运营人员", "운영 담당자"],
  };
  const regions = {
    us: ["United States", "美国", "미국"],
    kr: ["South Korea", "韩国", "대한민국"],
    my: ["Malaysia", "马来西亚", "말레이시아"],
    sg: ["Singapore", "新加坡", "싱가포르"],
    vn: ["Vietnam", "越南", "베트남"],
    ae: ["United Arab Emirates", "阿联酋", "아랍에미리트"],
  };
  const states = {
    pending_payment: ["Awaiting payment", "待付款", "결제 대기"],
    payment_review: ["Payment under review", "付款审核中", "결제 검토 중"],
    paid: ["Paid · preparing", "已付款 · 准备中", "결제 완료 · 준비 중"],
    delivered: ["Delivered", "已交付", "인도 완료"],
    expired: ["Expired", "已过期", "만료됨"],
    returned: ["Returned", "已回收", "반납 완료"],
    refunded: ["Refunded", "已退款", "환불 완료"],
  };
  const pageTitle = checkout
    ? ["Review order", "审阅订单", "주문 검토"]
    : ["Procurement console", "采购控制台", "구매 콘솔"];
  const titles = {
    orders: ["Orders", "订单", "주문"],
    catalog: ["Get a quote", "获取报价", "견적 받기"],
    keys: ["Purchasing API keys", "采购 API 密钥", "구매 API 키"],
    refresh: ["Refresh", "刷新", "새로 고침"],
    loading: ["Loading…", "正在加载…", "불러오는 중…"],
  };

  const $ = id => document.getElementById(id);
  const content = $("content");
  const statusArea = $("status");
  let language = "en";
  let identity;
  let mode;
  let orderingEnabled = false;
  let renderRevision = 0;
  let newKey = "";
  let quoteDraft = {};
  try {
    const previous = localStorage.getItem("remotemac.locale");
    if (locales.includes(previous)) language = previous;
  } catch {
    // The language selector still works during this page visit.
  }
  const translate = values => values[locales.indexOf(language)];
  const T = (...values) => translate(values);

  function nameFor(names, code) {
    return Object.hasOwn(names, code) ? translate(names[code]) : String(code ?? "");
  }

  function element(tag, options = {}, children = []) {
    const node = document.createElement(tag);
    if (options.text !== undefined) node.textContent = options.text;
    if (options.className) node.className = options.className;
    for (const [name, value] of Object.entries(options.attrs ?? {})) {
      node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  }

  function button(text, className = "button") {
    return element("button", { text, className, attrs: { type: "button" } });
  }

  function anchor(text, href, className = "") {
    return element("a", { text, className, attrs: { href } });
  }

  function sector(title) {
    return element("section", { className: "panel" }, [element("h2", { text: title })]);
  }

  function message(text, kind = "notice") {
    return element("p", { text, className: kind, attrs: { role: kind === "error" ? "alert" : "status" } });
  }

  function label(text, field, className = "") {
    const node = element("label", { className, text });
    node.append(field);
    return node;
  }

  function formatMoney(cents, currency = "USD") {
    return new Intl.NumberFormat(language, { style: "currency", currency, currencyDisplay: "code" }).format(cents / 100);
  }

  function formatDate(date) {
    const time = new Date(date);
    return Number.isNaN(time.getTime()) ? "" : time.toLocaleString(language);
  }

  function safeHttps(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }

  function detailPath(id) {
    return "/checkout?" + new URLSearchParams({ order: id }).toString();
  }

  async function api(path, { method = "GET", body, key } = {}) {
    let response;
    try {
      response = await fetch("/api/v1" + path, {
        method,
        credentials: "same-origin",
        referrerPolicy: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: {
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new Error(T("Could not reach the order service. Try again.", "无法连接订单服务。请重试。", "주문 서비스에 연결할 수 없습니다. 다시 시도하세요."));
    }
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      const error = new Error(payload?.error?.message || T("The request could not be completed.", "请求未能完成。", "요청을 완료할 수 없습니다."));
      error.status = response.status;
      error.code = payload?.error?.code;
      throw error;
    }
    return payload;
  }

  async function act(control, output, action) {
    if (control.disabled) return;
    control.disabled = true;
    output.replaceChildren();
    try {
      await action();
    } catch (error) {
      if (error.status === 401) signIn();
      else output.replaceChildren(message(error.message, "error"));
    } finally {
      control.disabled = false;
    }
  }

  function setPageLabels() {
    document.documentElement.lang = language;
    document.title = translate(pageTitle) + " · remotemac.ai";
    $("area").textContent = T("Enterprise procurement", "企业采购", "기업 구매");
    $("skip").textContent = T("Skip to content", "跳到内容", "본문 바로 가기");
    $("language-label").textContent = T("Language", "语言", "언어");
    $("console-link").textContent = T("Console", "控制台", "콘솔");
    $("page-title").textContent = translate(pageTitle);
    $("language").value = language;
  }

  function signIn() {
    identity = null;
    mode = null;
    orderingEnabled = false;
    newKey = "";
    quoteDraft = {};
    renderRevision++;
    statusArea.replaceChildren();
    const next = checkout && validOrderId ? detailPath(orderId) : "/console";
    const section = sector(T("Sign in to your organization", "登录你的组织", "조직 계정으로 로그인"));
    section.classList.add("content-center");
    section.append(
      element("p", { text: T("Use your approved company account to view and manage orders.", "请使用获得授权的企业账号查看和管理订单。", "승인된 회사 계정으로 주문을 확인하고 관리하세요.") }),
      element("div", { className: "actions" }, [
        anchor(T("Sign in", "登录", "로그인"), "/auth/login?" + new URLSearchParams({ next }).toString(), "button"),
      ]),
    );
    content.replaceChildren(section);
  }

  function sessionView() {
    const organization = element("code", { text: identity.organizationId });
    const line = element("span", {}, [organization, " · ", nameFor(roleNames, identity.role), " · ", identity.email ?? ""]);
    const signOut = button(T("Sign out", "退出登录", "로그아웃"), "button secondary small");
    const feedback = element("div");
    signOut.addEventListener("click", () => void act(signOut, feedback, async () => {
      const response = await fetch("/auth/logout", {
        method: "POST",
        redirect: "manual",
        credentials: "same-origin",
        referrerPolicy: "same-origin",
      });
      if (response.type !== "opaqueredirect" && !response.ok) {
        throw new Error(T("Could not sign out. Try again.", "退出登录失败。请重试。", "로그아웃하지 못했습니다. 다시 시도하세요."));
      }
      newKey = "";
      location.assign("/cdn-cgi/access/logout");
    }));
    return element("div", {}, [element("div", { className: "session" }, [line, signOut]), feedback]);
  }

  function testModeNotice() {
    return message(
      T("Stripe test mode is active. Use test payment details for checkout.", "当前为 Stripe 测试模式。结账请使用测试付款信息。", "Stripe 테스트 모드입니다. 결제 시 테스트 결제 정보를 사용하세요."),
    );
  }

  function orderSummary(order) {
    const entries = [
      [T("Order", "订单", "주문"), element("code", { text: order.id })],
      [T("Configuration", "配置", "구성"), element("code", { text: order.quantity + " × " + order.sku })],
      [T("Total", "合计", "합계"), formatMoney(order.totalCents, order.currency)],
      [T("Status", "状态", "상태"), element("span", { className: "state", text: nameFor(states, order.status) })],
    ];
    if (order.status === "pending_payment" && order.expiresAt) {
      entries.push([T("Reservation expires", "保留到期时间", "예약 만료"), formatDate(order.expiresAt)]);
    }
    return element("dl", { className: "summary" }, entries.map(([term, value]) => element("div", {}, [
      element("dt", { text: term }),
      element("dd", {}, [value]),
    ])));
  }

  function orderPanel(revision) {
    const panel = sector(translate(titles.orders));
    const title = panel.firstChild;
    const reload = button(translate(titles.refresh), "button secondary small");
    const records = element("div");
    const errors = element("div");
    panel.replaceChildren(element("div", { className: "row" }, [title, reload]), errors, records);
    const load = () => act(reload, errors, async () => {
      if (!records.firstChild) records.append(message(translate(titles.loading)));
      try {
        const { orders } = await api("/orders");
        if (revision !== renderRevision) return;
        if (!orders.length) {
          records.replaceChildren(element("p", { className: "muted", text: T("No orders yet.", "暂时没有订单。", "아직 주문이 없습니다.") }));
          return;
        }
        records.replaceChildren(element("ul", { className: "records" }, orders.map(order => {
          const action = order.status === "pending_payment" && identity.role === "buyer" && orderingEnabled
            ? T("Review and pay", "审阅并付款", "검토 및 결제")
            : T("View order", "查看订单", "주문 보기");
          return element("li", {}, [
            orderSummary(order),
            element("div", { className: "actions" }, [
              anchor(action, detailPath(order.id), "button secondary small"),
            ]),
          ]);
        })));
      } catch (error) {
        records.replaceChildren();
        throw error;
      }
    });
    reload.addEventListener("click", () => void load());
    void load();
    return { panel, load };
  }

  function quotePanel(revision, refreshOrders) {
    const panel = sector(translate(titles.catalog));
    const body = element("div", {}, [message(translate(titles.loading))]);
    panel.append(body);
    async function load() {
      try {
        const { items } = await api("/catalog");
        if (revision !== renderRevision) return;
        const eligible = items.filter(item => item.available > 0 && Number.isInteger(item.monthlyPriceCents) && item.monthlyPriceCents > 0);
        if (!eligible.length) {
          body.replaceChildren(message(T("There are no machines available to quote. Check again for new capacity.", "当前没有可供报价的机器。请稍后查看库存。", "견적 가능한 Mac이 없습니다. 재고를 다시 확인하세요.")));
          panel.append(anchor(T("Contact the team", "联系团队", "팀에 문의"), "mailto:hello@remotemac.ai"));
          return;
        }
        body.replaceChildren(quoteForm(eligible, refreshOrders));
      } catch (error) {
        if (revision !== renderRevision) return;
        if (error.status === 401) signIn();
        else {
          const retry = button(translate(titles.refresh), "button secondary small");
          retry.addEventListener("click", () => void load());
          body.replaceChildren(message(error.message, "error"), retry);
        }
      }
    }
    void load();
    return panel;
  }

  function quoteForm(items, refreshOrders) {
    const config = element("select", { attrs: { name: "sku", required: "" } }, items.map(item => element("option", {
      text: nameFor(regions, item.region) + " · Mac mini " + item.model + " · " + item.memoryGb + " GB / " + item.storageGb + " GB · " + formatMoney(item.monthlyPriceCents, item.currency),
      attrs: { value: item.sku },
    })));
    const quantity = element("select", { attrs: { name: "quantity", required: "" } });
    const getQuote = element("button", { text: translate(titles.catalog), className: "button", attrs: { type: "submit" } });
    const form = element("form", { className: "form" }, [
      label(T("Machine", "机型", "Mac 구성"), config, "wide"),
      label(T("Quantity", "数量", "수량"), quantity),
      getQuote,
    ]);
    const review = element("div");
    const errors = element("div");

    if (items.some(item => item.sku === quoteDraft.sku)) config.value = quoteDraft.sku;
    function updateQuantity() {
      const item = items.find(candidate => candidate.sku === config.value);
      const cap = Math.min(2, item.available);
      quantity.replaceChildren(...Array.from({ length: cap }, (_, index) => element("option", { text: String(index + 1), attrs: { value: String(index + 1) } })));
      if (quoteDraft.quantity && quoteDraft.quantity <= cap) quantity.value = quoteDraft.quantity;
    }
    updateQuantity();
    function startOver() {
      quoteDraft = { sku: config.value, quantity: Number(quantity.value) };
      review.replaceChildren();
      errors.replaceChildren();
    }
    config.addEventListener("change", () => { updateQuantity(); startOver(); });
    quantity.addEventListener("change", startOver);
    function showReview() {
      if (quoteDraft.order) {
        review.replaceChildren(element("div", { className: "review" }, [
          message(T("Order created. An authorized buyer can review and start payment.", "订单已创建。授权采购人可以核对后发起付款。", "주문을 생성했습니다. 구매 담당자가 검토하고 결제할 수 있습니다."), "success"),
          anchor(T("Review and pay", "审阅并付款", "검토 및 결제"), detailPath(quoteDraft.order.id), "button"),
        ]));
        return;
      }
      const quote = quoteDraft.quote;
      if (!quote) return;
      const create = button(T("Create pending order", "生成待付款订单", "결제 대기 주문 생성"));
      const output = element("div");
      review.replaceChildren(element("div", { className: "review" }, [
        element("h3", { text: T("Quote", "报价", "견적") }),
        element("p", { text: quote.quantity + " × " + quote.sku + " · " + formatMoney(quote.totalCents, quote.currency) }),
        element("p", { className: "muted", text: T("Quote expires", "报价到期时间", "견적 만료") + " " + formatDate(quote.expiresAt) }),
        element("div", { className: "actions" }, [create]),
        output,
      ]));
      create.addEventListener("click", () => void act(create, output, async () => {
        const { order } = await api("/orders", { method: "POST", body: { quoteId: quote.id }, key: quoteDraft.idempotencyKey });
        quoteDraft.order = order;
        showReview();
        void refreshOrders();
      }));
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      void act(getQuote, errors, async () => {
        review.replaceChildren();
        quoteDraft = { sku: config.value, quantity: Number(quantity.value) };
        const { quote } = await api("/quotes", { method: "POST", body: { sku: quoteDraft.sku, quantity: quoteDraft.quantity } });
        quoteDraft.quote = quote;
        quoteDraft.idempotencyKey = crypto.randomUUID();
        showReview();
      });
    });
    showReview();
    return element("div", {}, [form, errors, review]);
  }

  function keyPanel(revision) {
    const panel = sector(translate(titles.keys));
    const explanation = element("p", { text: T(
      "Give an agent only the purchasing permissions it needs. A buyer signs in separately to pay.",
      "只授予 Agent 需要的采购权限。付款需由采购人单独登录。",
      "에이전트에 필요한 구매 권한만 부여하세요. 결제는 구매 담당자가 별도로 로그인하여 진행합니다.",
    ) });
    const keyName = element("input", { attrs: { type: "text", name: "name", maxlength: "80", required: "", autocomplete: "off" } });
    const keyAction = element("button", { text: T("Create key", "创建密钥", "키 만들기"), className: "button", attrs: { type: "submit" } });
    const choices = element("div", {}, scopes.map(scope => {
      const input = element("input", { attrs: { type: "checkbox", value: scope, checked: "" } });
      const holder = label("", input, "check");
      holder.append(element("code", { text: scope }));
      return holder;
    }));
    const form = element("form", { className: "form" }, [
      label(T("Key name", "密钥名称", "키 이름"), keyName),
      element("fieldset", {}, [element("legend", { text: T("Scopes", "权限范围", "권한 범위") }), choices]),
      keyAction,
    ]);
    const output = element("div");
    const secret = element("div");
    const records = element("div", {}, [message(translate(titles.loading))]);
    panel.append(explanation, form, output, secret, records);

    function showSecret() {
      if (!newKey) {
        secret.replaceChildren();
        return;
      }
      const copy = button(T("Copy key", "复制密钥", "키 복사"), "button secondary small");
      const hide = button(T("Hide key", "隐藏密钥", "키 숨기기"), "button secondary small");
      const value = element("code", { text: newKey, className: "token" });
      const feedback = element("div", { attrs: { role: "status" } });
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(newKey);
          feedback.textContent = T("Copied", "已复制", "복사됨");
        } catch {
          feedback.textContent = T("Select and copy the key above.", "请选中并复制上方密钥。", "위 키를 선택하여 복사하세요.");
        }
      });
      hide.addEventListener("click", () => { newKey = ""; showSecret(); keyName.focus(); });
      secret.replaceChildren(element("div", { className: "notice" }, [
        element("p", { text: T("Store this key now. It is shown only once.", "此密钥仅显示一次，请立即妥善保存。", "이 키는 한 번만 표시됩니다. 지금 안전하게 보관하세요.") }),
        value,
        element("div", { className: "actions" }, [copy, hide]),
        feedback,
      ]));
    }

    async function load() {
      const { keys } = await api("/keys");
      if (revision !== renderRevision) return;
      if (!keys.length) {
        records.replaceChildren(element("p", { className: "muted", text: T("No keys yet.", "暂时没有密钥。", "아직 키가 없습니다.") }));
        return;
      }
      records.replaceChildren(element("ul", { className: "records" }, keys.map(key => {
        const title = element("strong", { text: key.name });
        const details = element("p", {}, [element("code", { text: key.scopes.join(", ") })]);
        const expires = element("p", {
          className: "muted",
          text: key.revokedAt
            ? T("Revoked", "已撤销", "폐기됨") + " · " + formatDate(key.revokedAt)
            : T("Expires", "到期", "만료") + " · " + formatDate(key.expiresAt),
        });
        const row = element("div", { className: "row" }, [element("div", {}, [title, details, expires])]);
        if (!key.revokedAt && new Date(key.expiresAt).getTime() > Date.now()) {
          const revoke = button(T("Revoke", "撤销", "폐기"), "button secondary small");
          revoke.addEventListener("click", () => void act(revoke, output, async () => {
            await api("/keys/" + encodeURIComponent(key.id), { method: "DELETE" });
            newKey = "";
            showSecret();
            await load();
          }));
          row.append(revoke);
        }
        return element("li", {}, [row]);
      })));
    }
    form.addEventListener("submit", event => {
      event.preventDefault();
      void act(keyAction, output, async () => {
        const selected = [...choices.querySelectorAll("input:checked")].map(input => input.value);
        if (!keyName.value.trim() || !selected.length) {
          throw new Error(T("Enter a key name and select at least one scope.", "请填写密钥名称并选择至少一个权限范围。", "키 이름을 입력하고 하나 이상의 권한을 선택하세요."));
        }
        const { token } = await api("/keys", { method: "POST", body: { name: keyName.value.trim(), scopes: selected } });
        newKey = token;
        keyName.value = "";
        showSecret();
        await load();
      });
    });
    showSecret();
    void load().catch(error => {
      if (revision !== renderRevision) return;
      if (error.status === 401) signIn();
      else records.replaceChildren(message(error.message, "error"));
    });
    return panel;
  }

  function showHandoff(order) {
    const href = safeHttps(order.handoffUrl);
    if (!order.handoffNote && !href) return null;
    const note = element("div", { className: "review" }, [element("h3", { text: T("Connection instructions", "连接指引", "접속 안내") })]);
    if (order.handoffNote) note.append(element("p", { text: order.handoffNote }));
    if (href) {
      const link = anchor(T("Open secure handoff", "打开安全交付链接", "안전한 인도 링크 열기"), href.href);
      link.rel = "noopener noreferrer";
      link.target = "_blank";
      note.append(link);
    }
    return note;
  }

  function startCheckout(order) {
    const box = element("div", { className: "review" });
    const agree = element("input", { attrs: { type: "checkbox" } });
    const pay = button(T("Continue to Stripe", "前往 Stripe 付款", "Stripe 결제로 진행"));
    const output = element("div");
    pay.disabled = true;
    agree.addEventListener("change", () => { pay.disabled = !agree.checked; });
    pay.addEventListener("click", () => void act(pay, output, async () => {
      const { url } = await api("/orders/" + encodeURIComponent(order.id) + "/checkout", { method: "POST", body: {} });
      const target = safeHttps(url);
      if (!target || target.hostname !== "checkout.stripe.com" || target.port) {
        throw new Error(T("The payment service returned an invalid checkout address.", "付款服务返回了无效的结账地址。", "결제 서비스에서 잘못된 결제 주소를 반환했습니다."));
      }
      location.assign(target.href);
    }));
    box.append(
      element("p", { text: T("Stripe will collect payment. This order updates once Stripe confirms the result.", "付款由 Stripe 处理，Stripe 确认结果后订单状态更新。", "결제는 Stripe에서 처리하며, Stripe 확인 후 주문 상태가 갱신됩니다.") }),
      element("div", { className: "actions" }, [label(
        T("I’ve reviewed this order and amount.", "我已核对订单和金额。", "주문 내용과 금액을 확인했습니다."),
        agree,
        "form check",
      )]),
      element("div", { className: "actions" }, [pay]),
      output,
    );
    return box;
  }

  function deliveryForm(order, loadOrder) {
    const form = element("form", { className: "form" });
    const connectionUrl = element("input", {
      attrs: { type: "url", name: "handoffUrl", placeholder: "https://", maxlength: "700", required: "", autocomplete: "off" },
    });
    const connectionNote = element("input", {
      attrs: { type: "text", name: "handoffNote", maxlength: "500", autocomplete: "off" },
    });
    const submit = element("button", { text: T("Record delivery", "登记交付", "인도 기록"), className: "button", attrs: { type: "submit" } });
    const output = element("div");
    form.append(
      label(T("Secure handoff link", "安全交付链接", "안전한 인도 링크"), connectionUrl, "wide"),
      label(T("Handoff note", "交付备注", "인도 안내"), connectionNote, "wide"),
      submit,
    );
    form.addEventListener("submit", event => {
      event.preventDefault();
      void act(submit, output, async () => {
        const handoffUrl = connectionUrl.value.trim();
        const handoffNote = connectionNote.value.trim();
        const target = safeHttps(handoffUrl);
        if (!target || target.search || target.hash || target.pathname === "/") {
          throw new Error(T("Use an approved HTTPS handoff link without query parameters or credentials.", "请输入已批准的 HTTPS 交付链接，链接中不能含查询参数或凭据。", "쿼리 매개변수나 인증 정보가 없는 승인된 HTTPS 인도 링크를 사용하세요."));
        }
        await api("/orders/" + encodeURIComponent(order.id) + "/deliver", {
          method: "POST",
          body: { handoffUrl, ...(handoffNote ? { handoffNote } : {}) },
        });
        await loadOrder();
      });
    });
    return element("div", { className: "review" }, [
      element("h3", { text: T("Record machine handoff", "登记机器交付", "Mac 인도 기록") }),
      element("p", { text: T("Share access through a secure handoff. Keep passwords and private keys out of the note.", "请通过安全交付方式授权连接。备注中请勿填写密码或私钥。", "안전한 전달 방식을 사용하세요. 안내 문구에 암호나 비밀 키를 적지 마세요.") }),
      form,
      output,
    ]);
  }

  function checkoutPanel(revision) {
    const section = sector(T("Order details", "订单详情", "주문 상세"));
    section.classList.add("content-center");
    if (!validOrderId) {
      section.append(message(T("Open checkout from a pending order.", "请从待付款订单打开结账页面。", "결제 대기 주문에서 이 페이지를 여세요.")), anchor(T("Go to orders", "返回订单", "주문으로 이동"), "/console"));
      return section;
    }
    const title = section.firstChild;
    const reload = button(translate(titles.refresh), "button secondary small");
    const output = element("div");
    const details = element("div", {}, [message(translate(titles.loading))]);
    section.replaceChildren(element("div", { className: "row" }, [title, reload]), output, details);
    const load = () => act(reload, output, async () => {
      try {
        const { order } = await api("/orders/" + encodeURIComponent(orderId));
        if (revision !== renderRevision) return;
        details.replaceChildren(orderSummary(order));
        if (order.status === "pending_payment" && identity.role === "buyer" && orderingEnabled) {
          details.append(element("p", { className: "muted", text: T("If you already paid, refresh after Stripe confirms payment.", "如已付款，请在 Stripe 确认后刷新。", "이미 결제했다면 Stripe 확인 후 새로 고침하세요.") }), startCheckout(order));
        }
        if (order.status === "paid" && identity.role === "operator") details.append(deliveryForm(order, load));
        if (order.status === "delivered" && identity.role === "buyer") {
          const handoff = showHandoff(order);
          if (handoff) details.append(handoff);
        }
      } catch (error) {
        details.replaceChildren();
        if (error.status === 404) {
          throw new Error(T("This order is unavailable for the current account.", "当前账号无法查看此订单。", "현재 계정에서 이 주문을 볼 수 없습니다."));
        }
        throw error;
      }
    });
    reload.addEventListener("click", () => void load());
    void load();
    return section;
  }

  function render() {
    setPageLabels();
    if (!identity) {
      signIn();
      return;
    }
    const revision = ++renderRevision;
    statusArea.replaceChildren(
      ...(mode === "test" ? [testModeNotice()] : []),
      ...(!orderingEnabled ? [message(T("New orders and checkout are currently unavailable.", "暂时无法新建订单或结账。", "현재 신규 주문과 결제를 이용할 수 없습니다."))] : []),
    );
    if (checkout) {
      content.replaceChildren(sessionView(), checkoutPanel(revision));
      return;
    }
    const orders = orderPanel(revision);
    const sections = identity.role === "buyer"
      ? [...(orderingEnabled ? [quotePanel(revision, orders.load)] : []), orders.panel, keyPanel(revision)]
      : [orders.panel];
    content.replaceChildren(sessionView(), element("div", { className: "stack" }, sections));
  }

  async function bootstrap() {
    setPageLabels();
    content.replaceChildren(message(translate(titles.loading)));
    try {
      const result = await api("/session");
      identity = result.session;
      mode = result.mode;
      orderingEnabled = result.orderingEnabled === true;
      render();
    } catch (error) {
      if (error.status === 401) {
        signIn();
        return;
      }
      const retry = button(translate(titles.refresh), "button secondary small");
      retry.addEventListener("click", () => void bootstrap());
      content.replaceChildren(message(error.message, "error"), retry);
    }
  }

  $("language").addEventListener("change", event => {
    if (!locales.includes(event.target.value)) return;
    language = event.target.value;
    try { localStorage.setItem("remotemac.locale", language); } catch { /* Preference is optional. */ }
    if (identity) render();
    else void bootstrap();
  });

  void bootstrap();
})();`;
