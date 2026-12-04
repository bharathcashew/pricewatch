import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeMoney, parseCostcoDealsText } from "@/lib/costco/deals-text";

const text = readFileSync(new URL("./fixtures/warehouse-savings.txt", import.meta.url), "utf8");

describe("parseCostcoDealsText", () => {
  const deals = parseCostcoDealsText(text, { capturedAt: "2026-12-04T00:00:00Z" });
  const by = (name: string) => deals.find((d) => d.name.startsWith(name))!;

  it("finds every priced tile and skips brand-wide ranges", () => {
    expect(deals.map((d) => d.name)).not.toContain("Select Whirlpool Appliances");
    expect(deals).toHaveLength(7);
  });

  it("reads sale price, savings, item numbers and validity", () => {
    expect(by("adidas")).toMatchObject({
      itemNumbers: ["2012022"],
      salePrice: 15.99,
      savings: 4,
      validFrom: "2026-11-16",
      validTo: "2026-12-20",
    });
    expect(by("PUMA").itemNumbers).toEqual(["1489812", "1489814"]);
    expect(by("Rao's")).toMatchObject({ salePrice: 9.69, savings: 3.3 });
    expect(by("Thomasville")).toMatchObject({ salePrice: 1399.99, savings: 500 });
  });

  it("handles '$X OFF' without 'After' and 'Save $X' tiles", () => {
    expect(by("Ninja")).toMatchObject({ salePrice: 89.99, savings: 30 });
    expect(by("Folgers")).toMatchObject({ savings: 4.5, salePrice: undefined, itemNumbers: ["1660437"] });
    expect(by("Huggies")).toMatchObject({ savings: 8, itemNumbers: [] });
  });

  it("collapses split money fragments", () => {
    expect(normalizeMoney("$ 1 , 399 . 99 After $500 OFF")).toBe("$1399.99 After $500 OFF");
  });
});
