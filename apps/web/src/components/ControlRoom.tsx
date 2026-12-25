"use client";
import { useEffect, useState } from "react";
import {
  MAIN_CONTRACT_ID,
  activateAndClaim,
  connectVarial,
  createEmptyWallet,
  demoLand,
  getQuote,
  type Quote,
} from "@/lib/landpad-api";
import { CrossChain, SafetyTests, PoolRules } from "./ControlRoomTabs";

const EXPLORER = "https://stellar.expert/explorer/testnet";
const LAB = `https://lab.stellar.org/r/testnet/contract/${MAIN_CONTRACT_ID}`;
const BUNDLES = [
  { id: "standard", name: "Standard setup", tag: "2.0 XLM", note: "USDC enabled", xlm: 2.0 },
  { id: "usd-eur", name: "USD + Euro setup", tag: "2.5 XLM", note: "USDC and EURC enabled", xlm: 2.5 },
  { id: "sponsored", name: "Free app-sponsored setup", tag: "$0.00 fee", note: "A partner app pays for you", xlm: 2.0 },
];

function HeroPhone() {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI(x => (x + 1) % 4), 2600); return () => clearInterval(t); }, []);
  const on = i === 3;
  const caps = ["A friend sends you $10 USDC", "It lands in the Landpad vault. Nothing fails.", "Tap once to activate. 0 XLM needed.", "Active, funded and ready."];
  return (
    <div className="stage" aria-label="Animated example of a wallet being activated">
      <div className="phone">
        <div className="row"><i className="av" /><b>Account 1</b></div>
        <div className="bal">{on ? "$9.70" : "$0.00"}</div>
        <div className={"state" + (on ? " on" : "")}>{on ? "Wallet active" : "Empty wallet · not activated"}</div>
        <div className="tok"><span className="coin" style={{ background: "#2775ca" }}>$</span><span><b>USDC</b><small>{on ? "Enabled" : "Not enabled"}</small></span><b className="r">{on ? "$9.70" : "$0.00"}</b></div>
        <div className={"tok" + (on ? "" : " hide")}><span className="coin" style={{ background: "#141414" }}>✦</span><span><b>Stellar Lumens</b><small>Starter gas</small></span><b className="r">0.5 XLM</b></div>
        <div className={"tok" + (on ? "" : " hide")}><span className="coin" style={{ background: "#5b6cff" }}>€</span><span><b>EURC</b><small>Enabled</small></span><b className="r">$0.00</b></div>
      </div>
      <div className={"vault" + (i >= 2 ? " go" : "")}><small>Landpad vault</small><b style={{ display: "block", fontSize: 18 }}>$10.00 USDC</b><small>Holding safely</small></div>
      <div className="cap">{caps[i]}</div>
    </div>);
}

