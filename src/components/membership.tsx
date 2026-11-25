"use client";

import Link from "next/link";
import { demoData, roleNames, tierNames, type Copy } from "@/lib/locale";
import { site } from "@/lib/site";
import { ContentPage } from "./marketing";
import { useCopy, usePilotEnabled } from "./site-shell";

const mailto = `mailto:${site.email}?subject=Membership%20inquiry&body=Role%20(host%20%2F%20renter%20%2F%20partner)%3A%0ACompany%3A%0ARegion%3A%0AMachines%20or%20workload%3A%0A`;
const contract: Copy = ["Per contract", "以合同为准", "계약서 기준"];

const roles: { id: "host" | "renter" | "staff" | "partner"; who: Copy; can: Copy[] }[] = [
  {
    id: "host",
    who: ["Owners of Mac hardware and rack space.", "提供机器与机房资源的一方。", "Mac 하드웨어와 랙 공간을 제공하는 주체입니다."],
    can: [
      ["List machines once staff approve the listing", "经员工审核后上架机器", "직원 심사 후 Mac 등록"],
      ["Accept booking requests", "接受预订请求（接单）", "예약 요청 수락"],
      ["Receive payouts after delivery", "交付后收款", "인도 후 정산금 수령"],
      ["Pass delivery acceptance and be rated by renters", "接受交付验收与租房客评分", "인도 검수와 렌터 평가를 받음"],
    ],
  },
  {
    id: "renter",
    who: ["Enterprise buyers and developers.", "企业采购人与开发者。", "기업 구매 담당자와 개발자입니다."],
    can: [
      ["Book a listed machine", "预订已上架的机器", "등록된 Mac 예약"],
      ["Pay after identity verification", "完成身份认证后付款", "본인 인증 후 결제"],
      ["Renew by agreement with the host", "与房东约定后续租", "호스트와 합의하여 연장"],
      ["Rate the host after delivery", "交付后评价房东", "인도 후 호스트 평가"],
    ],
  },
  {
    id: "staff",
    who: ["remotemac.ai employees. An internal permission, not a membership you can apply for.", "remotemac.ai 内部员工。属于内部权限，不对外招募。", "remotemac.ai 내부 직원입니다. 내부 권한이며 외부에서 신청할 수 없습니다."],
    can: [
      ["Verify members and review listings", "认证成员、审核上架", "멤버 인증 및 등록 심사"],
      ["Confirm delivery", "确认交付", "인도 확인"],
      ["Handle incidents and refunds", "处理故障与退款", "장애 및 환불 처리"],
      ["Run risk controls, with every action audited", "执行风控，所有操作留有审计记录", "리스크 관리 수행, 모든 작업은 감사 기록에 남음"],
    ],
  },
  {
    id: "partner",
    who: ["Channels, data centres, and service providers.", "渠道、机房与服务商。", "채널, 데이터센터, 서비스 제공업체입니다."],
    can: [
      ["Deliver jointly with staff", "与员工联合交付", "직원과 공동 인도"],
      ["Refer renters or supply facilities", "引荐租房客或提供机房资源", "렌터 소개 또는 시설 제공"],
      ["Receive a revenue share recorded per booking", "按预订记录分成结算", "예약별로 기록되는 수익 배분 수령"],
    ],
  },
];

const tiers: { role: "renter" | "host" | "partner"; levels: [tier: string, rule: Copy][] }[] = [
  {
    role: "renter",
    levels: [
      ["guest", ["Browse machines and request bookings.", "可浏览机型并提交预订申请。", "Mac 구성을 살펴보고 예약을 요청할 수 있습니다."]],
      ["verified", ["Identity verified. Can pay and take delivery.", "已完成身份认证，可付款并接收交付。", "본인 인증 완료. 결제하고 인도받을 수 있습니다."]],
      ["enterprise", ["Company verified, with invoicing and terms agreed in a contract.", "已完成企业认证，开票与条款以合同约定。", "기업 인증 완료. 청구와 약관은 계약으로 정합니다."]],
    ],
  },
  {
    role: "host",
    levels: [
      ["new_host", ["Profile created. Listings wait for verification.", "已建立资料，上架需等待认证。", "프로필 생성 완료. 등록은 인증을 기다립니다."]],
      ["verified_host", ["Identity and site checked. Listings can be approved.", "身份与机房已核验，上架可通过审核。", "본인과 현장 확인 완료. 등록이 승인될 수 있습니다."]],
      ["superhost", ["Assessed on delivery rating, response time, and cancellation rate. Thresholds are set in the host agreement.", "按交付评分、响应时效与取消率评定，具体门槛以房东协议为准。", "인도 평점, 응답 시간, 취소율로 평가합니다. 기준은 호스트 계약으로 정합니다."]],
    ],
  },
  {
    role: "partner",
    levels: [
      ["certified_partner", ["Reviewed by staff. Can join deliveries and receive a share.", "经员工审核，可参与交付并获得分成。", "직원 심사 완료. 인도에 참여하고 수익을 배분받을 수 있습니다."]],
      ["strategic_partner", ["By agreement, for joint regional planning and delivery.", "经协议确定，面向区域联合规划与交付。", "협약에 따라 리전 공동 계획과 인도를 수행합니다."]],
    ],
  },
];

