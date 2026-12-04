import { NextResponse } from "next/server";
import { runScan } from "@/lib/scan";
import { sendReportEmail } from "@/lib/report";

export const maxDuration = 120;

export async function POST(req: Request) {
  const { refreshDeals = true, useAi = true, email = false } = (await req.json().catch(() => ({}))) as {
    refreshDeals?: boolean;
    useAi?: boolean;
    email?: boolean;
  };
  try {
    const report = await runScan({ refreshDeals, useAi });
    const emailStatus = email ? await sendReportEmail(report, new URL(req.url).origin) : undefined;
    return NextResponse.json({ report, emailStatus });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
