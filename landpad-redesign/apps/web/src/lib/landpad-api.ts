// ONE place that talks to your existing backend. Adapt field names here only.
// Everything marked ADAPT is a guess at your route's JSON shape.
export type Quote = { xlmPrice?: number; poolXlm?: number; tankXlm?: number; [k: string]: unknown };
async function j<T>(rp: Promise<Response>): Promise<T> {
  const r = await rp;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any).error || "Something went wrong. Please try again.");
  return d as T;
}
export const getQuote = (partnerId?: string) =>
  j<Quote>(await_(fetch(`/api/quote${partnerId ? `?partnerId=${encodeURIComponent(partnerId)}` : ""}`))); // ADAPT params
export const demoLand = (destination: string, amount: number, bundle: string) =>
  j<{ txHash?: string; explorerUrl?: string }>(await_(fetch("/api/demo-land", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ destination, amount, bundle }) }))); // ADAPT body
export const getSponsorKey = () => j<{ sponsorKey?: string }>(await_(fetch("/api/sponsor-tx")));
export const sponsorTx = (xdr: string) =>
  j<{ txHash?: string; explorerUrl?: string }>(await_(fetch("/api/sponsor-tx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ xdr }) }))); // ADAPT body
export const runAttack = (test: number) =>
  j<{ passed?: boolean; message?: string; explorerUrl?: string }>(await_(fetch("/api/attack-lab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ test }) }))); // ADAPT body
function await_(p: Promise<Response>) { return p; }

// Wallet helpers: wraps your untouched lib/stellar-browser.ts.
// ADAPT the exported function names to match that file.
export async function createEmptyWallet(): Promise<string> {
  const sb: any = await import("./stellar-browser");
  const w = await (sb.generateTestWallet ?? sb.createWallet)(); // ADAPT
  return w.publicKey ?? w.address;
}
export async function connectVarial(): Promise<string> {
  const sb: any = await import("./stellar-browser");
  return await (sb.connectVarial ?? sb.connectWallet)(); // ADAPT
}
