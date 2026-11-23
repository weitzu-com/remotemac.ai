export const site = {
  name: "remotemac.ai",
  url: "https://www.remotemac.ai",
  operator: "remotemac.ai",
  email: "hello@remotemac.ai",
  title: "remotemac.ai · Dedicated Mac mini for development teams",
  description:
    "Dedicated Apple silicon Mac mini for macOS development agents, builds, and automated tests. Request an enterprise pilot.",
  waitlistMailto:
    "mailto:hello@remotemac.ai?subject=Enterprise%20Mac%20pilot&body=Company%3A%0ADeveloper%20workload%3A%0APreferred%20region%3A%0AMachine%20count%20and%20timing%3A%0A",
} as const;

export const nav = [
  { href: "/pricing", label: "Machines" },
  { href: "/regions", label: "Regions" },
  { href: "/enterprise", label: "Enterprise" },
  { href: "/docs", label: "Developers" },
] as const;