const terms: [name: Copy, rule: Copy, tag: Copy][] = [
  [["Platform service fee", "平台服务费", "플랫폼 서비스 수수료"], ["Charged on each booking and deducted before the host payout. Demo value: 10% of rent.", "按每笔预订收取，在房东收款前扣除。演示值：租金的 10%。", "예약마다 부과되며 호스트 정산 전에 차감됩니다. 데모 값: 임대료의 10%."], demoData],
  [["Deposit or pre-authorization", "押金 / 预授权", "보증금 또는 사전 승인"], ["A hold placed at payment and released after return or cancellation. Demo value: one month of rent.", "付款时冻结，归还或取消后释放。演示值：一个月租金。", "결제 시 보류되고 반납 또는 취소 후 해제됩니다. 데모 값: 한 달 임대료."], demoData],
  [["Settlement cycle", "结算周期", "정산 주기"], ["Host payouts and partner shares are recorded at delivery. Demo value: due 7 days after delivery.", "房东收款与伙伴分成在交付时记账。演示值：交付后 7 天到期。", "호스트 정산금과 파트너 배분은 인도 시 기록됩니다. 데모 값: 인도 7일 후 지급 예정."], demoData],
  [["Partner share", "伙伴分成", "파트너 수익 배분"], ["Paid from the platform service fee, so the renter and host amounts stay the same. Demo value: 5% of rent.", "从平台服务费中支付，不改变租房客与房东的金额。演示值：租金的 5%。", "플랫폼 수수료에서 지급되므로 렌터와 호스트 금액은 변하지 않습니다. 데모 값: 임대료의 5%."], demoData],
  [["Cancellation policy", "取消政策", "취소 정책"], ["Before delivery, the renter, the host, or staff can cancel and the hold is released. Notice periods and cancellation fees are not confirmed.", "交付前，租房客、房东或员工均可取消并释放预授权。通知期限与取消费用尚未确认。", "인도 전에는 렌터, 호스트 또는 직원이 취소할 수 있으며 보류가 해제됩니다. 통지 기간과 취소 수수료는 확정되지 않았습니다."], contract],
  [["Delivery guarantee", "交付保障", "인도 보장"], ["A booking counts as delivered only after staff confirm the handover. Remedies for a failed or late delivery are not confirmed.", "员工确认交接后才视为已交付。交付失败或延迟的补救措施尚未确认。", "직원이 인수인계를 확인해야 인도 완료로 처리됩니다. 인도 실패나 지연에 대한 구제 조치는 확정되지 않았습니다."], contract],
  [["Dispute handling", "争议处理", "분쟁 처리"], ["Raise a dispute with staff, who review the audit record of the booking. Decisions follow the dispute clause of the contract.", "向员工提出争议，由员工依据预订的审计记录核查，并按合同争议条款处理。", "직원에게 분쟁을 제기하면 예약 감사 기록을 검토합니다. 결정은 계약의 분쟁 조항을 따릅니다."], contract],
];

const steps: Copy[] = [
  ["Email us with your role, company, and region.", "发邮件告知角色、公司与地区。", "역할, 회사, 리전을 이메일로 알려주세요."],
  ["Complete identity verification. Hosts also pass a site and machine check.", "完成身份认证；房东还需通过机房与机器核验。", "본인 인증을 완료합니다. 호스트는 현장과 Mac 확인도 거칩니다."],
  ["Sign the agreement that sets rates, deposit, and settlement.", "签署约定费率、押金与结算的协议。", "수수료, 보증금, 정산을 정하는 계약을 체결합니다."],
  ["Hosts list machines for review. Renters book an approved listing.", "房东提交上架审核；租房客预订已通过审核的机器。", "호스트는 Mac을 등록해 심사받고, 렌터는 승인된 Mac을 예약합니다."],
  ["Staff confirm delivery. Renter and host review each other.", "员工确认交付，租房客与房东互相评价。", "직원이 인도를 확인하고 렌터와 호스트가 서로 평가합니다."],
  ["Payouts and partner shares settle on the agreed cycle.", "按约定周期结算房东收款与伙伴分成。", "합의한 주기에 따라 정산금과 파트너 배분을 정산합니다."],
];

