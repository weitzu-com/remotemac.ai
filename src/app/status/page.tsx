import type { Metadata } from "next";
import { Status } from "@/components/marketing";

export const metadata: Metadata = { title: "Status", alternates: { canonical: "/status" } };

export default function Page() {
  return <Status />;
}
