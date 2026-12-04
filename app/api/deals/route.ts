import { NextResponse } from "next/server";
import { parseCostcoDealsText } from "@/lib/costco/deals-text";
import { mergeDeals, sourceLabel } from "@/lib/costco/sources";
import { today } from "@/lib/dates";
import { load, save } from "@/lib/store";

/** Paste the text of a costco.com savings page. */
export async function POST(req: Request) {
  const { text, sourceUrl } = (await req.json()) as { text?: string; sourceUrl?: string };
  if (!text || text.length < 50) return NextResponse.json({ error: "Paste the page text first." }, { status: 400 });
  const link = sourceUrl || "https://www.costco.com/warehouse-savings.html";
  const source = sourceLabel(link);
  const parsed = parseCostcoDealsText(text, { source, link });
  if (!parsed.length) {
    return NextResponse.json(
      { error: "No deals found in that text. Copy the whole page (Ctrl/Cmd+A, then Ctrl/Cmd+C) and try again." },
      { status: 400 },
    );
  }
  const merged = mergeDeals(await load("deals"), parsed, today());
  await save("deals", merged);
  return NextResponse.json({
    parsed: parsed.length,
    withItemNumbers: parsed.filter((d) => d.itemNumbers.length).length,
    validTo: parsed[0]?.validTo ?? null,
    total: merged.length,
  });
}

export async function DELETE() {
  await save("deals", []);
  return NextResponse.json({ ok: true });
}
