"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { planned, regionNames, requestQuoteCopy, roleNames, type Copy } from "@/lib/locale";
import { money, pilotApi, plannedRegions, regions, type MachineSku, type Region } from "@/lib/pilot";
import { site } from "@/lib/site";
import { MacMini } from "./mac-mini";
import { useCopy, usePilotEnabled } from "./site-shell";

const appleLicense = "https://www.apple.com/legal/sla/docs/macOS27.pdf#page=6";

export function ContentPage({ title, intro, children }: {
  title: Copy; intro?: Copy; children: ReactNode;
}) {
  const { t } = useCopy();
  return (
    <main id="main" className="rm-wrap rm-content">
      <header className="rm-intro">
        <h1>{t(title)}</h1>
        {intro && <p>{t(intro)}</p>}
      </header>
      {children}
    </main>
  );
}

export function HomeMarketing() {
  const { t } = useCopy();
  const localPilot = usePilotEnabled();
  return (
    <main id="main">
      <section className="rm-wrap rm-hero">
        <div className="rm-hero-copy">
          <p className="rm-overline"><span className="rm-dot" />{t(["Enterprise pilot", "企业试点", "기업 파일럿"])}</p>
          <h1>{t(["Dedicated Macs for development agents.", "给开发 Agent 一台专属 Mac。", "개발 에이전트를 위한 전용 Mac."])}</h1>
          <p className="rm-lead">{t([
            "Run macOS development, builds, and tests on a physical Mac mini. Give your team a persistent workspace and a clear path from quote to delivery.",
            "在独享的实体 Mac mini 上运行 macOS 开发、构建与测试。让团队拥有可长期使用的工作机，并追踪从报价到交付的每一步。",
            "물리 Mac mini에서 macOS 개발, 빌드 및 테스트를 실행하세요. 팀에 지속적으로 사용할 작업 환경을 제공하고 견적부터 인도까지 추적할 수 있습니다.",
          ])}</p>
          <div className="rm-actions">
            <Link className="rm-button" href={localPilot ? "/console" : "/enterprise"}>{localPilot ? t(["Open pilot console", "打开试点控制台", "파일럿 콘솔 열기"]) : t(["Request an enterprise pilot", "申请企业试点", "기업 파일럿 신청"])}</Link>
            <Link className="rm-button rm-secondary" href="/pricing">{t(["Compare machines", "比较机型", "Mac 구성 비교"])}</Link>
          </div>
        </div>
        <figure className="rm-hardware">
          <div className="rm-hardware-head">
            <span>MAC MINI / APPLE SILICON</span>
            <span>M4 / M6</span>
          </div>
          <div className="rm-hardware-grid"><MacMini /></div>
          <figcaption className="rm-hardware-foot">
            <span><span className="rm-dot" />{t(["Dedicated hardware", "独享硬件", "전용 하드웨어"])}</span>
            <Link href="/regions">{t(["Deployment regions", "部署地区", "배치 리전"])} →</Link>
          </figcaption>
        </figure>
      </section>
      <section className="rm-wrap rm-home-details">
        <div className="rm-three">
          <article><h2>{t(["One team, one Mac", "一个团队，独享一台 Mac", "한 팀을 위한 한 대의 Mac"])}</h2><p>{t(["Keep your development environment between builds and test runs.", "保留多次构建与测试之间的开发环境。", "빌드와 테스트 사이에도 같은 개발 환경을 유지하세요."])}</p></article>
          <article><h2>{t(["Choose the region", "按工作负载选择地区", "리전 선택"])}</h2><p>{t(["Six regions are planned: the United States, South Korea, Malaysia, Singapore, Vietnam, and the United Arab Emirates. Confirm availability during the pilot.", "规划六个部署地区：美国、韩国、马来西亚、新加坡、越南和阿联酋。实际可用性在试点中确认。", "미국, 대한민국, 말레이시아, 싱가포르, 베트남, 아랍에미리트 등 여섯 리전을 계획하고 있습니다. 파일럿에서 가용성을 확인하세요."])}</p>
            <ul className="rm-chips" aria-label={t(["Deployment regions", "部署地区", "배치 리전"])}>{regions.map(code => <li key={code}><Link href="/regions">{t(regionNames[code])}</Link></li>)}</ul></article>
          <article><h2>{t(["Agent requests. Buyer approves.", "Agent 发起，采购人确认", "에이전트 요청, 담당자 승인"])}</h2><p>{t(["The pilot API prepares orders. An authorized buyer reviews the amount and approves payment.", "试点 API 生成订单，由有权限的采购人核对金额并确认付款。", "파일럿 API가 주문을 준비하면 구매 담당자가 금액을 검토하고 결제를 승인합니다."])}</p></article>
        </div>
      </section>
      <section className="rm-wrap rm-member-entry">
        <div>
          <p className="rm-overline">{t(["Membership", "会员体系", "멤버십"])}</p>
          <h2>{t(["One membership for hosts, renters, and partners.", "房东、租房客与合作伙伴，共用一套会员体系。", "호스트, 렌터, 파트너를 위한 하나의 멤버십."])}</h2>
          <p>{t(["Hosts supply Macs and rack space. Renters book and pay. Partners help deliver. Our staff review every listing and handover.", "房东提供机器与机房资源，租房客预订并付款，合作伙伴参与交付，平台员工审核每一次上架与交付。", "호스트는 Mac과 랙 공간을 제공하고, 렌터는 예약하고 결제하며, 파트너는 인도를 돕습니다. 모든 등록과 인도는 내부 직원이 심사합니다."])}</p>
          <Link className="rm-button rm-secondary" href="/membership">{t(["See how membership works", "了解会员体系", "멤버십 알아보기"])}</Link>
        </div>
        <ul className="rm-chips">{(["host", "renter", "partner", "staff"] as const).map(role => <li key={role}><Link href={"/membership#" + role}>{t(roleNames[role])}</Link></li>)}</ul>
      </section>
      <section className="rm-wrap rm-proof">
        <div>
          <h2>{t(["Review the order before you pay.", "付款前先审阅订单。", "결제 전에 주문을 검토하세요."])}</h2>
          <p>{t(["The order keeps the selected configuration and quoted amount together. Track preparation and delivery from the same account.", "订单保留选定配置与报价金额。采购人可在同一账户查看准备和交付状态。", "주문에서 선택한 구성과 견적 금액을 함께 확인하고 같은 계정에서 준비와 인도 상태를 확인하세요."])}</p>
          <Link href="/docs">{t(["Read the API guide", "阅读 API 指南", "API 가이드 읽기"])} →</Link>
        </div>
        <ol className="rm-flow">
          {([
            ["Select a region and Mac", "选择地区与机型", "리전과 Mac 선택"],
            ["Generate the quote and order", "生成报价与订单", "견적과 주문 생성"],
            ["Approve payment", "确认付款", "결제 승인"],
            ["Track machine delivery", "跟踪机器交付", "Mac 인도 상태 확인"],
          ] satisfies Copy[]).map((step, index) => <li key={step[0]}><span>0{index + 1}</span>{t(step)}</li>)}
        </ol>
      </section>
    </main>
  );
}