const rules: [Copy, Copy][] = [
  [["Two-way reviews", "双向评价", "양방향 평가"], ["After delivery, renter and host each give a rating from 1 to 5. Both reviews are published together, so neither side can react to the other.", "交付后，租房客与房东各自给出 1–5 分评价。双方评价同时公开，避免互相影响。", "인도 후 렌터와 호스트가 각각 1~5점으로 평가합니다. 두 평가는 동시에 공개되어 서로 영향을 주지 않습니다."]],
  [["Identity verification", "身份认证", "본인 인증"], ["A renter pays only after verification. A listing is approved only for a verified host. Only a certified partner can receive a share.", "租房客认证后才能付款；仅认证房东的上架可通过审核；仅认证伙伴可获得分成。", "렌터는 인증 후에만 결제할 수 있습니다. 인증된 호스트의 등록만 승인되며, 인증 파트너만 수익을 배분받습니다."]],
  [["Permission isolation", "权限隔离", "권한 분리"], ["Each member sees only their own listings, bookings, and settlement records. Purchasing API keys cannot perform membership actions.", "每位成员只能看到自己的上架、预订与结算记录。采购 API 密钥不能执行会员操作。", "각 멤버는 자신의 등록, 예약, 정산 기록만 볼 수 있습니다. 구매 API 키로는 멤버십 작업을 할 수 없습니다."]],
  [["Risk control", "风控", "리스크 관리"], ["Staff can reject a listing or cancel a booking before delivery. Staff actions are written to the audit log.", "员工可驳回上架，或在交付前取消预订。员工操作均写入审计日志。", "직원은 등록을 반려하거나 인도 전 예약을 취소할 수 있습니다. 직원의 작업은 감사 로그에 기록됩니다."]],
];

const questions: [Copy, Copy][] = [
  [["Can I sign up today?", "现在可以注册吗？", "지금 가입할 수 있나요?"], ["Not by self-service. Membership is in design; email the team and we will confirm whether your role and region fit the pilot.", "暂不支持自助注册。会员体系仍在设计中，请邮件联系团队，我们会确认你的角色与地区是否适合试点。", "셀프 가입은 아직 지원하지 않습니다. 멤버십은 설계 단계이며, 이메일로 문의하시면 역할과 리전이 파일럿에 맞는지 확인해 드립니다."]],
  [["Are the fees on this page final?", "页面上的费用是最终条款吗？", "이 페이지의 수수료는 확정된 것인가요?"], ["No. Every rate, deposit, and settlement cycle marked as demo data is a placeholder from the local demo. Your signed contract sets the terms.", "不是。凡标注为演示数据的费率、押金与结算周期，都是本地演示使用的占位值，实际条款以签署的合同为准。", "아닙니다. 데모 데이터로 표시된 수수료, 보증금, 정산 주기는 로컬 데모의 임시 값이며 실제 조건은 서명한 계약서를 따릅니다."]],
  [["How does a host become a Superhost?", "房东如何成为超级房东？", "호스트는 어떻게 슈퍼호스트가 되나요?"], ["Staff assess delivery rating, response time, and cancellation rate. The thresholds are not published yet and will be set in the host agreement.", "由员工按交付评分、响应时效与取消率评定。具体门槛尚未公布，将在房东协议中约定。", "직원이 인도 평점, 응답 시간, 취소율을 평가합니다. 기준은 아직 공개되지 않았으며 호스트 계약에서 정합니다."]],
  [["Can I apply to be Staff?", "可以申请成为员工吗？", "직원으로 신청할 수 있나요?"], ["No. Staff is an internal permission for remotemac.ai employees.", "不可以。员工是 remotemac.ai 内部权限，不对外招募。", "아니요. 직원은 remotemac.ai 임직원의 내부 권한입니다."]],
  [["Can hosts list machines in Malaysia, Singapore, Vietnam, or the UAE?", "房东可以在马来西亚、新加坡、越南或阿联酋上架吗？", "말레이시아, 싱가포르, 베트남, 아랍에미리트에서 등록할 수 있나요?"], ["These regions are planned and their site acceptance is not complete. Tell us what you can supply and we will include it in the regional review.", "这些地区处于规划中，尚未完成实地验收。请告知你可提供的资源，我们会纳入地区评估。", "이 리전들은 계획 단계이며 현장 검수가 끝나지 않았습니다. 제공 가능한 자원을 알려주시면 리전 검토에 반영하겠습니다."]],
  [["What happens if a delivery goes wrong?", "交付出现问题怎么办？", "인도에 문제가 생기면 어떻게 하나요?"], ["Contact staff. They review the booking record, and refunds or other remedies follow your contract.", "请联系员工。员工会核查预订记录，退款或其他补救按合同处理。", "직원에게 문의하세요. 예약 기록을 검토하며 환불 등 구제 조치는 계약을 따릅니다."]],
];

