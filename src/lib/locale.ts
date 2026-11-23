import type { Locale } from "./pilot";

export type Copy = [english: string, chinese: string, korean: string];

export const locales: Locale[] = ["en", "zh-CN", "ko"];

export function tr(locale: Locale, copy: Copy) {
  return copy[locales.indexOf(locale)];
}

export const regionNames = {
  us: ["United States", "美国", "미국"],
  kr: ["South Korea", "韩国", "대한민국"],
} satisfies Record<string, Copy>;

export const roleNames = {
  buyer: ["Buyer", "采购人", "구매 담당자"],
  viewer: ["Viewer", "只读成员", "조회 담당자"],
  operator: ["Operator", "运营人员", "운영 담당자"],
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
