import { NextResponse } from "next/server";
import { save } from "@/lib/store";

export async function DELETE() {
  await save("costco-receipts", []);
  return NextResponse.json({ ok: true });
}
