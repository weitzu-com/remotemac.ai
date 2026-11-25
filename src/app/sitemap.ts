import type { MetadataRoute } from "next";
import { execFileSync } from "node:child_process";
import { site } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: site.url,
      lastModified: execFileSync("git", ["log", "-1", "--format=%cI"], {
        encoding: "utf8",
      }).trim(),
      changeFrequency: "monthly",
      priority: 1,
    },
    ...["pricing", "regions", "membership", "enterprise", "workloads", "security", "faq", "docs", "status"].map(
      (page) => ({ url: `${site.url}/${page}` }),
    ),
  ];
}