export function Membership() {
  const { t } = useCopy();
  const localPilot = usePilotEnabled();
  return (
    <ContentPage
      title={["One membership, four roles.", "一个会员体系，四类角色。", "하나의 멤버십, 네 가지 역할."]}
      intro={["Hosts supply Macs and rack space, renters book and pay, partners help deliver, and our staff review each listing and handover.", "房东提供机器与机房资源，租房客预订并付款，合作伙伴参与交付，平台员工审核每一次上架与交付。", "호스트는 Mac과 랙 공간을 제공하고, 렌터는 예약하고 결제하며, 파트너는 인도를 돕고, 내부 직원이 모든 등록과 인도를 심사합니다."]}
    >
      <p className="rm-note" role="note">{t([
        "Membership is in design and not open for self-service sign-up. Figures marked “Demo data · contract prevails” are placeholders from the local demo, not an offer.",
        "会员体系仍在设计中，暂未开放自助注册。凡标注“演示数据 · 以合同为准”的数字均为本地演示的占位值，不构成要约或承诺。",
        "멤버십은 설계 단계이며 셀프 가입을 지원하지 않습니다. “데모 데이터 · 계약서 우선”으로 표시된 수치는 로컬 데모의 임시 값이며 제안이 아닙니다.",
      ])}</p>

      <section className="rm-section" aria-labelledby="roles">
        <h2 id="roles">{t(["Four roles", "四类角色", "네 가지 역할"])}</h2>
        <div className="rm-four">
          {roles.map(role => <article className="rm-panel" id={role.id} key={role.id}>
            <h3>{t(roleNames[role.id])}</h3>
            <p>{t(role.who)}</p>
            <ul>{role.can.map(item => <li key={item[0]}>{t(item)}</li>)}</ul>
          </article>)}
        </div>
      </section>

      <section className="rm-section" aria-labelledby="tiers">
        <h2 id="tiers">{t(["Member tiers", "会员等级", "멤버 등급"])}</h2>
        <div className="rm-three-cards">
          {tiers.map(group => <article className="rm-panel" key={group.role}>
            <h3>{t(roleNames[group.role])}</h3>
            <dl className="rm-terms">{group.levels.map(([tier, rule]) => <div key={tier}><dt>{t(tierNames[tier])}</dt><dd>{t(rule)}</dd></div>)}</dl>
          </article>)}
        </div>
        <p className="rm-aside">{t(["Staff has no tiers. It is an internal permission and is not recruited through this page.", "内部员工不设等级，属于内部权限，不通过本页招募。", "내부 직원은 등급이 없습니다. 내부 권한이며 이 페이지에서 모집하지 않습니다."])}</p>
      </section>

      <section className="rm-section" aria-labelledby="fees">
        <h2 id="fees">{t(["Fees and settlement", "费用与结算", "수수료 및 정산"])}</h2>
        <dl className="rm-terms rm-panel">
          {terms.map(([name, rule, tag]) => <div key={name[0]}>
            <dt>{t(name)} <span className="rm-tag">{t(tag)}</span></dt>
            <dd>{t(rule)}</dd>
          </div>)}
        </dl>
      </section>

      <section className="rm-section" aria-labelledby="join">
        <h2 id="join">{t(["How to join", "加入流程", "가입 절차"])}</h2>
        <ol className="rm-flow">{steps.map((step, index) => <li key={step[0]}><span>0{index + 1}</span>{t(step)}</li>)}</ol>
      </section>

      <section className="rm-section" aria-labelledby="rules">
        <h2 id="rules">{t(["Reviews and risk rules", "评价与风控规则", "평가 및 리스크 규칙"])}</h2>
        <div className="rm-two">
          {rules.map(([title, body]) => <article className="rm-panel" key={title[0]}><h3>{t(title)}</h3><p>{t(body)}</p></article>)}
        </div>
      </section>

      <section className="rm-section" aria-labelledby="member-faq">
        <h2 id="member-faq">{t(["Membership questions", "会员常见问题", "멤버십 자주 묻는 질문"])}</h2>
        <div className="rm-questions">{questions.map(([question, answer]) => <details key={question[0]}>
          <summary>{t(question)}</summary><p>{t(answer)}</p>
        </details>)}</div>
      </section>

      <div className="rm-actions">
        <a className="rm-button" href={mailto}>{t(["Email us about membership", "邮件咨询会员", "멤버십 이메일 문의"])}</a>
        {localPilot
          ? <Link className="rm-button rm-secondary" href="/console">{t(["Try the roles in the demo console", "在演示控制台体验四类角色", "데모 콘솔에서 역할 체험"])}</Link>
          : <Link className="rm-button rm-secondary" href="/regions">{t(["See deployment regions", "查看部署地区", "배치 리전 보기"])}</Link>}
      </div>
    </ContentPage>
  );
}
