"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { locales, tr, type Copy } from "@/lib/locale";
import { pilotEnabled, type Locale } from "@/lib/pilot";
import { site } from "@/lib/site";

const LocaleContext = createContext<Locale>("en");
const languageEvent = "remotemac:language";

function subscribe(notify: () => void) {
  window.addEventListener(languageEvent, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(languageEvent, notify);
    window.removeEventListener("storage", notify);
  };
}

function readLocale(): Locale {
  try {
    const locale = localStorage.getItem("remotemac.locale") as Locale | null;
    return locale && locales.includes(locale) ? locale : "en";
  } catch {
    return "en";
  }
}

function setLocale(locale: string) {
  if (locale !== "en" && locale !== "zh-CN" && locale !== "ko") return;
  try {
    localStorage.setItem("remotemac.locale", locale);
    window.dispatchEvent(new Event(languageEvent));
  } catch {
    // Keep the default language if browser storage is disabled.
  }
}

const noServerSubscription = () => () => {};

export function usePilotEnabled() {
  return useSyncExternalStore(noServerSubscription, pilotEnabled, () => false);
}

export function useCopy() {
  const locale = useContext(LocaleContext);
  return { locale, t: (copy: Copy) => tr(locale, copy) };
}

const primaryNav = [
  ["/pricing", ["Machines", "机器", "Mac 구성"]],
  ["/regions", ["Regions", "地区", "리전"]],
  ["/membership", ["Membership", "会员", "멤버십"]],
  ["/enterprise", ["Enterprise", "企业", "기업"]],
  ["/docs", ["Developers", "开发者", "개발자"]],
] satisfies [string, Copy][];

const footerNav = [
  ["/workloads", ["Workloads", "使用场景", "워크로드"]],
  ["/security", ["Security & privacy", "安全与隐私", "보안 및 개인정보"]],
  ["/faq", ["FAQ", "常见问题", "FAQ"]],
  ["/status", ["Status", "服务状态", "상태"]],
] satisfies [string, Copy][];

export function SiteShell({ children }: { children: ReactNode }) {
  const locale = useSyncExternalStore<Locale>(subscribe, readLocale, () => "en");
  const localPilot = usePilotEnabled();
  const t = (copy: Copy) => tr(locale, copy);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  return (
    <LocaleContext.Provider value={locale}>
      <a className="skip-link" href="#main">{t(["Skip to content", "跳到内容", "본문 바로 가기"])}</a>
      <header className="rm-header">
        <div className="rm-wrap rm-bar">
          <Link className="rm-brand" href="/" aria-label={site.name}>
            <span className="rm-brand-mark" aria-hidden="true" />{site.name}
          </Link>
          <nav className="rm-nav" aria-label={t(["Main navigation", "主导航", "주 메뉴"])}>
            {primaryNav.map(([path, name]) => <Link key={path} href={path}>{t(name)}</Link>)}
          </nav>
          <div className="rm-header-actions">
            <select aria-label={t(["Language", "语言", "언어"])} value={locale} onChange={event => setLocale(event.target.value)}>
              <option value="en">EN</option><option value="zh-CN">中文</option><option value="ko">한국어</option>
            </select>
            <Link className="rm-button rm-small" href={localPilot ? "/console" : "/enterprise"}>
              {localPilot ? t(["Console", "控制台", "콘솔"]) : t(["Request pilot", "申请试点", "파일럿 신청"])}
            </Link>
          </div>
        </div>
      </header>
      {children}
      <footer className="rm-footer">
        <div className="rm-wrap rm-footer-inner">
          <div>
            <Link className="rm-brand" href="/"><span className="rm-brand-mark" aria-hidden="true" />{site.name}</Link>
            <p>{t(["Operated by remotemac.ai.", "由 remotemac.ai 运营。", "remotemac.ai가 운영합니다."])}</p>
          </div>
          <nav aria-label={t(["Resources", "资源", "리소스"])}>
            {footerNav.map(([path, name]) => <Link key={path} href={path}>{t(name)}</Link>)}
          </nav>
          <a href={"mailto:" + site.email}>{site.email}</a>
        </div>
      </footer>
    </LocaleContext.Provider>
  );
}