function Demo() {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [err, setErr] = useState(""); const [addr, setAddr] = useState(""); const [wst, setWst] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [copiedField, setCopiedField] = useState<"" | "addr" | "secret">("");
  const [b, setB] = useState(0); const [amt, setAmt] = useState(5);
  const [landingId, setLandingId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const [afterText, setAfterText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const copyValue = async (value: string, field: "addr" | "secret") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? "" : prev)), 1800);
    } catch {
      setErr("Could not copy to clipboard. Please copy it manually.");
    }
  };

  useEffect(() => {
    const recipe = BUNDLES[b].id === "usd-eur" ? "MultiAsset" : "Standard";
    const sponsored = BUNDLES[b].id === "sponsored";
    getQuote("1", recipe, sponsored).then(setQuote).catch(() => {});
  }, [b]);

  const guard = async (f: () => Promise<void>) => {
    setErr("");
    setBusy(true);
    try {
      await f();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    }
    setBusy(false);
  };

  const fee =
    BUNDLES[b].id === "sponsored"
      ? 0
      : quote && quote.totalFeeUsdc > 0
      ? quote.totalFeeUsdc
      : BUNDLES[b].xlm * (quote?.xlmPrice ?? 0.12) + 0.1;

  return (<>
    <div className="stats">
      <div className="stat"><small>Live XLM price (2 feeds)</small><b>{quote?.xlmPrice ? "$" + quote.xlmPrice.toFixed(4) : "—"}</b></div>
      <div className="stat"><small>Setup pool XLM</small><b>{quote?.poolXlm ?? "—"}</b></div>
      <div className="stat"><small>Free sponsor tank XLM</small><b>{quote?.tankXlm ? `${quote.tankXlm} XLM` : "—"}</b></div></div>
    {err && <div className="err" role="alert">{err}</div>}
    <div className="grid2">
      <div className="step"><h4>1. Destination wallet</h4><p>Start with a wallet that has nothing in it.</p>
        <div className="row">
          <button className="btn blue" disabled={busy} onClick={() => guard(async () => {
            setLandingId(null); setReceipt(null); setProof(null); setAfterText(null);
            setShowSecret(false); setCopiedField("");
            const w = await createEmptyWallet(); setAddr(w.address); setSecretKey(w.secretKey); setWst(w.statusText);
          })}>Create empty test wallet</button>
          <button className="btn ghost" disabled={busy} onClick={() => guard(async () => {
            setLandingId(null); setReceipt(null); setProof(null); setAfterText(null);
            setSecretKey(""); setShowSecret(false); setCopiedField("");
            const w = await connectVarial(); setAddr(w.address); setWst(w.statusText);
          })}>Connect Varial Wallet</button></div>
        {addr && (
          <>
            <div className="addr addr-row">
              <span>
                {addr.slice(0, 8)}…{addr.slice(-6)} ·{" "}
                <a href={`${EXPLORER}/account/${addr}`} target="_blank" rel="noopener">
                  View on explorer
                </a>
              </span>
              <button
                type="button"
                className="mini-btn"
                onClick={() => copyValue(addr, "addr")}
              >
                {copiedField === "addr" ? "Copied" : "Copy address"}
              </button>
            </div>
            <div className="chip" style={{ marginTop: 10 }}>{wst}</div>
            {secretKey && (
              <div className="key-box">
                <div className="key-head">
                  <small>Testnet secret key</small>
                  <div className="key-actions">
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => setShowSecret((v) => !v)}
                    >
                      {showSecret ? "Hide" : "Reveal"}
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => copyValue(secretKey, "secret")}
                    >
                      {copiedField === "secret" ? "Copied" : "Copy secret"}
                    </button>
                  </div>
                </div>
                <div className="key-val">
                  {showSecret ? secretKey : "•".repeat(32)}
                </div>
                <small className="key-note">
                  Import this key in Varial / Freighter (Testnet) to log in to this wallet.
                </small>
              </div>
            )}
          </>
        )}</div>
      <div className={"step" + (addr ? "" : " lock")}><h4>2. Choose your setup bundle</h4><p>The cost updates as you switch.</p>
        <div className="opts">{BUNDLES.map((x, n) => <button key={x.id} className="opt" aria-pressed={b === n} onClick={() => setB(n)}><b>{x.name}<span>{x.tag}</span></b><small>{x.note}</small></button>)}</div>
        <div className="res">Estimated setup cost: ${fee.toFixed(2)}</div></div>
      <div className={"step" + (addr ? "" : " lock")}><h4>3. Send test USDC to the vault</h4><p>It waits there safely until you activate.</p>
        <div className="row">{[3, 5, 10].map(a => <button key={a} className="opt" aria-pressed={amt === a} onClick={() => setAmt(a)}>${a}.00</button>)}</div>
        <button className="btn blue" style={{ marginTop: 14 }} disabled={busy} onClick={() => guard(async () => {
          setProof(null); setAfterText(null);
          const d = await demoLand(addr, amt, BUNDLES[b].id);
          setLandingId(d.landingId);
          setReceipt(d.explorerUrl ?? (d.txHash ? `${EXPLORER}/tx/${d.txHash}` : EXPLORER));
        })}>{busy ? "Working…" : "Send test USDC"}</button>
        {receipt && <div className="res">Vault receipt ready · <a href={receipt} target="_blank" rel="noopener">View receipt</a></div>}</div>
      <div className={"step" + (receipt ? "" : " lock")}><h4>4. Activate wallet &amp; claim USDC</h4><p>One transaction. No XLM needed.</p>
        <button className="btn blue cta" disabled={busy || !landingId} onClick={() => guard(async () => {
          if (!landingId) return;
          const res = await activateAndClaim({
            walletAddress: addr,
            landingId,
            bundle: BUNDLES[b].id,
          });
          setProof(res.explorerUrl);
          const xlmDisp = Number(res.afterSnap.xlm).toFixed(1);
          const usdcDisp = Number(res.afterSnap.usdc).toFixed(2);
          setAfterText(`Active · ${xlmDisp} XLM · $${usdcDisp} USDC`);
          setWst("Wallet active");
          const recipe = BUNDLES[b].id === "usd-eur" ? "MultiAsset" : "Standard";
          getQuote("1", recipe, BUNDLES[b].id === "sponsored").then(setQuote).catch(() => {});
        })}>{busy ? "Activating…" : "Activate wallet & claim USDC (0 XLM needed)"}</button>
        <div className="ba"><div><small>Before</small><br /><b>Empty · 0 XLM</b></div><span>→</span><div><small>After</small><br /><b>{afterText ?? "Active"}</b></div></div>
        {proof && <p><a href={proof} target="_blank" rel="noopener">View live proof</a></p>}</div>
    </div></>);
}

