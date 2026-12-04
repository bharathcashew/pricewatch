import { NextResponse } from "next/server";
import { mergeReceipts, parseTcrd } from "@/lib/costco/tcrd";
import { load, save } from "@/lib/store";

/** Accepts the TCRD JSON file body (an array of receipts). */
export async function POST(req: Request) {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be the TCRD JSON file." }, { status: 400 });
  }
  try {
    const incoming = parseTcrd(json);
    const existing = await load("costco-receipts");
    const { merged, added } = mergeReceipts(existing, incoming);
    await save("costco-receipts", merged);
    return NextResponse.json({ parsed: incoming.length, added, total: merged.length });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
