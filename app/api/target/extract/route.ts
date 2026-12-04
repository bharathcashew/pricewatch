import { NextResponse } from "next/server";
import { extractTargetItems } from "@/lib/ai";

export const maxDuration = 60;

/**
 * Reads pasted text (order email, order history page) or an uploaded receipt
 * image/PDF and returns items for review. Nothing is saved here.
 */
export async function POST(req: Request) {
  const form = await req.formData();
  const text = (form.get("text") as string | null) || undefined;
  const file = form.get("file") as File | null;
  if (!text && !file) return NextResponse.json({ error: "Paste text or attach a file." }, { status: 400 });
  try {
    const items = await extractTargetItems({
      text,
      file: file ? { data: new Uint8Array(await file.arrayBuffer()), mediaType: file.type || "application/pdf" } : undefined,
    });
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: `Couldn't read that: ${(e as Error).message}` }, { status: 500 });
  }
}
