import type { Finding, Report } from "./types";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const usd = (n: number) => `$${n.toFixed(2)}`;

/** What to say at the Costco membership counter or Target Guest Services. */
export function counterScript(f: Finding): string {
  if (f.retailer === "costco") {
    return `Hi, I bought item ${f.itemNumber} on ${f.purchaseDate} for ${usd(f.paidUnitPrice)}${
      f.qty > 1 ? ` each (x${f.qty})` : ""
    } and it's now ${f.newUnitPrice !== undefined ? usd(f.newUnitPrice) : "on sale"}. Could I get a price adjustment? Here's my receipt.`;
  }
  return `Hi, I bought this on ${f.purchaseDate} (TCIN ${f.tcin}) for ${usd(f.paidUnitPrice)} and Target.com has it at ${
    f.newUnitPrice !== undefined ? usd(f.newUnitPrice) : "a lower price"
  } now. Could you match the price under the Price Match Guarantee?`;
}

export function summarize(report: Report) {
  const total = report.findings.reduce((s, f) => s + f.estimatedRefund, 0);
  const firm = report.findings
    .filter((f) => f.confidence !== "check")
    .reduce((s, f) => s + f.estimatedRefund, 0);
  const auto = report.autoSavings.reduce((s, a) => s + a.amount, 0);
  return { total, firm, auto };
}

export function renderEmail(report: Report, appUrl?: string): { subject: string; html: string } {
  const { total, firm, auto } = summarize(report);
  const subject = report.findings.length
    ? `PriceWatch: ${usd(firm)} to claim (${report.findings.length} item${report.findings.length > 1 ? "s" : ""})`
    : "PriceWatch: nothing to claim this week";

  const td = 'style="padding:6px 8px;border-bottom:1px solid #eee;font-size:14px;vertical-align:top"';
  const rows = report.findings
    .map(
      (f) => `<tr>
  <td ${td}><b>${f.retailer === "costco" ? "Costco" : "Target"}</b><br>${esc(f.name)}<br><span style="color:#666">${
        f.itemNumber ? `Item ${f.itemNumber}` : `TCIN ${f.tcin}`
      } · bought ${f.purchaseDate}</span></td>
  <td ${td}>${usd(f.paidUnitPrice)} → ${f.newUnitPrice !== undefined ? usd(f.newUnitPrice) : "?"}${f.qty > 1 ? ` ×${f.qty}` : ""}</td>
  <td ${td}><b>${usd(f.estimatedRefund)}</b></td>
  <td ${td}>${f.deadline}</td>
  <td ${td}>${f.confidence}<br><span style="color:#666">${esc(f.reason)}</span>${
        f.evidenceLink ? `<br><a href="${esc(f.evidenceLink)}">source</a>` : ""
      }</td>
</tr>`,
    )
    .join("");

  const html = `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:760px">
<h2 style="margin:0 0 4px">PriceWatch weekly report</h2>
<p style="margin:0 0 16px;color:#444">${usd(firm)} likely refunds${
    total > firm ? ` (+${usd(total - firm)} worth checking)` : ""
  }. Instant savings you already got in the window: ${usd(auto)}.</p>
${
  report.findings.length
    ? `<table style="border-collapse:collapse;width:100%"><tr style="text-align:left;background:#f6f6f6">
<th ${td}>Item</th><th ${td}>Price</th><th ${td}>Refund</th><th ${td}>Claim by</th><th ${td}>Why</th></tr>${rows}</table>`
    : "<p>No price drops found on anything still inside its adjustment window.</p>"
}
${report.notes.length ? `<p style="color:#666;font-size:13px">${report.notes.map(esc).join("<br>")}</p>` : ""}
${appUrl ? `<p><a href="${esc(appUrl)}">Open PriceWatch</a></p>` : ""}
</div>`;
  return { subject, html };
}

/** Sends through Resend if RESEND_API_KEY and REPORT_EMAIL are set. Returns why it didn't send otherwise. */
export async function sendReportEmail(report: Report, appUrl?: string): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.REPORT_EMAIL;
  if (!key || !to) return "Email not configured (set RESEND_API_KEY and REPORT_EMAIL).";
  const { subject, html } = renderEmail(report, appUrl);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.REPORT_FROM || "PriceWatch <onboarding@resend.dev>",
      to: [to],
      subject,
      html,
    }),
  });
  return res.ok ? `Emailed ${to}.` : `Email failed: HTTP ${res.status} ${await res.text()}`;
}
