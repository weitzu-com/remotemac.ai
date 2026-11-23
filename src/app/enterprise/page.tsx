import type { Metadata } from "next";
import { MarketingSection } from "@/components/marketing";

export const metadata: Metadata = { title: "Enterprise pilot", alternates: { canonical: "/enterprise" } };

export default function Page() {
  return <MarketingSection section="enterprise" />;
}
