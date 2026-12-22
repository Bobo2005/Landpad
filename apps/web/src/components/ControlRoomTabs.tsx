"use client";
import { useEffect, useState } from "react";
import {
  CIRCLE_TESTNET_CONTRACTS,
  buildCircleAttachment,
  getQuote,
  runAttack,
  type Quote,
} from "@/lib/landpad-api";

export function CrossChain() {
  const [addr, setAddr] = useState("");
  const [amt, setAmt] = useState(25);
  const [sp, setSp] = useState("");
  const [copied, setCopied] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);

  useEffect(() => {
    getQuote("1", "Standard", false).then(setQuote).catch(() => {});
  }, []);

  const fee = sp.trim() ? 0 : quote?.totalFeeUsdc ?? 0.34;
  const { valid, attachment } = buildCircleAttachment(addr, amt, sp);

  return (
    <div className="grid2">
      <div className="step"><h4>Send from Ethereum or Base</h4><p>See exact amounts before you move anything.</p>
        <label>Destination Stellar wallet<input value={addr} onChange={e => { setAddr(e.target.value); setCopied(false); }} placeholder="G…" /></label>
        <label>USDC amount<input type="number" min={1} value={amt} onChange={e => { setAmt(+e.target.value); setCopied(false); }} /></label>
        <label>Partner app sponsor ID (optional)<input value={sp} onChange={e => { setSp(e.target.value); setCopied(false); }} /></label></div>
      <div className="step"><h4>Your transfer</h4><p>Copy the attachment into your Circle transfer.</p>
        <div className="res"><small>Ethereum / Base sends</small><div className="big">{amt.toFixed(2)} USDC</div>
          <small>Stellar receives (after wallet setup)</small><div className="big" style={{ color: "var(--blue)" }}>{Math.max(amt - fee, 0).toFixed(2)} USDC</div></div>
        <div className="addr">{attachment}</div>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn ghost" disabled={!valid} onClick={async () => { await navigator.clipboard.writeText(attachment); setCopied(true); }}>{copied ? "Copied" : "Copy attachment"}</button>
          {CIRCLE_TESTNET_CONTRACTS.map(c => (
            <a key={c.label} className="btn ghost" href={c.url} target="_blank" rel="noopener">{c.label}</a>
          ))}</div></div>
    </div>);
}

const TESTS = [
  ["Tiny deposit protection", "Deposits too small to cover setup are held, not lost."],
  ["No double-charging active wallets", "Wallets that are already active pay no setup cost."],
  ["Fake or outdated price defense", "A stale or manipulated price is rejected."],
  ["Empty pool safety net", "If the pool is empty, funds stay safe in the vault."],
  ["Double-claim prevention", "A deposit can be claimed only once."],
  ["Fee-hike lock", "The fee can’t jump above the allowed maximum."],
];
type R = { busy?: boolean; passed?: boolean; message?: string; url?: string };
export function SafetyTests() {
  const [r, setR] = useState<Record<number, R>>({});
  const run = async (n: number) => {
    setR(p => ({ ...p, [n]: { busy: true } }));
    try { const d = await runAttack(n); setR(p => ({ ...p, [n]: { passed: d.passed, message: d.message, url: d.explorerUrl } })); }
    catch (e: unknown) { setR(p => ({ ...p, [n]: { message: e instanceof Error ? e.message : "Test could not finish." } })); }
  };
  return (<>
    <div className="res" style={{ background: "var(--soft)" }}>Test 3 uses an isolated test price feed. Every other test and the 1-click demo run on the live main app.</div>
    <div className="row" style={{ marginTop: 16 }}><button className="btn blue" onClick={async () => { for (let i = 0; i < 6; i++) await run(i); }}>Run all 6 safety tests</button></div>
    <div className="t6">{TESTS.map(([t, d], n) => (
      <div className="t" key={n}><b>{t}</b><span style={{ color: "var(--mute)" }}>{d}</span>
        {r[n]?.passed && <span className="okb">PROTECTED · TEST PASSED</span>}
        {r[n]?.message && <span>{r[n].message}</span>}
        {r[n]?.url && <a href={r[n].url} target="_blank" rel="noopener">View proof</a>}
        <button className="btn ghost" disabled={r[n]?.busy} onClick={() => run(n)}>{r[n]?.busy ? "Running…" : "Run test"}</button></div>))}</div>
  </>);
}

export function PoolRules() {
  const [q, setQ] = useState<Quote | null>(null);
  const [id, setId] = useState("1");
  const [tank, setTank] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getQuote("1").then((d) => { setQ(d); setTank(d); }).catch(() => {});
  }, []);

  const v = (x: string | undefined, f = "—") => x ?? f;
  return (<>
    <div className="stats">
      <div className="stat"><small>XLM ready for new wallets</small><b>{v(q?.poolXlm)}</b></div>
      <div className="stat"><small>USDC earned by pool</small><b>{v(q?.poolUsdcEarned)}</b></div>
      <div className="stat"><small>Active pool shares</small><b>{v(q?.poolShares)}</b></div></div>
    <div className="step"><h4>Partner app Free Welcome Tank</h4><p>Look up a partner’s dedicated deposit address.</p>
      <label>Partner app ID<input type="number" min={0} value={id} onChange={e => setId(e.target.value)} /></label>
      <button className="btn blue" disabled={busy} onClick={async () => {
        setBusy(true);
        try { setTank(await getQuote(id || "0")); } catch { setTank(null); }
        setBusy(false);
      }}>{busy ? "Looking up…" : "Look up tank"}</button>
      {tank && <div className="res"><div className="addr">{v(tank.tankAddress)}</div><b>{v(tank.tankXlm)} XLM</b> in Tank #{id || "0"}</div>}</div>
    <div className="stats four">
      <div className="stat"><small>Current service fee</small><b>{v(q?.rules?.fee)}</b></div>
      <div className="stat"><small>Maximum allowed fee</small><b>{v(q?.rules?.maxFee)}</b></div>
      <div className="stat"><small>Max price difference</small><b>{v(q?.rules?.maxPriceDiff)}</b></div>
      <div className="stat"><small>Settings protection</small><b>{v(q?.rules?.settingsLock)}</b></div></div>
  </>);
}
