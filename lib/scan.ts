import { matchByName } from "./ai";
import { fetchCostcoDeals, mergeDeals } from "./costco/sources";
import { today as todayFn } from "./dates";
import { analyze, costcoLinesInWindow, TARGET_WINDOW_DAYS } from "./match";
import { load, save } from "./store";
import { getTargetPrice, type TargetPrice } from "./target/redsky";
import { addDays } from "./dates";
import type { Report } from "./types";

export interface ScanOptions {
  refreshDeals?: boolean;
  useAi?: boolean;
}

export async function runScan(opts: ScanOptions = { refreshDeals: true, useAi: true }): Promise<Report> {
  const today = todayFn();
  const [costcoReceipts, targetPurchases, storedDeals] = await Promise.all([
    load("costco-receipts"),
    load("target-purchases"),
    load("deals"),
  ]);
  const notes: string[] = [];

  // 1. Deals
  let deals = storedDeals.filter((d) => !d.validTo || d.validTo >= today);
  if (opts.refreshDeals) {
    const { deals: fresh, log } = await fetchCostcoDeals();
    notes.push(...log);
    if (fresh.length) deals = mergeDeals(deals, fresh, today);
  }
  await save("deals", deals);

  // 2. Target prices for items still in the 14-day window
  const targetStart = addDays(today, -TARGET_WINDOW_DAYS);
  const tcins = [
    ...new Set(targetPurchases.filter((p) => p.date >= targetStart && p.tcin).map((p) => p.tcin!)),
  ];
  const targetPrices = new Map<string, TargetPrice | { error: string }>();
  await Promise.all(
    tcins.map(async (tcin) => {
      try {
        targetPrices.set(tcin, await getTargetPrice(tcin));
      } catch (e) {
        targetPrices.set(tcin, { error: (e as Error).message });
      }
    }),
  );

  // 3. Optional AI name matching for deals that have no item number
  const nameMatches = new Map<string, { dealId: string; why: string }[]>();
  const nameOnlyDeals = deals.filter((d) => d.retailer === "costco" && d.itemNumbers.length === 0);
  if (opts.useAi && nameOnlyDeals.length) {
    const lines = costcoLinesInWindow(costcoReceipts, today);
    try {
      const pairs = await matchByName(
        lines.map((l) => ({ name: l.line.name })),
        nameOnlyDeals.map((d) => ({ name: d.name })),
      );
      for (const p of pairs) {
        const l = lines[p.lineIndex];
        const key = `${l.receipt.id}#${l.index}`;
        nameMatches.set(key, [...(nameMatches.get(key) ?? []), { dealId: nameOnlyDeals[p.dealIndex].id, why: p.why }]);
      }
    } catch (e) {
      notes.push(`AI name matching skipped: ${(e as Error).message}`);
    }
  }

  const report = analyze({ today, costcoReceipts, deals, targetPurchases, targetPrices, nameMatches });
  report.notes.unshift(...notes);
  if (!costcoReceipts.length) report.notes.push("No Costco receipts imported yet.");
  await save("latest-report", report);
  return report;
}
