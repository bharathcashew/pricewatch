import { describe, expect, it } from "vitest";
import { mergeReceipts, parseTcrd } from "@/lib/costco/tcrd";

export const sample = [
  {
    documentType: "WarehouseReceiptDetail",
    receiptType: "In-Warehouse",
    membershipNumber: "123456789012",
    transactionType: "Sales",
    transactionDate: "2026-11-20",
    transactionDateTime: "2026-11-20T14:30:00",
    warehouseName: "LOS FELIZ",
    transactionBarcode: "21000100602972311201430",
    total: 60.42,
    itemArray: [
      { itemNumber: "17120", itemDescription01: "GYRO KIT", itemDescription02: "GREEK STYLE", itemUnitPriceAmount: 13.49, unit: 1, amount: 13.49 },
      { itemNumber: "1715281", itemDescription01: "TPD/17120", itemUnitPriceAmount: 0, unit: -1, amount: -3 },
      { itemNumber: "2023427", itemDescription01: "RAO'S MARIN", itemUnitPriceAmount: 12.99, unit: 2, amount: 25.98 },
      { itemNumber: "1660437", itemDescription01: "FOLGERS CLASSIC", itemUnitPriceAmount: 17.99, unit: 1, amount: 17.99 },
      { itemNumber: "999", itemDescription01: "VOIDED THING", itemUnitPriceAmount: 5, unit: 1, amount: 5, voidFlag: "Y" },
      { itemNumber: "555", itemDescription01: "TPD/SWIFFER", amount: -2, unit: -1 },
    ],
    couponArray: [],
    tenderArray: [{ displayAccountNumber: "1234", amountTender: 60.42 }],
  },
];

describe("parseTcrd", () => {
  const [r] = parseTcrd(sample);

  it("keeps receipt identity and drops personal fields", () => {
    expect(r.id).toBe("21000100602972311201430");
    expect(r.date).toBe("2026-11-20");
    expect(JSON.stringify(r)).not.toContain("123456789012");
    expect(JSON.stringify(r)).not.toContain("1234");
  });

  it("folds TPD lines into the item they discount", () => {
    const gyro = r.lines.find((l) => l.itemNumber === "17120")!;
    expect(gyro).toMatchObject({ discount: 3, paidUnitPrice: 10.49, name: "GYRO KIT GREEK STYLE" });
  });

  it("applies name-only TPD lines to the previous product and skips voids", () => {
    expect(r.lines.map((l) => l.itemNumber)).toEqual(["17120", "2023427", "1660437"]);
    expect(r.lines[2]).toMatchObject({ discount: 2, paidUnitPrice: 15.99 });
  });

  it("computes per-unit price for multi-quantity lines", () => {
    expect(r.lines[1]).toMatchObject({ qty: 2, unitPrice: 12.99, paidUnitPrice: 12.99 });
  });

  it("accepts wrapped payloads and rejects junk", () => {
    expect(parseTcrd({ data: { receipts: sample } })).toHaveLength(1);
    expect(() => parseTcrd({ foo: 1 })).toThrow(/TCRD/);
  });

  it("merges by barcode", () => {
    const { merged, added } = mergeReceipts([r], parseTcrd(sample));
    expect(merged).toHaveLength(1);
    expect(added).toBe(0);
  });
});
