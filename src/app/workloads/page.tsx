import type { Metadata } from "next";
import { MarketingSection } from "@/components/marketing";

export const metadata: Metadata = { title: "Developer workloads", alternates: { canonical: "/workloads" } };

export default function Page() {
  return <MarketingSection section="workloads" />;
}
