import type { Metadata, Viewport } from "next";
import { site } from "@/lib/site";
import { GoogleAnalytics } from "@/components/google-analytics";
import { pilotOrigin } from "@/lib/pilot";
import { SiteShell } from "@/components/site-shell";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: site.title, template: "%s · remotemac.ai" },
  description: site.description,
  applicationName: site.name,
  authors: [{ name: site.operator, url: site.url }],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: site.url,
    siteName: site.name,
    title: site.title,
    description: site.description,
  },
  twitter: {
    card: "summary_large_image",
    title: site.title,
    description: site.description,
  },
  category: "technology",
};

export const viewport: Viewport = {
  themeColor: "#f7f8f7",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <SiteShell>{children}</SiteShell>
        {!pilotOrigin && <GoogleAnalytics />}
      </body>
    </html>
  );
}
