import { addDays, round2 } from "./dates";
import type { CostcoLine, CostcoReceipt, Deal, Finding, Report, TargetPurchase } from "./types";
import type { TargetPrice } from "./target/redsky";

export const COSTCO_WINDOW_DAYS = Number(process.env.COSTCO_WINDOW_DAYS || 30);
export const TARGET_WINDOW_DAYS = Number(process.env.TARGET_WINDOW_DAYS || 14);
const MIN_REFUND = 0.5;

export interface PurchaseLine {
  receipt: CostcoReceipt;
  line: CostcoLine;
  index: number;
}

/** Sales lines still inside the Costco price-adjustment window, minus anything returned. */
export function costcoLinesInWindow(receipts: CostcoReceipt[], today: string): PurchaseLine[] {
  const start = addDays(today, -COSTCO_WINDOW_DAYS);
  const returns = receipts.filter((r) => r.type !== "Sales");
  const out: PurchaseLine[] = [];
  for (const receipt of receipts) {
    if (receipt.type !== "Sales" || receipt.date < start) continue;
    receipt.lines.forEach((line, index) => {
      const returned = returns.some(
        (rr) => rr.date >= receipt.date && rr.lines.some((l) => l.itemNumber === line.itemNumber),
      );
      if (!returned) out.push({ receipt, line, index });
    });
  }
  return out;
}

function dealActiveDuring(d: Deal, from: string, to: string) {
  return (!d.validTo || d.validTo >= from) && (!d.validFrom || d.validFrom <= to);
}

/** Price you'd pay under this deal, per unit, for a line bought at shelf price `unitPrice`. */
function dealPrice(d: Deal, unitPrice: number): number | undefined {
  if (d.salePrice !== undefined && d.savings !== undefined) return d.salePrice;
  if (d.savings !== undefined) return round2(unitPrice - d.savings);
  if (d.salePrice !== undefined) return d.salePrice;
  return undefined;
}

export interface AnalyzeInput {
  today: string;
  costcoReceipts: CostcoReceipt[];
  deals: Deal[];
  targetPurchases: TargetPurchase[];
  targetPrices: Map<string, TargetPrice | { error: string }>;
  /** Optional AI name matches: key `${receiptId}#${lineIndex}` -> deal ids */
  nameMatches?: Map<string, { dealId: string; why: string }[]>;
}

