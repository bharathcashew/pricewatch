/**
 * Looks up Target's current price for a product (TCIN) through Redsky,
 * the JSON API that target.com itself calls. There's no public key program,
 * so we use the key embedded in target.com's own pages. It rotates now and
 * then; if a lookup fails we re-read it from target.com and retry once.
 */

const FALLBACK_KEY = "9f36aeafbe60771e321a7cc95a78140772ab3e96";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

let cachedKey: string | undefined = process.env.TARGET_REDSKY_KEY || undefined;

async function discoverKey(): Promise<string | undefined> {
  try {
    const res = await fetch("https://www.target.com/", { headers: { "user-agent": UA } });
    const html = await res.text();
    const m = html.match(/"apiKey"\s*:\s*"([a-f0-9]{40})"/) ?? html.match(/key=([a-f0-9]{40})/);
    return m?.[1];
  } catch {
    return undefined;
  }
}

export interface TargetPrice {
  tcin: string;
  title?: string;
  currentPrice?: number;
  regularPrice?: number;
  formatted?: string;
  url?: string;
}

function buildUrl(key: string, tcin: string) {
  const params = new URLSearchParams({
    key,
    tcin,
    is_bot: "false",
    pricing_store_id: process.env.TARGET_STORE_ID || "3991",
    store_id: process.env.TARGET_STORE_ID || "3991",
    channel: "WEB",
    page: `/p/A-${tcin}`,
    visitor_id: "0".repeat(32),
  });
  return `https://redsky.target.com/redsky_aggregations/v1/web/pdp_client_v1?${params}`;
}

function parse(tcin: string, json: unknown): TargetPrice {
  const product = (json as { data?: { product?: Record<string, unknown> } })?.data?.product ?? {};
  const price = (product.price ?? {}) as Record<string, unknown>;
  const item = (product.item ?? {}) as Record<string, unknown>;
  const desc = (item.product_description ?? {}) as Record<string, unknown>;
  const enrichment = (item.enrichment ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : undefined);
  return {
    tcin,
    title: typeof desc.title === "string" ? desc.title.replace(/&#\d+;/g, "") : undefined,
    currentPrice: n(price.current_retail) ?? n(price.current_retail_min),
    regularPrice: n(price.reg_retail) ?? n(price.reg_retail_min),
    formatted: typeof price.formatted_current_price === "string" ? price.formatted_current_price : undefined,
    url: typeof enrichment.buy_url === "string" ? enrichment.buy_url : `https://www.target.com/p/-/A-${tcin}`,
  };
}

export async function getTargetPrice(tcin: string): Promise<TargetPrice> {
  const attempt = async (key: string) => {
    const res = await fetch(buildUrl(key, tcin), {
      headers: { "user-agent": UA, accept: "application/json", origin: "https://www.target.com" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Redsky ${res.status}`);
    return parse(tcin, await res.json());
  };

  try {
    return await attempt(cachedKey ?? FALLBACK_KEY);
  } catch (err) {
    const fresh = await discoverKey();
    if (!fresh || fresh === cachedKey) throw err;
    cachedKey = fresh;
    return attempt(fresh);
  }
}

/** Pulls a TCIN out of a Target URL like https://www.target.com/p/some-thing/-/A-12345678 */
export function tcinFromUrl(input: string): string | undefined {
  const m = input.match(/A-(\d{6,10})/) ?? input.match(/^\s*(\d{6,10})\s*$/);
  return m?.[1];
}