export function useCatalog(enabled: boolean) {
  const [state, setState] = useState<{ items?: MachineSku[]; error?: boolean }>({});
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    pilotApi<{ items: MachineSku[] }>("/api/v1/catalog", { signal: controller.signal })
      .then(({ items }) => setState({ items }))
      .catch(() => { if (!controller.signal.aborted) setState({ error: true }); });
    return () => controller.abort();
  }, [enabled]);
  return state;
}

export function Pricing() {
  const { locale, t } = useCopy();
  const demo = usePilotEnabled();
  const catalog = useCatalog(demo);
  const [region, setRegion] = useState<Region>("us");
  const plannedRegion = plannedRegions.includes(region);
  return (
    <ContentPage title={["Choose a dedicated Mac.", "选择一台独享 Mac。", "전용 Mac을 선택하세요."]} intro={["Start with the Mac and region your workflow needs. The team confirms production price, terms, and availability by email.", "从工作负载需要的机型和地区开始。正式售价、条款与库存由团队通过邮件确认。", "워크로드에 맞는 Mac과 리전을 선택하세요. 실제 가격, 약관 및 재고는 이메일로 확인합니다."]}>
      <div className="rm-actions">
        {regions.map(code => <button type="button" className={"rm-button " + (code === region ? "" : "rm-secondary")} aria-pressed={code === region} onClick={() => setRegion(code)} key={code}>{t(regionNames[code])}</button>)}
      </div>
      {demo && <p className="rm-note" role="status">{catalog.error ? t(["Demo catalog unavailable.", "无法读取演示库存。", "데모 재고를 불러올 수 없습니다."]) : t(["Local demo. Prices and inventory are simulated.", "本地演示。价格和库存均为模拟数据。", "로컬 데모입니다. 가격과 재고는 모의 데이터입니다."])}</p>}
      {plannedRegion && <p className="rm-note" role="status">{t(["This region is planned. Its site acceptance is not complete, so no price or stock is published. The team quotes on request.", "该地区处于规划中，尚未完成实地验收，暂不公布价格与库存。团队按需求单独报价。", "이 리전은 계획 단계입니다. 현장 검수가 끝나지 않아 가격과 재고를 공개하지 않으며, 요청 시 견적을 드립니다."])}</p>}
      <div className="rm-two">
        {(["M4", "M6"] as const).map(model => {
          const listed = catalog.items?.find(sku => sku.region === region && sku.model === model);
          // A SKU without a price is shown as quote on request and never opens the demo checkout.
          const item = listed && listed.monthlyPriceCents !== null ? listed : undefined;
          return <article className="rm-panel rm-price" key={model}>
            <p className="rm-overline">{t(regionNames[region])}{plannedRegion && <span className="rm-tag">{t(planned)}</span>}</p>
            <h2>Mac mini {model}</h2>
            <p>{model === "M4" ? t(["An option for development tools and routine builds.", "适合开发工具与常规构建。", "개발 도구와 일반 빌드에 적합합니다."]) : t(["An option for teams evaluating a newer Apple silicon generation.", "适合评估新一代 Apple 芯片的团队。", "최신 세대 Apple silicon을 평가하는 팀에 적합합니다."])}</p>
            {item && <><p className="rm-price-value">{money(item.monthlyPriceCents, locale)} <small>{t(["/ month", "/ 月", "/ 월"])}</small></p><p>{item.memoryGb} GB RAM / {item.storageGb} GB SSD · {item.available} {t(["available", "台可用", "대 가능"])}</p></>}
            {!item && plannedRegion && <p className="rm-price-value">{t(requestQuoteCopy)}</p>}
            <Link className="rm-button rm-secondary" href={item ? { pathname: "/console", query: { sku: item.sku } } : "/enterprise"}>
              {item ? t(["Open demo console", "打开演示控制台", "데모 콘솔 열기"]) : plannedRegion ? t(requestQuoteCopy) : t(["Request availability", "咨询库存", "가용성 문의"])}
            </Link>
          </article>;
        })}
      </div>
    </ContentPage>
  );
}

