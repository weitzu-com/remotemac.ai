import type { Metadata } from "next";
import { MarketingSection } from "@/components/marketing";

export const metadata: Metadata = { title: "Security and privacy", alternates: { canonical: "/security" } };

export default function Page() {
  return <MarketingSection section="security" />;
}
