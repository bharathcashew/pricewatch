import { parseCostcoDealsText } from "./deals-text";
import type { Deal } from "../types";

/**
 * Pages on costco.com that list current member savings with item numbers.
 * Costco's bot protection often blocks server-side requests, so the reliable path
 * is pasting the page text into the app (see the Deals tab). This server-side
 * attempt runs on each scan and simply reports when it's blocked.
 */
export function sourceLabel(url: string): string {
  if (/hot-buys/i.test(url)) return "costco.com Hot Buys";
  if (/insider/i.test(url)) return "costco.com Weekly Insider";
  return "costco.com Warehouse Savings";
}

export const COSTCO_PAGES = [
  "https://www.costco.com/warehouse-savings.html",
  "https://www.costco.com/warehouse-hot-buys.html",
].map((url) => ({ url, source: sourceLabel(url) }));

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/span|\/a)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&nbsp;/g, " ");
}

export async function fetchCostcoDeals(): Promise<{ deals: Deal[]; log: string[] }> {
  const deals: Deal[] = [];
  const log: string[] = [];
  for (const page of COSTCO_PAGES) {
    try {
      const res = await fetch(page.url, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          accept: "text/html",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        log.push(`${page.source}: blocked (HTTP ${res.status}). Paste the page text on the Deals tab instead.`);
        continue;
      }
      const found = parseCostcoDealsText(htmlToText(await res.text()), { source: page.source, link: page.url });
      deals.push(...found);
      log.push(`${page.source}: ${found.length} deals`);
    } catch (e) {
      log.push(`${page.source}: failed (${(e as Error).message}). Paste the page text on the Deals tab instead.`);
    }
  }
  return { deals, log };
}

/** Replace deals from the same source, drop expired ones. */
export function mergeDeals(existing: Deal[], incoming: Deal[], today: string): Deal[] {
  const sources = new Set(incoming.map((d) => d.source));
  const kept = existing.filter((d) => !sources.has(d.source));
  const map = new Map([...kept, ...incoming].map((d) => [d.id, d]));
  return [...map.values()].filter((d) => !d.validTo || d.validTo >= today);
}
