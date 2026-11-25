# remotemac.ai

Marketing site for dedicated Apple Silicon Mac mini rental, operated by remotemac.ai.
It lists six planned regions (US, South Korea, Malaysia, Singapore, Vietnam, UAE) and
a membership page for hosts, renters, staff, and partners.

## Local

```bash
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
npm run build
```

The production build exports the complete site to `out/`. No Node.js server is
required on the hosting account. `npm start` is not used for static hosting.
Build from a Git checkout: the sitemap's `lastmod` uses the latest commit timestamp.
The existing Google fonts are downloaded at build time and served locally afterwards.

## Deploy on Hostinger

Production domain: [https://www.remotemac.ai](https://www.remotemac.ai).

To produce a verified upload archive with its SHA-256, use a new release filename
and run the following from this directory. The packager checks the route files,
the 404 page, and the Apache rules, and rejects a build with a local demo URL.

```bash
env -u NEXT_PUBLIC_PILOT_API_ORIGIN npm run build -- --webpack
python3 scripts/package-hostinger.py ../deploy-artifacts/remotemac-YYYYMMDD-release.zip
```

1. Run `npm ci`, `npm run lint`, and `npm run build` from the Git checkout.
2. Upload the **contents** of `out/` to the selected website's document root,
   including the hidden `.htaccess` file. Do not upload source, `.env` files,
   `node_modules`, or a parent `out/` directory.
3. Verify the copy using a Hostinger preview host or `curl --resolve` before DNS
   changes. Check the page, CSS/JS/fonts, mobile menu, email links, GA4, robots,
   sitemap, share image, Apple icon, and a nonexistent URL (must return 404).
4. Provision valid HTTPS for both `remotemac.ai` and `www.remotemac.ai`. The
   included Apache/LiteSpeed `.htaccess` redirects production hosts to HTTPS
   `www`, sets a custom 404, and gives immutable caching only to Next static assets.
   Preview hosts are not redirected. Verify these rules on the actual host.
5. Export the Cloudflare DNS zone, then change only the website A/CNAME records
   to the exact targets supplied by Hostinger (also check AAAA). Keep Cloudflare
   nameservers and DNS-only mode. Preserve all MX and TXT records, including
   Google SPF, DKIM, and verification records.
6. Verify public HTTPS, redirects, content, assets, caching and 404 after cutover.
   Record the target website, source SHA, artifact checksum, deployment time,
   DNS snapshot and validation results. Retain the previous Hostinger files
   before any subsequent overwrite.

No environment variables are required. GA4 defaults to `G-4VHD9PYCJV`;
`NEXT_PUBLIC_GA_MEASUREMENT_ID` can override it at **build time**.

## Enterprise procurement pilot

The [pilot runbook](docs/pilot-and-release.md) covers the local buyer, agent and
operator workflow, as well as production acceptance and AI content review.
For the public static build, leave `NEXT_PUBLIC_PILOT_API_ORIGIN` unset.

## Migration status and rollback

The static release has been uploaded to the `remotemac.ai` site on Hostinger.
Its [Hostinger preview](https://grateful-mediumslateblue-bee-62.hostingersite.com/)
served the homepage, pricing, regions, and API docs over HTTPS and returned 404
for a missing path. Custom-domain DNS and HTTPS are verified separately.

From this directory, run these read-only checks before and after the DNS cutover:

```bash
python3 scripts/verify-hostinger.py staged --archive-name remotemac-20261123-pilot.zip
python3 scripts/verify-hostinger.py live
```

The live check tests both authoritative nameservers, the HTTPS redirect from the
apex, the release pages on the www host, and the site's 404 response. The
[Grok Bot instructions](../deploy-artifacts/remotemac-grok-dns.md) specify the
two DNS records to update and their rollback values.

Keep Vercel available for at least seven days after a successful cutover.
If HTTPS or key pages/assets fail, restore the previous website DNS records:
apex A `76.76.21.21`, `www` CNAME `cname.vercel-dns.com`, both DNS-only
(confirm against the fresh pre-cutover snapshot). Do not alter email records.

The initial migration does not configure automatic deployments. Future changes
must rebuild and upload `out/`; pushing Git alone does not update Hostinger.
