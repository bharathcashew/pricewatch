import { NextResponse } from "next/server";
import { z } from "zod";
import { load, save } from "@/lib/store";
import { tcinFromUrl } from "@/lib/target/redsky";
import type { TargetPurchase } from "@/lib/types";

const itemSchema = z.object({
  name: z.string().min(1),
  tcin: z.string().optional(),
  url: z.string().optional(),
  dpci: z.string().optional(),
  qty: z.coerce.number().positive().default(1),
  paidUnitPrice: z.coerce.number().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  channel: z.enum(["store", "online", "unknown"]).default("unknown"),
  orderRef: z.string().optional(),
});

/** Add one or more Target purchases (from the review screen or manual entry). */
export async function POST(req: Request) {
  const body = await req.json();
  const parsed = z.array(itemSchema).safeParse(Array.isArray(body) ? body : [body]);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });

  const existing = await load("target-purchases");
  const now = new Date().toISOString();
  const added: TargetPurchase[] = parsed.data.map((i) => ({
    id: crypto.randomUUID(),
    date: i.date,
    name: i.name,
    tcin: (i.tcin && tcinFromUrl(i.tcin)) || (i.url && tcinFromUrl(i.url)) || undefined,
    dpci: i.dpci || undefined,
    qty: i.qty,
    paidUnitPrice: i.paidUnitPrice,
    channel: i.channel,
    orderRef: i.orderRef || undefined,
    addedAt: now,
  }));
  const all = [...added, ...existing].sort((a, b) => b.date.localeCompare(a.date));
  await save("target-purchases", all);
  return NextResponse.json({ added: added.length, total: all.length });
}

/** PATCH { id, tcin } to fill in a missing TCIN. */
export async function PATCH(req: Request) {
  const { id, tcin } = (await req.json()) as { id: string; tcin: string };
  const value = tcinFromUrl(tcin ?? "");
  if (!value) return NextResponse.json({ error: "Paste a Target product URL or TCIN." }, { status: 400 });
  const all = await load("target-purchases");
  const item = all.find((p) => p.id === id);
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });
  item.tcin = value;
  await save("target-purchases", all);
  return NextResponse.json({ ok: true, tcin: value });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  const all = await load("target-purchases");
  await save("target-purchases", id ? all.filter((p) => p.id !== id) : []);
  return NextResponse.json({ ok: true });
}
