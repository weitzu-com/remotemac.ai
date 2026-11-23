import type { Metadata } from "next";
import { HomeMarketing } from "@/components/marketing";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return <HomeMarketing />;
}
