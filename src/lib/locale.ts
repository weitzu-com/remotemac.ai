import { requestQuote, type Locale, type Region, type Role } from "./pilot";

export type Copy = [english: string, chinese: string, korean: string];

export const locales: Locale[] = ["en", "zh-CN", "ko"];

export function tr(locale: Locale, copy: Copy) {
  return copy[locales.indexOf(locale)];
}

export const regionNames = {
  us: ["United States", "美国", "미국"],
  kr: ["South Korea", "韩国", "대한민국"],
  my: ["Malaysia", "马来西亚", "말레이시아"],
  sg: ["Singapore", "新加坡", "싱가포르"],
  vn: ["Vietnam", "越南", "베트남"],
  ae: ["United Arab Emirates", "阿联酋", "아랍에미리트"],
} satisfies Record<Region, Copy>;

export const planned: Copy = ["Planned", "规划中", "계획 중"];
export const requestQuoteCopy: Copy = [...requestQuote];
export const demoData: Copy = ["Demo data · contract prevails", "演示数据 · 以合同为准", "데모 데이터 · 계약서 우선"];

export const roleNames = {
  buyer: ["Buyer", "采购人", "구매 담당자"],
  viewer: ["Viewer", "只读成员", "조회 담당자"],
  operator: ["Operator", "运营人员", "운영 담당자"],
  host: ["Host", "房东", "호스트"],
  renter: ["Renter", "租房客", "렌터"],
  staff: ["Staff", "内部员工", "내부 직원"],
  partner: ["Partner", "合作伙伴", "파트너"],
} satisfies Record<Role, Copy>;

export const tierNames: Record<string, Copy> = {
  guest: ["Guest", "访客", "게스트"],
  verified: ["Verified renter", "认证租房客", "인증 렌터"],
  enterprise: ["Enterprise renter", "企业租房客", "기업 렌터"],
  new_host: ["New host", "新房东", "신규 호스트"],
  verified_host: ["Verified host", "认证房东", "인증 호스트"],
  superhost: ["Superhost", "超级房东", "슈퍼호스트"],
  applicant: ["Applicant", "申请中", "신청 중"],
  certified_partner: ["Certified partner", "认证伙伴", "인증 파트너"],
  strategic_partner: ["Strategic partner", "战略伙伴", "전략 파트너"],
  internal: ["Internal", "内部权限", "내부 권한"],
};

export const listingStatuses = {
  pending_review: ["Awaiting review", "待审核", "심사 대기"],
  approved: ["Approved", "已上架", "승인됨"],
  rejected: ["Rejected", "已驳回", "반려됨"],
} satisfies Record<string, Copy>;

export const bookingStatuses = {
  requested: ["Requested", "已申请", "요청됨"],
  accepted: ["Accepted · awaiting payment", "已接单 · 待付款", "수락됨 · 결제 대기"],
  paid: ["Paid · awaiting delivery", "已付款 · 待交付", "결제 완료 · 인도 대기"],
  delivered: ["Delivered", "已交付", "인도 완료"],
  cancelled: ["Cancelled", "已取消", "취소됨"],
} satisfies Record<string, Copy>;

export const settlementKinds = {
  platform_fee: ["Platform service fee", "平台服务费", "플랫폼 서비스 수수료"],
  host_payout: ["Host payout", "房东收款", "호스트 정산금"],
  partner_share: ["Partner share", "伙伴分成", "파트너 수익 배분"],
} satisfies Record<string, Copy>;

export const depositStatuses = {
  not_held: ["no hold", "未预授权", "보류 없음"],
  held: ["hold placed", "已预授权", "보류 중"],
  released: ["hold released", "已释放", "보류 해제"],
} satisfies Record<string, Copy>;

export const orderStatuses = {
  pending_payment: ["Awaiting payment", "待付款", "결제 대기"],
  paid: ["Paid · Preparing", "已付款 · 准备中", "결제 완료 · 준비 중"],
  delivered: ["Delivered", "已交付", "인도 완료"],
  refunded: ["Refunded", "已退款", "환불 완료"],
  expired: ["Expired", "已过期", "만료"],
  returned: ["Returned", "已回收", "반납 완료"],
} satisfies Record<string, Copy>;


export const machineStatuses = {
  available: ["Available", "可用", "사용 가능"],
  reserved: ["Reserved", "已预留", "예약됨"],
  in_use: ["In use", "使用中", "사용 중"],
  cleaning: ["Awaiting reset", "待重置", "초기화 대기"],
} satisfies Record<string, Copy>;
