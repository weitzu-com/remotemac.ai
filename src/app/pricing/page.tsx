import type { Metadata } from "next";
import { Pricing } from "@/components/marketing";

export const metadata: Metadata = { title: "Machines and pricing", alternates: { canonical: "/pricing" } };

export default function Page() {
  return <Pricing />;
}