const sections = {
  regions: {
    title: ["Six planned deployment regions.", "规划六个部署地区。", "여섯 곳의 배치 리전을 계획합니다."],
    intro: ["Choose the region that suits your team and workload. We confirm inventory, connection options, and handover expectations for each site before purchase.", "根据团队和工作负载选择地区。采购前逐站点确认库存、连接方式与交付安排。", "팀과 워크로드에 맞는 리전을 선택하세요. 구매 전 사이트별 재고, 연결 방식, 인도 일정을 확인합니다."],
    panels: [
      [regionNames.us, ["The public site is taking pilot inquiries for US-hosted dedicated Macs.", "美国独享 Mac 正在接受试点咨询。", "미국 전용 Mac 파일럿 문의를 받고 있습니다."], ["Pilot inquiries", "接受试点咨询", "파일럿 문의 접수"]],
      [regionNames.kr, ["South Korea is in pilot planning. Ask about local network access and trial availability.", "韩国处于试点规划中。欢迎咨询当地网络接入与试用可用性。", "대한민국은 파일럿을 계획 중입니다. 현지 네트워크와 시험 가용성을 문의하세요."], ["Pilot planning", "试点规划中", "파일럿 계획 중"]],
      [regionNames.my, ["Malaysia is planned. Site acceptance is not complete, so pricing is by quote.", "马来西亚处于规划中，尚未完成实地验收，价格需询价。", "말레이시아는 계획 단계입니다. 현장 검수가 끝나지 않아 가격은 견적으로 안내합니다."], planned],
      [regionNames.sg, ["Singapore is planned. Site acceptance is not complete, so pricing is by quote.", "新加坡处于规划中，尚未完成实地验收，价格需询价。", "싱가포르는 계획 단계입니다. 현장 검수가 끝나지 않아 가격은 견적으로 안내합니다."], planned],
      [regionNames.vn, ["Vietnam is planned. Site acceptance is not complete, so pricing is by quote.", "越南处于规划中，尚未完成实地验收，价格需询价。", "베트남은 계획 단계입니다. 현장 검수가 끝나지 않아 가격은 견적으로 안내합니다."], planned],
      [regionNames.ae, ["The United Arab Emirates is planned. Site acceptance is not complete, so pricing is by quote.", "阿联酋处于规划中，尚未完成实地验收，价格需询价。", "아랍에미리트는 계획 단계입니다. 현장 검수가 끝나지 않아 가격은 견적으로 안내합니다."], planned],
    ],
  },
  enterprise: {
    title: ["Put your development workflow on a dedicated Mac.", "为开发工作流部署专属 Mac。", "개발 워크플로를 전용 Mac에서 실행하세요."],
    intro: ["Tell us which developer tools you need, how many machines you want, and where your team connects from. We’ll confirm fit and scope before taking a payment.", "请告知使用的开发工具、机器数量与团队连接地点。我们会先确认适用性和试点范围，再安排付款。", "필요한 개발 도구, Mac 수량, 팀의 접속 위치를 알려주세요. 결제 전에 적합성과 파일럿 범위를 확인합니다."],
    panels: [
      [["Before you order", "采购之前", "주문 전"], ["Agree on the development workload, region, configuration, term, and delivery acceptance criteria.", "确认开发需求、地区、配置、租期和交付验收条件。", "개발 워크로드, 리전, 구성, 이용 기간 및 인도 검수 기준을 합의합니다."]],
      [["During the pilot", "试点期间", "파일럿 진행"], ["Review connectivity, a representative build or test, and the steps your operator will use during handover.", "验证连接、运行代表性构建或测试，并检查运维交接步骤。", "연결, 대표 빌드 또는 테스트와 운영 인수 절차를 검증합니다."]],
    ],
  },
  workloads: {
    title: ["Developer workloads that need macOS.", "需要 macOS 的开发任务。", "macOS가 필요한 개발 워크로드."],
    intro: ["The pilot is for software development, builds from source, automated testing, and related developer tools.", "试点面向软件开发、源码构建、自动化测试及相关开发工具。", "파일럿은 소프트웨어 개발, 소스 빌드, 자동화 테스트 및 관련 개발 도구를 위한 것입니다."],
    panels: [
      [["Persistent development agents", "常驻开发 Agent", "상시 실행 개발 에이전트"], ["Run permitted code, build, and test automation in a dedicated development environment.", "在独享开发环境中运行许可范围内的编程、构建及测试自动化。", "전용 개발 환경에서 허용되는 코드, 빌드 및 테스트 자동화 작업을 실행하세요."]],
      [["Native builds and testing", "原生构建与测试", "네이티브 빌드 및 테스트"], ["Validate macOS or iOS workflows that depend on Xcode and Apple silicon.", "验证依赖 Xcode 与 Apple 芯片的 macOS 或 iOS 工作流。", "Xcode 및 Apple silicon에 의존하는 macOS 또는 iOS 워크플로를 검증하세요."]],
    ],
  },
  security: {
    title: ["Review the boundaries before you connect.", "连接前先了解安全边界。", "접속하기 전에 보안 경계를 확인하세요."],
    intro: ["The pilot design pairs exclusive machine allocation with customer-controlled access. Confirm access, backup, data retention, and erasure procedures in the signed trial terms.", "试点设计采用独占机器分配与客户自主管理访问。访问、备份、数据保留和擦除流程以签署的试点条款为准。", "파일럿은 전용 Mac 할당과 고객이 관리하는 접근 권한을 함께 적용합니다. 접속, 백업, 보존 및 삭제 절차는 서명한 파일럿 약관을 확인하세요."],
    panels: [
      [["API access", "API 访问", "API 접근"], ["Pilot purchasing keys can request quotes and orders. The operator and payment functions use separate interactive roles.", "试点采购密钥可请求报价和生成订单。运营和付款采用独立的交互角色。", "파일럿 구매 키는 견적과 주문을 요청할 수 있습니다. 운영과 결제 기능은 별도의 사용자 역할을 사용합니다."]],
      [["Inquiry data", "咨询数据", "문의 데이터"], ["To assess a pilot, we use the contact and workload details you send us. Keep credentials and customer data out of inquiries.", "我们使用你提供的联系和工作负载信息评估试点。请勿在邮件中发送密钥或客户数据。", "보내주신 연락처 및 워크로드 정보는 파일럿 검토에 사용됩니다. 문의 시 인증 정보나 고객 데이터를 보내지 마세요."]],
    ],
  },
} satisfies Record<string, { title: Copy; intro: Copy; panels: [title: Copy, body: Copy, status?: Copy][] }>;

