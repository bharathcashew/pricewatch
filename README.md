# PriceWatch

Finds price drops on things you already bought at **Costco** (30-day price adjustment) and **Target** (14-day Price Match Guarantee), and tells you what to say at the counter.

A Vercel rework of [awsdataarchitect/costco-price-match](https://github.com/awsdataarchitect/costco-price-match), with three changes:

1. **Receipts come from TCRD instead of PDFs.** [TechStud's Costco Receipt Downloader](https://techstud.github.io/TCRDD/Downloader) exports your in-warehouse receipts as JSON straight from costco.com, with exact item numbers and every `TPD/…` instant-savings line. No OCR, no guessing at "CKN/VEG DUMP".
2. **US deal sources.** The original scraped Canadian sites. This reads costco.com's own savings pages (Warehouse Savings, Hot Buys, Weekly Warehouse Insider), which list item numbers, so most matches are exact.
3. **Target support.** Paste an order email or upload a receipt; AI extracts the items, and the scan checks each TCIN's current Target.com price.

## How a purchase gets flagged

| Signal | Confidence |
|---|---|
| A later receipt of yours shows the same Costco item number cheaper, within 30 days | confirmed |
| A costco.com savings page lists that exact item number with savings during your window | likely |
| Target.com's current price for the TCIN is lower, within 14 days | likely |
| AI thinks a deal without an item number is the same product | check |

Instant savings you already received at checkout are listed separately so you can see what Costco applied automatically.

## Stack

- Next.js 16 on Vercel (Fluid compute)
- Vercel Blob (private) for storage: receipts, purchases, deals, last report
- Vercel AI Gateway (`google/gemini-2.5-flash` by default) for Target receipt extraction and fuzzy name matching
- Vercel Cron: Friday 9 PM Pacific (`0 5 * * 6` UTC), production only
- Resend for the weekly email (optional)

## Environment variables

| Name | Required | Notes |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | yes on Vercel | Added automatically when you connect a Blob store |
| `APP_PASSWORD` | recommended | Single-user sign-in |
| `CRON_SECRET` | for cron | Any random string; Vercel sends it to the cron route |
| `RESEND_API_KEY`, `REPORT_EMAIL` | for email | `REPORT_FROM` optional; defaults to Resend's test sender |
| `TARGET_STORE_ID` | optional | Check your store's price instead of online pricing |
| `AI_MODEL` | optional | Any AI Gateway model id |
| `COSTCO_WINDOW_DAYS`, `TARGET_WINDOW_DAYS` | optional | Default 30 and 14 |

Locally, without a Blob token, data is written to `./.data/`. AI calls need `AI_GATEWAY_API_KEY` locally (or `vercel env pull` for OIDC).

## Caveats

- Costco's site usually blocks server-side requests, so the scan's automatic deal refresh may report "blocked". Pasting the page text on the Deals tab is the dependable path; it takes a few seconds and doesn't need a sign-in.
- Target prices come from Redsky, the unofficial JSON API behind target.com. It isn't a supported public API, the key rotates, and Target may block cloud IPs. If lookups fail, findings for Target will be missing and the report says so.
- Costco and Target decide adjustments at the counter. Treat findings as leads, bring the receipt, and check the shelf price.

## Develop

```bash
npm install
npm test        # parser + matcher unit tests
npm run dev
```
