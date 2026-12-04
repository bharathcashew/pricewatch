import { round2, usDateToISO } from "../dates";
import type { Deal } from "../types";

/**
 * Parses the visible text of Costco.com savings pages
 * (Warehouse Savings, Hot Buys, Weekly Warehouse Insider).
 *
 * Input is whatever you get from select-all + copy on the page, or from
 * `copy(document.body.innerText)` in the browser console. Each product tile
 * reads roughly:
 *
 *   Rao's Homemade Marinara Sauce
 *   Warehouse Only            (or "Warehouse / & / Online", "Online Only")
 *   Rao's Homemade Marinara Sauce
 *   2/31.7 oz
 *   Item 2023427
 *   Limit 6.
 *   $ 9 . 69
 *   After $3.30 OFF
 */

const AVAILABILITY = new Set(["warehouse only", "online only", "warehouse & online"]);

function cleanLines(text: string): string[] {
  const raw = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  // Re-join "Warehouse" "&" "Online" into one availability token.
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "Warehouse" && raw[i + 1] === "&" && raw[i + 2] === "Online") {
      out.push("Warehouse & Online");
      i += 2;
    } else out.push(raw[i]);
  }
  return out;
}

/** Collapse "$ 1 , 399 . 99" style fragments into "$1399.99". */
export function normalizeMoney(s: string): string {
  return s.replace(
    /\$\s*(\d{1,3}(?:\s*,\s*\d{3})*|\d+)(?:\s*\.\s*(\d{2}))?/g,
    (_m, whole: string, cents?: string) => `$${whole.replace(/[\s,]/g, "")}${cents ? `.${cents}` : ""}`,
  );
}

const money = (s: string) => round2(Number(s));

export function parseValidity(text: string): { validFrom?: string; validTo?: string } {
  const m = text.match(/Valid\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s*[-–]\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i);
  if (!m) return {};
  return { validFrom: usDateToISO(m[1]), validTo: usDateToISO(m[2]) };
}

export function parseCostcoDealsText(
  text: string,
  opts: { source?: string; link?: string; capturedAt?: string } = {},
): Deal[] {
  const capturedAt = opts.capturedAt ?? new Date().toISOString();
  const pageValidity = parseValidity(text);
  const lines = cleanLines(text);
  const deals: Deal[] = [];

  // A tile starts where an availability marker sits between two copies of the name.
  const starts: number[] = [];
  for (let i = 1; i < lines.length - 1; i++) {
    if (AVAILABILITY.has(lines[i].toLowerCase()) && lines[i - 1] === lines[i + 1]) starts.push(i - 1);
  }

  for (let s = 0; s < starts.length; s++) {
    const begin = starts[s];
    const end = s + 1 < starts.length ? starts[s + 1] : Math.min(lines.length, begin + 25);
    const name = lines[begin];
    const body = normalizeMoney(lines.slice(begin + 3, end).join(" "));

    // Skip price ranges like "$100 - $1230 OFF" (brand-wide promos).
    if (/\$\d+(?:\.\d{2})?\s*-\s*\$\d+(?:\.\d{2})?\s*OFF/i.test(body)) continue;

    const itemNumbers: string[] = [];
    const itemMatch = body.match(/\bItem\s+((?:\d{4,8}(?:\s*,\s*|\s+)?)+)/i);
    if (itemMatch) itemNumbers.push(...(itemMatch[1].match(/\d{4,8}/g) ?? []));

    let salePrice: number | undefined;
    let savings: number | undefined;

    const after = body.match(/\$(\d+(?:\.\d{2})?)\s+(?:After\s+)?\$(\d+(?:\.\d{2})?)\s+OFF/i);
    const save = body.match(/\bSave\s+\$(\d+(?:\.\d{2})?)/i);
    if (after) {
      salePrice = money(after[1]);
      savings = money(after[2]);
    } else if (save) {
      savings = money(save[1]);
    } else {
      const price = body.match(/\$(\d+(?:\.\d{2})?)/);
      if (price) salePrice = money(price[1]);
    }

    if (salePrice === undefined && savings === undefined) continue;

    const tileValidity = parseValidity(body);
    const id = `costco:${itemNumbers.join("+") || name.toLowerCase().replace(/\W+/g, "-")}:${
      tileValidity.validTo ?? pageValidity.validTo ?? ""
    }`;

    deals.push({
      id,
      retailer: "costco",
      name,
      itemNumbers: [...new Set(itemNumbers)],
      salePrice,
      savings,
      validFrom: tileValidity.validFrom ?? pageValidity.validFrom,
      validTo: tileValidity.validTo ?? pageValidity.validTo,
      source: opts.source ?? "costco.com",
      link: opts.link,
      capturedAt,
    });
  }

  // Same product listed twice (e.g. two colors) collapses to one deal.
  const unique = new Map(deals.map((d) => [d.id, d]));
  return [...unique.values()];
}