const TABS = ["1-Click Demo", "Cross-Chain Transfer", "Safety Tests (6 Live)", "Funding Pool & Rules"];
const CARDS = [["Receive", "USDC lands even if your wallet is brand new.", "$10.00", "Waiting in the vault. Nothing fails."], ["Activate", "Six exchange steps become a single tap.", "1 tap", "Activate · enable USDC · add 0.5 XLM · deliver"], ["Sponsored", "Apps fund a Free Welcome Tank for their users.", "$0.00", "When a partner app sponsors you."], ["Cross-chain", "Bring USDC in from Ethereum or Base.", "25.00 → 24.90", "Exact amounts before you send."], ["Safe by design", "No double charges. No fake prices. No double claims.", "6 of 6", "Run each protection live, on-chain."]];

export default function ControlRoom() {
  const [tab, setTab] = useState(0);
  return (<>
    <header className="hdr"><div className="wrap">
      <a className="logo" href="#top"><svg width="30" height="30" viewBox="0 0 30 30"><rect width="30" height="30" rx="9" fill="#0b4dff" /><path d="M8 11h14M10 16h10M13 21h4" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></svg>Landpad</a>
      <nav className="pill"><a href="#strip">What it does</a><a href="#try">Try it</a><a href={LAB} target="_blank" rel="noopener">Stellar Lab</a></nav>
      <div className="row"><span className="live"><i className="dot" />Live on Stellar Testnet</span><a className="btn" href="#try">Try the demo</a></div></div></header>
    <main id="top">
      <section className="wrap hero"><div>
        <h1 className="big-h">Your first USDC.<br />Zero XLM<br />needed.</h1>
        <p className="sub">The welcome mat for Stellar. Money lands safely, your wallet switches on, and everything arrives in one tap.</p>
        <div className="row"><a className="btn" href="#try">Try the 1-click demo</a><a className="btn ghost" href="#strip">See how it works</a></div></div>
        <HeroPhone /></section>
      <section className="sec" id="strip"><div className="wrap"><h2 className="sec-h">See what you can do<br />with Landpad</h2></div>
        <div className="strip">{CARDS.map(([t, p, big, s]) => <div className="sc" key={t}><div className="in"><div className="big" style={big.length > 8 ? { fontSize: 30 } : undefined}>{big}</div><span style={{ color: "var(--mute)" }}>{s}</span></div><h3>{t}</h3><p>{p}</p></div>)}</div></section>
      <section className="sec wrap" id="try"><h2 className="sec-h">Try it yourself,<br />right here.</h2>
        <div className="demo"><div className="tabs" role="tablist">{TABS.map((t, n) => <button key={t} role="tab" aria-selected={tab === n} onClick={() => setTab(n)}>{t}</button>)}</div>
          {tab === 0 && <Demo />}{tab === 1 && <CrossChain />}{tab === 2 && <SafetyTests />}{tab === 3 && <PoolRules />}</div></section>
      <section className="wrap"><div className="fin"><h2 className="sec-h">Give every new wallet a soft landing.</h2><p className="sub" style={{ margin: "0 auto 28px" }}>Plug Landpad into your app and your users pay $0.00 to get started.</p><a className="btn" href="#try">Try the demo</a></div></section>
    </main>
    <div className="wrap"><footer className="foot"><span>© 2026 Landpad · Running on Stellar Testnet</span><a href={LAB} target="_blank" rel="noopener">Contract on Stellar Lab</a></footer></div>
  </>);
}
