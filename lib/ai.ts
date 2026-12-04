import { generateText, Output } from "ai";
import { z } from "zod";

/** Any AI Gateway model id works here. On Vercel, auth is automatic via OIDC. */
export const MODEL = process.env.AI_MODEL || "google/gemini-2.5-flash";

const targetItemSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      tcin: z.string().optional().describe("Target TCIN, 6-10 digits, often in product URLs as A-12345678"),
      dpci: z.string().optional().describe("Target DPCI printed on store receipts, like 123-45-6789"),
      qty: z.number().default(1),
      paidUnitPrice: z.number().describe("Price paid per unit after any discounts shown"),
      date: z.string().describe("Purchase date as YYYY-MM-DD"),
      channel: z.enum(["store", "online", "unknown"]).default("unknown"),
      orderRef: z.string().optional(),
    }),
  ),
});

export type ExtractedTargetItem = z.infer<typeof targetItemSchema>["items"][number];

const TARGET_PROMPT = `Extract every purchased product from this Target receipt, order confirmation or order history.
Rules:
- One entry per product line. Skip bags, bottle deposits, tax, totals, gift cards and payment lines.
- paidUnitPrice is what the guest paid per unit after line-level discounts (Circle offers, sale adjustments).
- Include the TCIN if a product link or "TCIN" appears; include the DPCI if a number like 012-34-5678 appears.
- If the year is missing from the date, assume the most recent past date.`;

export async function extractTargetItems(input: {
  text?: string;
  file?: { data: Uint8Array; mediaType: string };
}): Promise<ExtractedTargetItem[]> {
  const content: Array<
    { type: "text"; text: string } | { type: "file"; data: Uint8Array; mediaType: string }
  > = [{ type: "text", text: TARGET_PROMPT }];
  if (input.text) content.push({ type: "text", text: input.text.slice(0, 60_000) });
  if (input.file) content.push({ type: "file", data: input.file.data, mediaType: input.file.mediaType });

  const { output } = await generateText({
    model: MODEL,
    output: Output.object({ schema: targetItemSchema }),
    messages: [{ role: "user", content }],
    temperature: 0,
  });
  return output.items;
}

const nameMatchSchema = z.object({
  matches: z.array(
    z.object({
      lineIndex: z.number(),
      dealIndex: z.number(),
      sameProduct: z.boolean(),
      why: z.string(),
    }),
  ),
});

/**
 * For deals that have no item number, ask the model which receipt lines are the
 * same product. Costco receipt names are abbreviated ("KS ORG EGGS"), so plain
 * keyword matching misses a lot. Returns only pairs the model is sure about.
 */
export async function matchByName(
  lines: { name: string }[],
  deals: { name: string }[],
): Promise<{ lineIndex: number; dealIndex: number; why: string }[]> {
  if (!lines.length || !deals.length) return [];
  const prompt = `Costco receipt lines (abbreviated names):
${lines.map((l, i) => `${i}. ${l.name}`).join("\n")}

Current Costco deals:
${deals.map((d, i) => `${i}. ${d.name}`).join("\n")}

Return pairs where a receipt line is very likely the same product as a deal (same brand and product, size may be omitted on the receipt). Be strict: if unsure, leave it out.`;

  const { output } = await generateText({
    model: MODEL,
    output: Output.object({ schema: nameMatchSchema }),
    prompt,
    temperature: 0,
  });
  return output.matches
    .filter((m) => m.sameProduct && lines[m.lineIndex] && deals[m.dealIndex])
    .map(({ lineIndex, dealIndex, why }) => ({ lineIndex, dealIndex, why }));
}
