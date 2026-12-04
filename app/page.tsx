"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import type { CostcoReceipt, Deal, Finding, Report, TargetPurchase } from "@/lib/types";

interface State {
  today: string;
  receipts: (CostcoReceipt & { lineCount: number })[];
  purchases: TargetPurchase[];
  deals: Deal[];
  report: Report | null;
  config: { email: boolean; storage: string; targetStore: string | null };
}

type Tab = "overview" | "costco" | "target" | "deals" | "setup";

const usd = (n: number | undefined) => (n === undefined ? "–" : `$${n.toFixed(2)}`);
const daysLeft = (deadline: string, today: string) =>
  Math.round((new Date(deadline).getTime() - new Date(today).getTime()) / 86_400_000);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body as T;
}

export default function Home() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setState(await api<State>("/api/state"));
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(true);
    setMsg({ text: `${label}…` });
    try {
      const text = await fn();
      setMsg(text ? { text } : null);
      await refresh();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  };

  if (!state) return <main className="wrap muted">Loading…</main>;

  return (
    <main className="wrap">
      <header className="top">
        <h1>PriceWatch</h1>
        <span className="muted small">
          Costco 30-day and Target 14-day price adjustments · today {state.today}
        </span>
      </header>
      <nav className="tabs">
        {(
          [
            ["overview", "Overview"],
            ["costco", `Costco receipts (${state.receipts.length})`],
            ["target", `Target purchases (${state.purchases.length})`],
            ["deals", `Deals (${state.deals.length})`],
            ["setup", "Setup"],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>
      {msg && <div className={`msg ${msg.err ? "err" : ""}`}>{msg.text}</div>}

      {tab === "overview" && <Overview state={state} busy={busy} run={run} />}
      {tab === "costco" && <Costco state={state} busy={busy} run={run} />}
      {tab === "target" && <Target state={state} busy={busy} run={run} />}
      {tab === "deals" && <Deals state={state} busy={busy} run={run} />}
      {tab === "setup" && <Setup state={state} />}
    </main>
  );
}

type Runner = (label: string, fn: () => Promise<string | void>) => Promise<void>;
interface TabProps {
  state: State;
  busy: boolean;
  run: Runner;
}

/* ---------------- Overview ---------------- */

function Overview({ state, busy, run }: TabProps) {
  const r = state.report;
  const firm = r?.findings.filter((f) => f.confidence !== "check").reduce((s, f) => s + f.estimatedRefund, 0) ?? 0;
  const maybe = r?.findings.filter((f) => f.confidence === "check").reduce((s, f) => s + f.estimatedRefund, 0) ?? 0;
  const auto = r?.autoSavings.reduce((s, a) => s + a.amount, 0) ?? 0;

  const scan = (email: boolean) =>
    run("Scanning", async () => {
      const res = await api<{ report: Report; emailStatus?: string }>("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshDeals: true, useAi: true, email }),
      });
      return `Scan done: ${res.report.findings.length} item(s) to look at.${res.emailStatus ? ` ${res.emailStatus}` : ""}`;
    });

  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <button className="btn" disabled={busy} onClick={() => scan(false)}>
          Run scan now
        </button>
        <button className="btn ghost" disabled={busy || !state.config.email} onClick={() => scan(true)}>
          Scan and email me
        </button>
        <span className="muted small">
          {r ? `Last scan ${new Date(r.generatedAt).toLocaleString()}` : "No scan yet."} The weekly scan runs Friday 9 PM
          Pacific on production.
        </span>
      </div>

      <div className="grid">
        <div className="stat">
          <div className="l">Likely refunds</div>
          <div className="v" style={{ color: "var(--good)" }}>{usd(firm)}</div>
        </div>
        <div className="stat">
          <div className="l">Worth checking</div>
          <div className="v">{usd(maybe)}</div>
        </div>
        <div className="stat">
          <div className="l">Already saved at checkout</div>
          <div className="v">{usd(auto)}</div>
        </div>
        <div className="stat">
          <div className="l">Items in window</div>
          <div className="v">{(r?.stats.costcoLinesInWindow ?? 0) + (r?.stats.targetItemsInWindow ?? 0)}</div>
        </div>
      </div>

      {r && r.findings.length === 0 && (
        <div className="card">Nothing to claim right now. Everything in your windows is at or below today&apos;s price.</div>
      )}
      {r?.findings.map((f) => <FindingCard key={f.id} f={f} today={state.today} />)}

      {r && r.autoSavings.length > 0 && (
        <details className="card">
          <summary>
            <b>Instant savings you already got</b> <span className="muted">({r.autoSavings.length} lines)</span>
          </summary>
          <table style={{ marginTop: 8 }}>
            <tbody>
              {r.autoSavings.map((a, i) => (
                <tr key={i}>
                  <td>{a.name}</td>
                  <td className="muted">{a.date}</td>
                  <td className="num">{usd(a.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {r && r.notes.length > 0 && (
        <div className="card small muted">
          {r.notes.map((n, i) => (
            <div key={i}>{n}</div>
          ))}
        </div>
      )}
      {!r && (
        <div className="card">
          <h2>Getting started</h2>
          <ol className="steps">
            <li>Import your Costco receipts on the <b>Costco receipts</b> tab.</li>
            <li>Paste this month&apos;s Costco savings page on the <b>Deals</b> tab.</li>
            <li>Add recent Target purchases on the <b>Target purchases</b> tab.</li>
            <li>Come back here and run a scan.</li>
          </ol>
        </div>
      )}
    </>
  );
}

function counterScript(f: Finding) {
  if (f.retailer === "costco")
    return `Hi, I bought item ${f.itemNumber} on ${f.purchaseDate} for ${usd(f.paidUnitPrice)}${
      f.qty > 1 ? ` each (x${f.qty})` : ""
    } and it's now ${usd(f.newUnitPrice)}. Could I get a price adjustment? Here's my receipt.`;
  return `Hi, I bought this on ${f.purchaseDate} (TCIN ${f.tcin}) for ${usd(f.paidUnitPrice)} and Target.com has it at ${usd(
    f.newUnitPrice,
  )} now. Could you match the price under the Price Match Guarantee?`;
}

function FindingCard({ f, today }: { f: Finding; today: string }) {
  const left = daysLeft(f.deadline, today);
  return (
    <div className="card finding">
      <div>
        <div className="row" style={{ gap: 6, marginBottom: 4 }}>
          <span className={`pill ${f.retailer}`}>{f.retailer}</span>
          <span className={`pill ${f.confidence}`}>{f.confidence}</span>
          <span className="muted small">
            {f.itemNumber ? `Item ${f.itemNumber}` : `TCIN ${f.tcin}`} · bought {f.purchaseDate} · claim by {f.deadline} (
            {left} day{left === 1 ? "" : "s"} left)
          </span>
        </div>
        <h3>{f.name}</h3>
        <div className="small">
          Paid {usd(f.paidUnitPrice)}
          {f.qty > 1 ? ` × ${f.qty}` : ""} → now {usd(f.newUnitPrice)}. {f.reason}{" "}
          {f.evidenceLink && (
            <a href={f.evidenceLink} target="_blank" rel="noreferrer">
              Source
            </a>
          )}
        </div>
        <div className="script">
          {counterScript(f)}{" "}
          <button className="link" onClick={() => navigator.clipboard.writeText(counterScript(f))}>
            copy
          </button>
        </div>
      </div>
      <div className="refund">{usd(f.estimatedRefund)}</div>
    </div>
  );
}

/* ---------------- Costco ---------------- */

function Costco({ state, busy, run }: TabProps) {
  const [open, setOpen] = useState<string | null>(null);
  const windowStart = addDays(state.today, -30);

  const upload = (file: File) =>
    run("Importing receipts", async () => {
      const text = await file.text();
      const res = await api<{ parsed: number; added: number; total: number }>("/api/costco/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: text,
      });
      return `Read ${res.parsed} receipts, ${res.added} new. ${res.total} stored.`;
    });

  return (
    <>
      <div className="card">
        <h2>Import receipts with TCRD</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          TechStud&apos;s Costco Receipt Downloader runs in your own browser while you&apos;re signed in to costco.com and
          saves up to 3 years of in-warehouse receipts as JSON, with exact item numbers and every instant-savings line.
          Only item data is kept here; membership and payment details are dropped on import.
        </p>
        <ol className="steps small">
          <li>
            Sign in at <a href="https://www.costco.com" target="_blank" rel="noreferrer">costco.com</a> and open{" "}
            <b>Orders &amp; Purchases → Warehouse</b>.
          </li>
          <li>
            Follow the steps on the{" "}
            <a href="https://techstud.github.io/TCRDD/Downloader" target="_blank" rel="noreferrer">
              TCRD page
            </a>{" "}
            (paste its script into the browser console). Read the script first if you like; it&apos;s short.
          </li>
          <li>It downloads <code>Costco_In-Warehouse_Receipts_….json</code>. Upload that file here. Re-uploading is safe; duplicates merge.</li>
        </ol>
        <label className="btn">
          Upload TCRD JSON
          <input
            type="file"
            accept="application/json,.json"
            hidden
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
        </label>{" "}
        {state.receipts.length > 0 && (
          <button
            className="link small"
            onClick={() =>
              confirm("Delete all stored Costco receipts?") &&
              run("Deleting", async () => {
                await api("/api/costco/receipts", { method: "DELETE" });
              })
            }
          >
            delete all
          </button>
        )}
      </div>

      {state.receipts.length > 0 && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Warehouse</th>
                <th>Type</th>
                <th className="num">Items</th>
                <th className="num">Instant savings</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {state.receipts.slice(0, 60).map((r) => {
                const saved = r.lines.reduce((s, l) => s + l.discount, 0);
                const inWindow = r.date >= windowStart;
                return (
                  <Fragment key={r.id}>
                    <tr onClick={() => setOpen(open === r.id ? null : r.id)} style={{ cursor: "pointer" }}>
                      <td>
                        {r.date} {inWindow && <span className="pill confirmed">in window</span>}
                      </td>
                      <td>{r.warehouse}</td>
                      <td className="muted">{r.type}</td>
                      <td className="num">{r.lineCount}</td>
                      <td className="num">{saved ? usd(saved) : ""}</td>
                      <td className="num">{usd(r.total)}</td>
                    </tr>
                    {open === r.id && (
                      <tr>
                        <td colSpan={6}>
                          <table>
                            <tbody>
                              {r.lines.map((l, i) => (
                                <tr key={i}>
                                  <td className="muted">{l.itemNumber}</td>
                                  <td>{l.name}</td>
                                  <td className="num">{l.qty}</td>
                                  <td className="num">{usd(l.unitPrice)}</td>
                                  <td className="num">{l.discount ? `−${usd(l.discount)}` : ""}</td>
                                  <td className="num">{usd(l.paidUnitPrice)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {state.receipts.length > 60 && <p className="small muted">Showing the 60 most recent.</p>}
        </div>
      )}
    </>
  );
}

/* ---------------- Target ---------------- */

interface DraftItem {
  name: string;
  tcin?: string;
  dpci?: string;
  qty: number;
  paidUnitPrice: number;
  date: string;
  channel: "store" | "online" | "unknown";
  orderRef?: string;
}

function Target({ state, busy, run }: TabProps) {
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const windowStart = addDays(state.today, -14);

  const extract = () =>
    run("Reading with AI", async () => {
      const form = new FormData();
      if (text) form.set("text", text);
      if (file) form.set("file", file);
      const res = await api<{ items: DraftItem[] }>("/api/target/extract", { method: "POST", body: form });
      setDraft(res.items);
      return `Found ${res.items.length} item(s). Check them, add any missing TCINs, then save.`;
    });

  const saveDraft = () =>
    run("Saving", async () => {
      const res = await api<{ added: number }>("/api/target/purchases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      setDraft([]);
      setText("");
      setFile(null);
      return `Saved ${res.added} Target item(s).`;
    });

  const edit = (i: number, patch: Partial<DraftItem>) =>
    setDraft((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <>
      <div className="card">
        <h2>Add Target purchases</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Target matches its own lower price (Target.com, your store, or a Circle deal) within 14 days of purchase. Paste an
          order confirmation email, the text of an order on target.com/orders, or attach a receipt photo or PDF. AI pulls out
          the items; you review before anything is saved. Online orders usually include TCINs; for store receipts, paste the
          product&apos;s target.com link in the TCIN box.
        </p>
        <textarea placeholder="Paste order email or order details…" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row" style={{ marginTop: 8 }}>
          <label className="btn ghost">
            {file ? file.name : "Attach receipt image or PDF"}
            <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button className="btn" disabled={busy || (!text && !file)} onClick={extract}>
            Read items
          </button>
          <button
            className="link small"
            onClick={() =>
              setDraft((d) => [...d, { name: "", qty: 1, paidUnitPrice: 0, date: state.today, channel: "unknown" }])
            }
          >
            or add one by hand
          </button>
        </div>
      </div>

      {draft.length > 0 && (
        <div className="card">
          <h2>Review before saving</h2>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>TCIN or target.com link</th>
                <th className="num">Paid each</th>
                <th className="num">Qty</th>
                <th>Date</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.map((d, i) => (
                <tr key={i}>
                  <td>
                    <input value={d.name} onChange={(e) => edit(i, { name: e.target.value })} style={{ width: "100%" }} />
                    {d.dpci && <div className="small muted">DPCI {d.dpci}</div>}
                  </td>
                  <td>
                    <input value={d.tcin ?? ""} placeholder="A-12345678" onChange={(e) => edit(i, { tcin: e.target.value })} />
                  </td>
                  <td className="num">
                    <input
                      type="number"
                      step="0.01"
                      value={d.paidUnitPrice}
                      onChange={(e) => edit(i, { paidUnitPrice: Number(e.target.value) })}
                      style={{ width: 90 }}
                    />
                  </td>
                  <td className="num">
                    <input type="number" value={d.qty} onChange={(e) => edit(i, { qty: Number(e.target.value) })} style={{ width: 60 }} />
                  </td>
                  <td>
                    <input type="date" value={d.date} onChange={(e) => edit(i, { date: e.target.value })} />
                  </td>
                  <td>
                    <button className="link" onClick={() => setDraft((x) => x.filter((_, j) => j !== i))}>
                      remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" disabled={busy} onClick={saveDraft}>
              Save {draft.length} item(s)
            </button>
            <button className="link" onClick={() => setDraft([])}>
              discard
            </button>
          </div>
        </div>
      )}

      {state.purchases.length > 0 && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Item</th>
                <th>TCIN</th>
                <th className="num">Paid each</th>
                <th className="num">Days left</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.purchases.map((p) => {
                const left = daysLeft(addDays(p.date, 14), state.today);
                return (
                  <tr key={p.id} className={p.date < windowStart ? "muted" : ""}>
                    <td>{p.date}</td>
                    <td>
                      {p.name}
                      {p.qty > 1 ? ` ×${p.qty}` : ""}
                    </td>
                    <td>
                      {p.tcin ? (
                        <a href={`https://www.target.com/p/-/A-${p.tcin}`} target="_blank" rel="noreferrer">
                          {p.tcin}
                        </a>
                      ) : (
                        <TcinFixer id={p.id} run={run} />
                      )}
                    </td>
                    <td className="num">{usd(p.paidUnitPrice)}</td>
                    <td className="num">{left >= 0 ? left : "closed"}</td>
                    <td>
                      <button
                        className="link small"
                        onClick={() =>
                          run("Removing", async () => {
                            await api(`/api/target/purchases?id=${p.id}`, { method: "DELETE" });
                          })
                        }
                      >
                        remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function TcinFixer({ id, run }: { id: string; run: Runner }) {
  const [v, setV] = useState("");
  return (
    <span className="row" style={{ gap: 4 }}>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="paste link" style={{ width: 120 }} />
      <button
        className="link small"
        disabled={!v}
        onClick={() =>
          run("Saving TCIN", async () => {
            await api("/api/target/purchases", {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ id, tcin: v }),
            });
          })
        }
      >
        set
      </button>
    </span>
  );
}

/* ---------------- Deals ---------------- */

const DEAL_PAGES = [
  ["Warehouse Savings (monthly coupon book)", "https://www.costco.com/warehouse-savings.html"],
  ["Hot Buys", "https://www.costco.com/warehouse-hot-buys.html"],
  ["Weekly Warehouse Insider", "https://www.costco.com/c/-/weekly-warehouse-insider.html"],
];

function Deals({ state, busy, run }: TabProps) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(DEAL_PAGES[0][1]);
  const [filter, setFilter] = useState("");

  const paste = () =>
    run("Reading deals", async () => {
      const res = await api<{ parsed: number; withItemNumbers: number; validTo: string | null }>("/api/deals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, sourceUrl: page }),
      });
      setText("");
      return `Added ${res.parsed} deals (${res.withItemNumbers} with item numbers)${res.validTo ? `, valid through ${res.validTo}` : ""}.`;
    });

  const shown = state.deals.filter((d) => !filter || `${d.name} ${d.itemNumbers.join(" ")}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <div className="card">
        <h2>Add Costco deals</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Costco usually blocks automated requests, so the dependable way is to copy the page yourself. It takes ten seconds
          and the page doesn&apos;t need you to be signed in.
        </p>
        <ol className="steps small">
          <li>
            Open{" "}
            <select value={page} onChange={(e) => setPage(e.target.value)}>
              {DEAL_PAGES.map(([label, url]) => (
                <option key={url} value={url}>
                  {label}
                </option>
              ))}
            </select>{" "}
            <a href={page} target="_blank" rel="noreferrer">
              on costco.com
            </a>{" "}
            and scroll to the bottom so every tile loads.
          </li>
          <li>Select all (Cmd/Ctrl+A), copy (Cmd/Ctrl+C), and paste below.</li>
        </ol>
        <textarea placeholder="Paste the whole page here…" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" disabled={busy || text.length < 50} onClick={paste}>
            Add deals
          </button>
          {state.deals.length > 0 && (
            <button
              className="link small"
              onClick={() =>
                confirm("Clear all deals?") &&
                run("Clearing", async () => {
                  await api("/api/deals", { method: "DELETE" });
                })
              }
            >
              clear all
            </button>
          )}
        </div>
      </div>

      {state.deals.length > 0 && (
        <div className="card">
          <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ marginBottom: 8 }} />
          <table>
            <thead>
              <tr>
                <th>Deal</th>
                <th>Item #</th>
                <th className="num">Price</th>
                <th className="num">Off</th>
                <th>Valid</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id}>
                  <td>
                    {d.name}
                    <div className="small muted">{d.source}</div>
                  </td>
                  <td className="small">{d.itemNumbers.join(", ") || <span className="muted">varies</span>}</td>
                  <td className="num">{usd(d.salePrice)}</td>
                  <td className="num">{usd(d.savings)}</td>
                  <td className="small muted">
                    {d.validFrom ?? "?"} → {d.validTo ?? "?"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ---------------- Setup ---------------- */

function Setup({ state }: { state: State }) {
  return (
    <div className="card small">
      <h2>How this works</h2>
      <p>
        <b>Costco:</b> a purchase gets flagged when (1) one of your later receipts shows the same item number cheaper within 30
        days, which is the strongest proof you can bring to the counter, (2) a costco.com savings page lists that exact item
        number with savings, or (3) AI thinks a no-item-number deal is the same product (marked &quot;check&quot;).
      </p>
      <p>
        <b>Target:</b> items bought in the last 14 days with a TCIN get their current Target.com price checked. Prices can
        differ by store; set <code>TARGET_STORE_ID</code> to your store to check its price.
      </p>
      <h3>Status</h3>
      <ul>
        <li>Storage: {state.config.storage === "blob" ? "Vercel Blob (private)" : "local files (dev only)"}</li>
        <li>Weekly email: {state.config.email ? "on" : "off (set RESEND_API_KEY and REPORT_EMAIL)"}</li>
        <li>Target store: {state.config.targetStore ?? "default online pricing"}</li>
      </ul>
      <h3>Environment variables</h3>
      <ul>
        <li><code>APP_PASSWORD</code> sign-in password for this app</li>
        <li><code>CRON_SECRET</code> protects the weekly cron endpoint</li>
        <li><code>RESEND_API_KEY</code>, <code>REPORT_EMAIL</code>, <code>REPORT_FROM</code> weekly email (optional)</li>
        <li><code>TARGET_STORE_ID</code> your Target store number (optional)</li>
        <li><code>AI_MODEL</code> AI Gateway model, default <code>google/gemini-2.5-flash</code></li>
      </ul>
    </div>
  );
}
