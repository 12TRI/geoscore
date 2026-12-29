# GeoScore — SEO & AI Visibility Audit Tool

<p align="center">
  <a href="https://geoscoreapp.pages.dev">
    <img src="https://geoscoreapp.pages.dev/og-image.svg" alt="GeoScore — Free SEO & AI Visibility Audit" width="100%"/>
  </a>
</p>

A free, open-source SEO and AI-visibility audit tool that analyses any website in under 60 seconds. Built entirely on **Cloudflare's free tier** (Workers, Pages, D1, KV, Vectorize, Workers AI).

**Upstream demo → [geoscoreapp.pages.dev](https://geoscoreapp.pages.dev)**

**Upstream example → [stripe.com audit](https://geoscoreapp.pages.dev/?d=stripe.com)**

---

## What it audits

| Category | What's checked |
|---|---|
| **Technical SEO** | Crawlability, canonical, hreflang, sitemap, robots.txt, security headers, page weight, render-blocking scripts |
| **On-Page SEO** | Title, meta description, headings, internal links, PageSpeed / Core Web Vitals (mobile + desktop) |
| **Schema Markup** | JSON-LD detection, coverage gaps, e-commerce schema audit |
| **Content Quality** | Word count, readability (Flesch), keyword density, FAQ detection |
| **Off-Page SEO** | Backlink signals, social profile detection, SPF/DMARC/DKIM email security |
| **Domain Authority** | Domain age, Wikipedia/Wikidata presence, backlink sample |
| **AI Visibility (GEO)** | Citation prediction — simulates whether ChatGPT/Claude/Perplexity would cite your site for relevant queries |
| **Keywords** | Opportunity keywords by intent (informational, commercial, transactional) with geo-potential flags |
| **Accessibility** | WCAG 2.1 A/AA checks — alt text, labels, skip links, landmarks, heading hierarchy |
| **Security Audit** | CSP, HSTS, X-Frame-Options, referrer policy, SSL certificate validity |
| **Site Intelligence** | IP, hosting org, CDN, DNS, MX, carbon footprint estimate |
| **Redirect Chain** | Hop count, HTTPS redirect, www/non-www normalisation |

**Computed cards** (assembled from module data):
- SERP snippet preview & character-count warnings
- Social share card (OG/Twitter) with completeness audit
- E-E-A-T scorecard
- Technology stack (Wappalyzer-style)
- Readability score
- Font performance
- DNS & network
- AI Content Insights (business context, trust scores, freshness, opportunities)
- llms.txt generator

---

## Architecture

```
Browser ── HTML, CSS, REST + SSE ── Cloudflare Worker (geoscore)
                                   ├── Static Assets (frontend/*)
                                   ├── API router (src/index.ts)
                                   ├── D1 (SQLite)
                                   ├── KV (cache + rate limits)
                                   ├── Vectorize (384 dimensions)
                                   └── Workers AI
```

Each audit module runs in parallel. Results stream back to the browser via **Server-Sent Events** so the UI fills in card by card as checks complete.

---

## Deploy this checkout to Cloudflare

This checkout serves the frontend and API from **one Cloudflare Worker**, with production-built Tailwind CSS. No separate Pages project or API URL edit is needed. Canonical URLs, social metadata, robots.txt, sitemap.xml, report links, and embeds use the deployed origin automatically.

1. Install dependencies with `npm ci` and authenticate with `npx wrangler login`.
2. Run `npm run db:create`, then add the returned `database_id` to the `DB` entry in `wrangler.toml`. Run `npm run db:migrate` before the first deployment. Alternatively, Wrangler can provision D1 on the first deployment when its ID is omitted; apply migrations immediately afterward.
3. Run `npm run vectorize:create` to create the 384-dimensional index used by BGE Small. KV namespaces are automatically provisioned during deployment when their IDs are omitted. To reuse existing resources, enter their IDs in `wrangler.toml`.
4. Set a real contact identity in `NOMINATIM_USER_AGENT`. For optional email alerts, set `SITE_URL` to your deployed origin, `ALERT_FROM_EMAIL` to a Resend-verified sender, and the `RESEND_API_KEY` secret. Other optional secrets are `PAGESPEED_API_KEY`, `GOOGLE_API_KEY`, `OPENPAGERANK_KEY`, and `GROQ_API_KEY`; use `npx wrangler secret put NAME`.
5. Run `npm run deploy:dry` to type-check and bundle without publishing. Run `npm run deploy` when ready to publish the Worker and assets.

For local development, run `npm run db:migrate:local` followed by `npm run dev`. This serves both frontend and API at the address printed by Wrangler. AI and Vectorize are remote-only services and are unavailable in the fully local preview; `npm run dev:remote` enables remote bindings and may consume your account's quotas. Local D1 and KV data remain separate from production.

Run `npm test` for a deploy dry run and the Cloudflare routing, SSE, metadata, and regression tests.

The active `wrangler.toml` is tracked and contains no inherited account resource IDs or secrets. Wrangler may write newly provisioned resource IDs back to it; these are identifiers, not credentials. Never commit API keys or OAuth tokens.

## Prerequisites

- [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier is enough)
- [Node.js](https://nodejs.org/) 22+ (for Wrangler CLI)
- [Git](https://git-scm.com/)

---

## Optional features

### Email alerts (weekly score monitoring)

The tool has a built-in monitoring system that re-audits subscribed domains weekly and emails if the score changes ≥5 points. It uses [Resend](https://resend.com) (free tier: 3,000 emails/month).

1. Sign up at [resend.com](https://resend.com) and get an API key
2. Add it as a secret (never put it in `wrangler.toml`):

```bash
npx wrangler secret put RESEND_API_KEY
```

### SearXNG (fallback search)

For keyword research, the tool optionally calls a [SearXNG](https://searxng.org/) instance. Set the URL in `wrangler.toml`:

```toml
SEARXNG_URL = "https://your-searxng-instance.com"
```

Leave it empty to skip (keyword module uses Workers AI fallback instead).

---

## Environment variables reference

| Variable | Required | Description |
|---|---|---|
| `NOMINATIM_USER_AGENT` | Yes | Your app name + contact email for OpenStreetMap geocoding API |
| `SEARXNG_URL` | No | URL of a SearXNG search instance |
| `DAILY_BROWSER_BUDGET_SECONDS` | No | Max seconds/day for browser-based checks (default: 540) |
| `RESEND_API_KEY` | No | Resend API key for weekly monitoring alert emails |

---

## Project structure

```
geoscore/
├── frontend/               # Static site (Workers Static Assets)
│   ├── index.html          # Single-page app shell
│   ├── app.js              # All UI logic (~3 700 lines)
│   ├── print.css           # Print stylesheet
│   ├── _headers            # Cloudflare static asset HTTP headers
│   └── _redirects          # No external API proxy
│
├── src/
│   ├── index.ts            # Worker entry point & router
│   ├── lib/
│   │   ├── bot-detection.ts  # WAF/CAPTCHA page detection
│   │   ├── cache.ts          # KV audit caching
│   │   ├── http.ts           # Fetch with timeout helper
│   │   ├── llm.ts            # Workers AI wrapper
│   │   ├── rate-limit.ts     # Per-IP rate limiting via KV
│   │   ├── sse.ts            # Server-Sent Events helpers
│   │   └── types.ts          # Shared TypeScript types (Env, etc.)
│   │
│   ├── modules/            # One file per audit module
│   │   ├── accessibility.ts
│   │   ├── ai_content_insights.ts
│   │   ├── authority.ts
│   │   ├── content_quality.ts
│   │   ├── crux.ts           # Chrome UX Report (CrUX) API
│   │   ├── domain_intel.ts
│   │   ├── geo_predicted.ts  # AI citation prediction
│   │   ├── keywords.ts
│   │   ├── off_page_seo.ts
│   │   ├── on_page_seo.ts
│   │   ├── recommendations.ts
│   │   ├── redirect_chain.ts
│   │   ├── resolver.ts
│   │   ├── schema_audit.ts
│   │   ├── security_audit.ts
│   │   ├── site_intel.ts
│   │   ├── ssl_cert.ts
│   │   └── technical_seo.ts
│   │
│   ├── prompts/            # AI prompt templates
│   │
│   └── routes/             # HTTP route handlers
│       ├── audit.ts        # Main audit orchestrator (SSE streaming)
│       ├── businesses.ts
│       ├── chat.ts         # AI chat about audit results
│       ├── feedback.ts     # User corrections + learning
│       ├── fix.ts          # AI-generated fix guides
│       ├── history.ts      # Score history per domain
│       ├── llms_gen.ts     # llms.txt generator
│       └── search.ts       # Domain search
│
├── migrations/             # D1 SQL schema migrations
│   ├── 0001_init.sql
│   ├── 0002_seed_uae.sql
│   └── 0003_learning.sql
│
├── wrangler.toml.example   # Config template (copy → wrangler.toml)
├── tsconfig.json
└── package.json
```

---

## Cloudflare free tier limits

This project is designed to run comfortably within Cloudflare's free tier:

| Resource | Free limit | Typical usage |
|---|---|---|
| Workers requests | 100,000/day | ~1 request per audit |
| Workers CPU time | 10ms per request | Each module is async I/O, minimal CPU |
| D1 reads | 5M/day | ~50 reads per audit |
| D1 writes | 100K/day | ~5 writes per audit |
| KV reads | 100K/day | 1–2 reads per audit (cache check) |
| KV writes | 1,000/day | 1 write per audit (cache store) |
| Workers AI | ~10K neurons/day | Used for keyword + GEO + AI insights modules |
| Pages builds | 500/month | Bundled with the Worker |

For high-traffic use, the AI modules (geo_predicted, keywords, ai_content_insights) are the first to hit limits. They fall back gracefully when quota is exceeded.

---

## Contributing

Pull requests welcome. Each module is isolated in `src/modules/` — adding a new audit check means creating a new file and wiring it in `src/routes/audit.ts`.

---

## License

MIT — do whatever you want with it. Attribution appreciated but not required.
