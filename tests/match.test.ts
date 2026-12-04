import { describe, expect, it } from "vitest";
import { analyze } from "@/lib/match";
import { parseTcrd } from "@/lib/costco/tcrd";
import type { CostcoReceipt, Deal, TargetPurchase } from "@/lib/types";
import { sample } from "./tcrd.test";

const base = parseTcrd(sample)[0];
const later: CostcoReceipt = {
  id: "LATER",
  date: "2026-11-28",
  warehouse: "LOS FELIZ",
  type: "Sales",
  total: 9.99,
  lines: [{ itemNumber: "2023427", name: "RAO'S MARIN", qty: 1, unitPrice: 12.99, amount: 12.99, discount: 3, paidUnitPrice: 9.99 }],
};
const deal = (p: Partial<Deal>): Deal => ({
  id: p.id ?? "d",
  retailer: "costco",
  name: "x",
  itemNumbers: [],
  source: "costco.com",
  capturedAt: "",
  ...p,
});

describe("analyze", () => {
  it("flags a later cheaper receipt as confirmed and multiplies by quantity", () => {
    const r = analyze({
      today: "2026-12-04",
      costcoReceipts: [base, later],
      deals: [],
      targetPurchases: [],
      targetPrices: new Map(),
    });
    const f = r.findings.find((x) => x.itemNumber === "2023427")!;
    expect(f).toMatchObject({ confidence: "confirmed", paidUnitPrice: 12.99, newUnitPrice: 9.99, estimatedRefund: 6, deadline: "2026-12-20" });
    expect(r.autoSavings.map((a) => a.amount).sort()).toEqual([2, 3, 3]);
  });

  it("uses item-number deals, savings-only deals, and ignores expired ones", () => {
    const r = analyze({
      today: "2026-12-04",
      costcoReceipts: [base],
      deals: [
        deal({ id: "folgers", itemNumbers: ["1660437"], savings: 4.5, validFrom: "2026-11-16", validTo: "2026-12-20" }),
        deal({ id: "gyro-old", itemNumbers: ["17120"], salePrice: 8.99, validFrom: "2026-10-01", validTo: "2026-11-01" }),
      ],
      targetPurchases: [],
      targetPrices: new Map(),
    });
    // Folgers: shelf 17.99, already got $2 off (paid 15.99). Deal = 17.99 - 4.50 = 13.49, so $2.50 more.
    const folgers = r.findings.find((x) => x.itemNumber === "1660437")!;
    expect(folgers).toMatchObject({ confidence: "likely", newUnitPrice: 13.49, estimatedRefund: 2.5 });
    expect(r.findings.find((x) => x.itemNumber === "17120")).toBeUndefined();
  });

  it("skips purchases outside the 30-day window and returned items", () => {
    const old = { ...base, id: "OLD", date: "2026-10-01" };
    const refund: CostcoReceipt = { ...later, id: "REF", type: "Refund", date: "2026-11-25" };
    const r = analyze({
      today: "2026-12-04",
      costcoReceipts: [old, base, refund, later],
      deals: [],
      targetPurchases: [],
      targetPrices: new Map(),
    });
    expect(r.findings.filter((f) => f.receiptRef === "OLD")).toHaveLength(0);
    expect(r.findings.find((f) => f.itemNumber === "2023427")).toBeUndefined();
  });

  it("checks Target purchases inside 14 days against current price", () => {
    const tp = (p: Partial<TargetPurchase>): TargetPurchase => ({
      id: p.id!, date: p.date!, name: "Thing", tcin: p.tcin, qty: 1, paidUnitPrice: 20, channel: "store", addedAt: "",
    });
    const r = analyze({
      today: "2026-12-04",
      costcoReceipts: [],
      deals: [],
      targetPurchases: [tp({ id: "a", date: "2026-11-28", tcin: "111" }), tp({ id: "b", date: "2026-11-01", tcin: "222" }), tp({ id: "c", date: "2026-12-01" })],
      targetPrices: new Map([
        ["111", { tcin: "111", currentPrice: 15, regularPrice: 20, title: "Thing A" }],
        ["222", { tcin: "222", currentPrice: 5 }],
      ]),
    });
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]).toMatchObject({ retailer: "target", estimatedRefund: 5, deadline: "2026-12-12", name: "Thing A" });
    expect(r.notes.join(" ")).toMatch(/no TCIN/);
  });
});