export function MarketingSection({ section }: { section: keyof typeof sections }) {
  const { t } = useCopy();
  const current = sections[section];
  return (
    <ContentPage title={current.title} intro={current.intro}>
      <div className="rm-two">
        {current.panels.map(([title, body, status]) => <article className="rm-panel" key={title[0]}>
          {status && <p className="rm-overline"><span className="rm-tag">{t(status)}</span></p>}
          <h2>{t(title)}</h2><p>{t(body)}</p>
        </article>)}
      </div>
      <div className="rm-actions">
        <a className="rm-button" href={site.waitlistMailto}>{t(["Email the pilot team", "邮件联系试点团队", "파일럿 팀에 이메일 보내기"])}</a>
        {section === "regions" && <Link className="rm-button rm-secondary" href="/pricing">{t(["Compare machines by region", "按地区比较机型", "리전별 Mac 구성 비교"])}</Link>}
        {section === "workloads" && <a className="rm-button rm-secondary" href={appleLicense}>{t(["Apple license · Section 3", "Apple 许可 · 第 3 节", "Apple 라이선스 · 3절"])}</a>}
      </div>
    </ContentPage>
  );
}

const questions: [Copy, Copy][] = [
  [["Is the pilot open for instant purchase?", "试点可以即时购买吗？", "파일럿을 바로 구매할 수 있나요?"], ["Start with an email inquiry. The team confirms production availability, pricing, and handover separately.", "请先邮件咨询。团队会确认正式库存、价格与交付安排。", "이메일로 문의하세요. 실제 재고, 가격 및 인도 일정은 별도로 확인합니다."]],
  [["Which regions can I order in?", "可以在哪些地区下单？", "어느 리전에서 주문할 수 있나요?"], ["The United States and South Korea take pilot inquiries. Malaysia, Singapore, Vietnam, and the United Arab Emirates are planned: their site acceptance is not complete, so they are priced by quote. The team confirms availability for every region by email.", "美国与韩国接受试点咨询。马来西亚、新加坡、越南和阿联酋处于规划中，尚未完成实地验收，价格需询价。各地区的实际可用性均由团队通过邮件确认。", "미국과 대한민국은 파일럿 문의를 받고 있습니다. 말레이시아, 싱가포르, 베트남, 아랍에미리트는 계획 단계로 현장 검수가 끝나지 않아 견적으로 가격을 안내합니다. 모든 리전의 가용성은 이메일로 확인해 드립니다."]],
  [["How do hosts, renters, and partners join?", "房东、租房客和合作伙伴如何加入？", "호스트, 렌터, 파트너는 어떻게 가입하나요?"], ["The membership page describes the four roles, tiers, and review rules. Fees, deposits, and settlement cycles shown there are demo data until a contract is signed.", "会员页面说明四类角色、等级与评价规则。页面中的费率、押金与结算周期在签约前均为演示数据，以合同为准。", "멤버십 페이지에서 네 가지 역할, 등급, 평가 규칙을 확인하세요. 표시된 수수료, 보증금, 정산 주기는 계약 체결 전까지 데모 데이터입니다."]],
  [["What is the minimum term?", "最短租期是多久？", "최소 이용 기간은 얼마인가요?"], ["Qualifying macOS leases have a minimum of 24 consecutive hours. The proposed enterprise pilot is monthly.", "符合条件的 macOS 租赁至少连续 24 小时。企业试点计划采用月租。", "적격 macOS 임대의 최소 기간은 연속 24시간입니다. 기업 파일럿은 월 단위로 계획합니다."]],
  [["Can an agent make a payment?", "Agent 可以付款吗？", "에이전트가 결제할 수 있나요?"], ["The demo agent can prepare an order and hand the checkout link to an authorized buyer.", "演示中，Agent 可准备订单并将付款链接交给授权采购人。", "데모에서 에이전트는 주문을 준비하고 구매 담당자에게 결제 링크를 전달합니다."]],
  [["Are AI service accounts included?", "是否包含 AI 服务账号？", "AI 서비스 계정이 포함되나요?"], ["Use your own subscriptions within the AI service’s eligibility rules and the permitted developer workload.", "请使用自己的订阅，并遵守第三方服务使用资格及开发工作负载范围。", "AI 서비스 사용 자격과 허용 개발 워크로드 범위 내에서 자체 구독을 이용하세요."]],
];

