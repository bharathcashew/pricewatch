import { NextResponse } from "next/server";
import { load } from "@/lib/store";
import { today } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** Everything the dashboard needs in one call. */
export async function GET() {
  const [receipts, purchases, deals, report] = await Promise.all([
    load("costco-receipts"),
    load("target-purchases"),
    load("deals"),
    load("latest-report"),
  ]);
  return NextResponse.json({
    today: today(),
    receipts: receipts.map(({ lines, ...r }) => ({ ...r, lineCount: lines.length, lines })),
    purchases,
    deals,
    report,
    config: {
      email: Boolean(process.env.RESEND_API_KEY && process.env.REPORT_EMAIL),
      storage: process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local",
      targetStore: process.env.TARGET_STORE_ID || null,
    },
  });
}