export function analyze(input: AnalyzeInput): Report {
  const { today } = input;
  const findings: Finding[] = [];
  const autoSavings: Report["autoSavings"] = [];
  const notes: string[] = [];

  // ---------- Costco ----------
  const inWindow = costcoLinesInWindow(input.costcoReceipts, today);
  const allSales = input.costcoReceipts.filter((r) => r.type === "Sales");
  const costcoDeals = input.deals.filter((d) => d.retailer === "costco");
  const dealsById = new Map(costcoDeals.map((d) => [d.id, d]));

  for (const { receipt, line, index } of inWindow) {
    if (line.discount > 0) {
      autoSavings.push({ name: line.name, date: receipt.date, amount: round2(line.discount) });
    }
    const deadline = addDays(receipt.date, COSTCO_WINDOW_DAYS);
    const paid = line.paidUnitPrice;
    const candidates: Finding[] = [];
    const base = {
      retailer: "costco" as const,
      name: line.name,
      itemNumber: line.itemNumber,
      purchaseDate: receipt.date,
      receiptRef: receipt.id,
      qty: line.qty,
      paidUnitPrice: paid,
      deadline,
    };

    // (a) You bought it again later for less: the strongest proof there is.
    for (const later of allSales) {
      if (later.date <= receipt.date || later.date > deadline) continue;
      for (const l of later.lines) {
        if (l.itemNumber !== line.itemNumber) continue;
        const diff = round2(paid - l.paidUnitPrice);
        if (diff >= MIN_REFUND) {
          candidates.push({
            ...base,
            id: `costco:${receipt.id}:${index}:rebuy:${later.id}`,
            newUnitPrice: l.paidUnitPrice,
            estimatedRefund: round2(diff * line.qty),
            confidence: "confirmed",
            reason: `Your ${later.date} receipt shows this item at $${l.paidUnitPrice.toFixed(2)}${
              l.discount > 0 ? ` after $${l.discount.toFixed(2)} instant savings` : ""
            }.`,
          });
        }
      }
    }

    // (b) Costco is advertising savings on this exact item number.
    for (const d of costcoDeals) {
      if (!d.itemNumbers.includes(line.itemNumber)) continue;
      if (!dealActiveDuring(d, receipt.date, deadline)) continue;
      const newPrice = dealPrice(d, line.unitPrice);
      if (newPrice === undefined) continue;
      const diff = round2(paid - newPrice);
      if (diff < MIN_REFUND) continue;
      const upcoming = d.validFrom && d.validFrom > today;
      candidates.push({
        ...base,
        id: `costco:${receipt.id}:${index}:deal:${d.id}`,
        newUnitPrice: newPrice,
        estimatedRefund: round2(diff * line.qty),
        confidence: upcoming ? "check" : "likely",
        reason: upcoming
          ? `Costco lists ${d.savings ? `$${d.savings} off` : `$${newPrice}`} starting ${d.validFrom}. Claim once the sale starts, before ${deadline}.`
          : `${d.source} lists item ${line.itemNumber} at ${
              d.savings ? `$${d.savings.toFixed(2)} off` : `$${newPrice.toFixed(2)}`
            }${d.validTo ? ` through ${d.validTo}` : ""}.`,
        evidenceLink: d.link,
      });
    }

    // (c) AI name match against deals without item numbers: worth a look, not proof.
    for (const m of input.nameMatches?.get(`${receipt.id}#${index}`) ?? []) {
      const d = dealsById.get(m.dealId);
      if (!d) continue;
      const newPrice = dealPrice(d, line.unitPrice);
      if (newPrice === undefined) continue;
      const diff = round2(paid - newPrice);
      if (diff < MIN_REFUND) continue;
      candidates.push({
        ...base,
        id: `costco:${receipt.id}:${index}:name:${d.id}`,
        newUnitPrice: newPrice,
        estimatedRefund: round2(diff * line.qty),
        confidence: "check",
        reason: `Possible match with "${d.name}" (${m.why}). Check the shelf tag or item number first.`,
        evidenceLink: d.link,
      });
    }

    if (candidates.length) {
      const rank = { confirmed: 0, likely: 1, check: 2 };
      candidates.sort(
        (a, b) => rank[a.confidence] - rank[b.confidence] || b.estimatedRefund - a.estimatedRefund,
      );
      findings.push(candidates[0]);
    }
  }

  // ---------- Target ----------
  const targetStart = addDays(today, -TARGET_WINDOW_DAYS);
  const targetInWindow = input.targetPurchases.filter((p) => p.date >= targetStart);
  for (const p of targetInWindow) {
    if (!p.tcin) continue;
    const price = input.targetPrices.get(p.tcin);
    if (!price || "error" in price || price.currentPrice === undefined) continue;
    const diff = round2(p.paidUnitPrice - price.currentPrice);
    if (diff < MIN_REFUND) continue;
    findings.push({
      id: `target:${p.id}`,
      retailer: "target",
      name: price.title || p.name,
      tcin: p.tcin,
      purchaseDate: p.date,
      receiptRef: p.orderRef || p.id,
      qty: p.qty,
      paidUnitPrice: p.paidUnitPrice,
      newUnitPrice: price.currentPrice,
      estimatedRefund: round2(diff * p.qty),
      deadline: addDays(p.date, TARGET_WINDOW_DAYS),
      confidence: "likely",
      reason: `Target.com shows ${price.formatted || `$${price.currentPrice.toFixed(2)}`} now${
        price.regularPrice && price.regularPrice > price.currentPrice ? ` (reg. $${price.regularPrice.toFixed(2)})` : ""
      }.`,
      evidenceLink: price.url,
    });
  }
  const missingTcin = targetInWindow.filter((p) => !p.tcin).length;
  if (missingTcin) notes.push(`${missingTcin} Target item(s) in the 14-day window have no TCIN, so their price couldn't be checked.`);
  const failed = [...input.targetPrices.values()].filter((v) => "error" in v).length;
  if (failed) notes.push(`${failed} Target price lookup(s) failed. Target may be blocking requests; try again later.`);

  findings.sort((a, b) => a.deadline.localeCompare(b.deadline) || b.estimatedRefund - a.estimatedRefund);

  return {
    generatedAt: new Date().toISOString(),
    findings,
    autoSavings,
    notes,
    stats: {
      costcoLinesInWindow: inWindow.length,
      targetItemsInWindow: targetInWindow.length,
      dealsConsidered: costcoDeals.length,
    },
  };
}
