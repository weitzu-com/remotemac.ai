import type { Metadata } from "next";
import { Checkout } from "@/components/pilot-console";

export const metadata: Metadata = { title: "Review and pay", robots: { index: false, follow: false } };

export default function Page() {
  return <Checkout />;
}
