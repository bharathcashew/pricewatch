import { round2 } from "../dates";
import type { CostcoLine, CostcoReceipt } from "../types";

/**
 * Parses the JSON file produced by TechStud's Costco Receipt Downloader (TCRD),
 * which is the raw Costco receipts GraphQL payload, one object per receipt.
 * Also accepts { receipts: [...] } or { data: { receipts: [...] } }.
 *
 * Only item-level data is kept. Membership number, payment tenders and card
 * details are dropped on import.
 */

interface RawItem {
  itemNumber?: string | number | null;
  itemDescription01?: string | null;
  itemDescription02?: string | null;
  itemUnitPriceAmount?: number | null;
  unit?: number | null;
  amount?: number | null;
  voidFlag?: string | null;
  fuelGradeCode?: string | null;
}

interface RawCoupon {
  associatedItemNumber?: string | number | null;
  amountCoupon?: number | null;
  voidflagCoupon?: string | null;
}

interface RawReceipt {
  transactionBarcode?: string | null;
  transactionDate?: string | null;
  transactionDateTime?: string | null;
  transactionType?: string | null;
  receiptType?: string | null;
  warehouseName?: string | null;
  total?: number | null;
  itemArray?: RawItem[] | null;
  couponArray?: RawCoupon[] | null;
}

export function extractRawReceipts(json: unknown): RawReceipt[] {
  if (Array.isArray(json)) return json as RawReceipt[];
  if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    if (Array.isArray(o.receipts)) return o.receipts as RawReceipt[];
    const data = o.data as Record<string, unknown> | undefined;
    if (data && Array.isArray(data.receipts)) return data.receipts as RawReceipt[];
  }
  throw new Error("This doesn't look like a TCRD export. Expected a JSON array of receipts.");
}

/** Discount lines look like "TPD/1661969", "/ 1661969" or "TPD/SWIFFER". */
const DISCOUNT_RE = /^\s*(?:TPD)?\s*\/\s*(\S+)/i;

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export function normalizeReceipt(r: RawReceipt): CostcoReceipt | null {
  const id = str(r.transactionBarcode);
  if (!id) return null;
  if (/gas/i.test(str(r.receiptType))) return null;

  const date = str(r.transactionDate) || str(r.transactionDateTime).slice(0, 10);
  const lines: CostcoLine[] = [];
  const byNumber = new Map<string, CostcoLine>();
  let lastProduct: CostcoLine | undefined;

  for (const it of r.itemArray ?? []) {
    if (str(it.voidFlag).toUpperCase() === "Y") continue;
    if (str(it.fuelGradeCode)) continue;

    const desc1 = str(it.itemDescription01);
    const amount = num(it.amount);
    const discountMatch = desc1.match(DISCOUNT_RE);

    if (discountMatch && amount < 0) {
      const ref = discountMatch[1];
      const target = byNumber.get(ref) ?? lastProduct;
      if (target) target.discount = round2(target.discount + Math.abs(amount));
      continue;
    }

    const itemNumber = str(it.itemNumber);
    if (!itemNumber || amount === 0) continue;

    const units = num(it.unit);
    const qty = Math.abs(units) || 1;
    const unitPrice = num(it.itemUnitPriceAmount) || Math.abs(amount) / qty;
    const name = [desc1, str(it.itemDescription02)].filter(Boolean).join(" ");

    const line: CostcoLine = {
      itemNumber,
      name,
      qty,
      unitPrice: round2(unitPrice),
      amount: round2(amount),
      discount: 0,
      paidUnitPrice: 0,
    };
    lines.push(line);
    byNumber.set(itemNumber, line);
    lastProduct = line;
  }

  // Coupons are sometimes only in couponArray. Use them where no discount line was found.
  for (const c of r.couponArray ?? []) {
    if (str(c.voidflagCoupon).toUpperCase() === "Y") continue;
    const target = byNumber.get(str(c.associatedItemNumber));
    if (target && target.discount === 0) target.discount = round2(Math.abs(num(c.amountCoupon)));
  }

  for (const l of lines) {
    l.paidUnitPrice = round2((Math.abs(l.amount) - l.discount) / l.qty);
  }

  return {
    id,
    date,
    warehouse: str(r.warehouseName),
    type: str(r.transactionType) || "Sales",
    total: num(r.total),
    lines,
  };
}

export function parseTcrd(json: unknown): CostcoReceipt[] {
  return extractRawReceipts(json)
    .map(normalizeReceipt)
    .filter((r): r is CostcoReceipt => r !== null);
}

/** Merge new receipts into existing ones, keyed by barcode. */
export function mergeReceipts(existing: CostcoReceipt[], incoming: CostcoReceipt[]) {
  const map = new Map(existing.map((r) => [r.id, r]));
  let added = 0;
  for (const r of incoming) {
    if (!map.has(r.id)) added++;
    map.set(r.id, r);
  }
  const merged = [...map.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { merged, added };
}