export function Faq() {
  const { t } = useCopy();
  return <ContentPage title={["Frequently asked questions", "常见问题", "자주 묻는 질문"]}>
    <div className="rm-questions">{questions.map(([question, answer]) => <details key={question[0]}>
      <summary>{t(question)}</summary><p>{t(answer)}</p>
    </details>)}</div>
    <p><Link href="/membership">{t(["Membership", "会员体系", "멤버십"])}</Link> · <a href={appleLicense}>{t(["Apple macOS license", "Apple macOS 许可", "Apple macOS 라이선스"])}</a></p>
  </ContentPage>;
}

export function Status() {
  const { t } = useCopy();
  const demo = usePilotEnabled();
  const catalog = useCatalog(demo);
  return <ContentPage title={["Service status", "服务状态", "서비스 상태"]} intro={["This pilot page reports the local catalog when a test environment is enabled. Ask the pilot team for production service information.", "测试环境启用时，此页报告本地演示目录状态。正式服务信息请咨询试点团队。", "테스트 환경이 활성화되면 이 페이지에 로컬 카탈로그 상태가 표시됩니다. 실제 서비스 정보는 파일럿 팀에 문의하세요."]}>
    <p className="rm-note" role="status"><span className="rm-dot" />{!demo ? t(["Public pilot inquiries open", "开放试点咨询", "파일럿 문의 가능"]) : catalog.items ? t(["Local pilot API responding", "本地试点 API 正常响应", "로컬 파일럿 API 응답 중"]) : catalog.error ? t(["Local pilot API unavailable", "本地试点 API 不可用", "로컬 파일럿 API 사용 불가"]) : t(["Checking local pilot API…", "正在检查本地试点 API…", "로컬 파일럿 API 확인 중…"])}</p>
    <a href={"mailto:" + site.email}>{site.email}</a>
  </ContentPage>;
}

