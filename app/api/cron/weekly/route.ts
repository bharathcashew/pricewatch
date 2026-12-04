import { NextResponse } from "next/server";
import { runScan } from "@/lib/scan";
import { sendReportEmail } from "@/lib/report";

export const maxDuration = 120;

/** Called by Vercel Cron (see vercel.json). Vercel sends CRON_SECRET as a bearer token. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const report = await runScan({ refreshDeals: true, useAi: true });
  const appUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;
  const emailStatus = await sendReportEmail(report, appUrl);
  return NextResponse.json({ findings: report.findings.length, emailStatus });
}
