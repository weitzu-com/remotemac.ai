import type { Metadata } from "next";
import { Faq } from "@/components/marketing";

export const metadata: Metadata = { title: "Frequently asked questions", alternates: { canonical: "/faq" } };

export default function Page() {
  return <Faq />;
}
