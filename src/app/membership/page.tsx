import type { Metadata } from "next";
import { Membership } from "@/components/membership";

export const metadata: Metadata = {
  title: "Membership",
  description: "How hosts, renters, staff, and partners work together on remotemac.ai: roles, tiers, reviews, and demo fee terms.",
  alternates: { canonical: "/membership" },
};

export default function Page() {
  return <Membership />;
}
