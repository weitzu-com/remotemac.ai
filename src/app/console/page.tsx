import type { Metadata } from "next";
import { Console } from "@/components/pilot-console";

export const metadata: Metadata = { title: "Pilot console", robots: { index: false, follow: false } };

export default function Page() {
  return <Console />;
}
