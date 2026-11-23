import type { Metadata } from "next";
import { ApiGuide } from "@/components/marketing";

export const metadata: Metadata = { title: "Purchasing API", alternates: { canonical: "/docs" } };

export default function Page() {
  return <ApiGuide />;
}