export function ApiGuide() {
  const { t } = useCopy();
  const demo = usePilotEnabled();
  return <ContentPage title={["Purchasing API", "采购 API", "구매 API"]} intro={["Find an available machine, quote the purchase, and create an order for a buyer to approve.", "查询可用机型、获取报价，并生成待采购人确认的订单。", "구매 가능한 Mac을 찾고 견적을 받아 구매 담당자가 승인할 주문을 생성하세요."]}>
    <p className="rm-note">{t(["The API below is the local demo contract. Create a purchasing key in the demo console. Keep the key in an agent’s secret store.", "下方接口为本地演示契约。请在控制台签发密钥，并存入 Agent 的密钥管理工具。", "아래는 로컬 데모 API 규격입니다. 데모 콘솔에서 구매 키를 만들고 에이전트의 비밀 저장소에 보관하세요."])}</p>
    <ol className="rm-guide">
      <li><code>GET /api/v1/catalog</code><p>{t(["Read region, specification, availability, and monthly pilot price.", "读取地区、规格、可售库存及试点月租价格。", "리전, 구성, 재고 및 파일럿 월 가격을 확인합니다."])}</p>
        <p>{t(["Region codes: us, kr, my, sg, vn, ae. A planned region returns status \"planned\", no stock, and a null monthlyPriceCents. Quoting it returns 409 quote_required.", "地区代码：us、kr、my、sg、vn、ae。规划中的地区返回 status \"planned\"、库存为 0，monthlyPriceCents 为 null；对其请求报价会返回 409 quote_required。", "리전 코드: us, kr, my, sg, vn, ae. 계획 중인 리전은 status \"planned\", 재고 0, monthlyPriceCents null을 반환하며 견적 요청 시 409 quote_required가 반환됩니다."])}</p></li>
      <li><code>POST /api/v1/quotes</code><pre>{'{"sku":"kr-m6","quantity":1}'}</pre></li>
      <li><code>POST /api/v1/orders</code><p>{t(["Send the quote ID and a unique Idempotency-Key header. Reuse the same key for a retry of that same order. Give the checkoutPath to a human buyer.", "提交报价 ID 及唯一的 Idempotency-Key 请求头。同一订单重试时继续使用原键。将 checkoutPath 交给采购人。", "견적 ID와 고유한 Idempotency-Key 헤더를 보냅니다. 같은 주문을 재시도할 때 같은 키를 사용하고 checkoutPath를 구매 담당자에게 전달합니다."])}</p></li>
      <li><code>GET /api/v1/orders/&#123;id&#125;</code><p>{t(["Poll order state until payment and delivery are recorded. Use Authorization: Bearer on authenticated calls.", "轮询订单，确认付款和交付状态。需要认证的接口请发送 Authorization: Bearer。", "결제와 인도가 기록될 때까지 주문 상태를 조회합니다. 인증이 필요한 호출에는 Authorization: Bearer 헤더를 사용합니다."])}</p></li>
      <li><code>/api/v1/members · /listings · /bookings · /settlements</code><p>{t(["Membership demo for interactive sessions: register a member, list a host machine, book it, and read settlement records. Purchasing keys cannot call these routes. All amounts are demo data.", "面向交互会话的会员演示：注册成员、房东上架、租房客预订、查看结算记录。采购密钥不能调用这些接口，所有金额均为演示数据。", "대화형 세션용 멤버십 데모: 멤버 등록, 호스트 등록, 예약, 정산 기록 조회. 구매 키로는 호출할 수 없으며 모든 금액은 데모 데이터입니다."])}</p></li>
    </ol>
    {demo && <Link href="/console" className="rm-button">{t(["Open demo console", "打开演示控制台", "데모 콘솔 열기"])}</Link>}
  </ContentPage>;
}

export function NotFoundContent() {
  const { t } = useCopy();
  return <ContentPage title={["Page not found.", "页面不存在。", "페이지를 찾을 수 없습니다."]} intro={["Return to the homepage to find pilot information and documentation.", "请返回首页查看试点信息与文档。", "홈으로 돌아가 파일럿 정보와 문서를 확인하세요."]}>
    <Link className="rm-button" href="/">{t(["Back to home", "返回首页", "홈으로 돌아가기"])}</Link>
  </ContentPage>;
}
