import type { Metadata } from "next";
import { MarketingSection } from "@/components/marketing";

export const metadata: Metadata = { title: "Regions", alternates: { canonical: "/regions" } };

export default function Page() {
  return <MarketingSection section="regions" />;
}
