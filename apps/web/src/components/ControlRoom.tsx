"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Keypair } from "@stellar/stellar-sdk";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  Layers,
  Loader2,
  Rocket,
  ShieldAlert,
  Sparkles,
  Wallet,
  Zap,
} from "lucide-react";
import {
  HorizonAccountSnapshot,
  buildBrowserSponsoredClaimXdr,
  connectVarialWallet,
  fetchHorizonSnapshot,
  formatStroops,
  shortenAddr,
} from "@/lib/stellar-browser";
import {
  AttackLabPanel,
  CctpBridgePanel,
  ReservePoolGovPanel,
} from "@/components/ControlRoomTabs";

type RecipeMode = "Standard" | "MultiAsset" | "Sponsored";
type TabId = "hero" | "cctp" | "attack" | "pool";

interface QuotePayload {
  contractId: string;
  quote: {
    xlmNeeded: string;
    xlmPriceUsd7: string;
    xlmCostUsdc: string;
    serviceFeeUsdc: string;
    totalFeeUsdc: string;
    sponsored: boolean;
  };
  pool: {
    totalPoolXlm: string;
    totalPoolUsdc: string;
    totalLpShares: string;
  };
  sponsorTank1Xlm: string;
  config: {
    serviceFeeUsdc: string;
    maxServiceFeeUsdc: string;
    maxOracleAgeSecs: string;
    maxOracleSpreadBps: number;
    governanceNonce: string;
    paused: boolean;
    pqEnabled: boolean;
  };
}

interface LandReceipt {
  landingId: string;
  hash: string;
  explorerUrl: string;
  amountUsdc: number;
  sponsorId: string | null;
}

interface ActivateReceipt {
  hash: string;
  explorerUrl: string;
  functionName: string;
  returnValue: string | null;
}

const SAMPLE_W_TANK_1 = "WDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL24AAAAAAAAAAAAHL4G";

export default function ControlRoom() {
  const [activeTab, setActiveTab] = useState<TabId>("hero");

  // Wallet state
  const [ephemeralKp, setEphemeralKp] = useState<Keypair | null>(null);
  const [walletAddr, setWalletAddr] = useState<string>("");
  const [walletMode, setWalletMode] = useState<"ephemeral" | "varial" | null>(null);
  const [beforeSnap, setBeforeSnap] = useState<HorizonAccountSnapshot | null>(null);
  const [afterSnap, setAfterSnap] = useState<HorizonAccountSnapshot | null>(null);
  const [checkingWallet, setCheckingWallet] = useState(false);

  // Recipe & Quote state
  const [recipeMode, setRecipeMode] = useState<RecipeMode>("Standard");
  const [landAmount, setLandAmount] = useState<number>(5);
  const [quoteData, setQuoteData] = useState<QuotePayload | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [sponsorMeta, setSponsorMeta] = useState<{
    sponsorPublicKey: string;
    mainContractId: string;
    attackLabContractId: string;
  } | null>(null);

  // Execution state
  const [landingReceipt, setLandingReceipt] = useState<LandReceipt | null>(null);
  const [activateReceipt, setActivateReceipt] = useState<ActivateReceipt | null>(null);
  const [busyStep, setBusyStep] = useState<"land" | "activate" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchQuote = useCallback(async (mode: RecipeMode) => {
    setLoadingQuote(true);
    try {
      const recipe = mode === "MultiAsset" ? "MultiAsset" : "Standard";
      const sponsored = mode === "Sponsored" ? "true" : "false";
      const res = await fetch(`/api/quote?recipe=${recipe}&sponsored=${sponsored}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(await res.text());
      const json = (await res.json()) as QuotePayload;
      setQuoteData(json);
    } catch (err) {
      console.error("Quote fetch error:", err);
    } finally {
      setLoadingQuote(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/sponsor-tx")
      .then((r) => r.json())
      .then((d) => setSponsorMeta(d))
      .catch(console.error);
  }, []);

  useEffect(() => {
    fetchQuote(recipeMode);
  }, [recipeMode, fetchQuote]);

  const handleGenerateZeroXlmWallet = async () => {
    setErrorMsg(null);
    setLandingReceipt(null);
    setActivateReceipt(null);
    setAfterSnap(null);
    setCheckingWallet(true);
    try {
      const kp = Keypair.random();
      setEphemeralKp(kp);
      setWalletAddr(kp.publicKey());
      setWalletMode("ephemeral");
      const snap = await fetchHorizonSnapshot(kp.publicKey());
      setBeforeSnap(snap);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to inspect Horizon");
    } finally {
      setCheckingWallet(false);
    }
  };

  const handleConnectVarial = async () => {
    setErrorMsg(null);
    setLandingReceipt(null);
    setActivateReceipt(null);
    setAfterSnap(null);
    setCheckingWallet(true);
    try {
      const addr = await connectVarialWallet();
      setEphemeralKp(null);
      setWalletAddr(addr);
      setWalletMode("varial");
      const snap = await fetchHorizonSnapshot(addr);
      setBeforeSnap(snap);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to connect Varial wallet");
    } finally {
      setCheckingWallet(false);
    }
  };

  const handleLandUsdc = async () => {
    if (!walletAddr) return;
    setErrorMsg(null);
    setActivateReceipt(null);
    setAfterSnap(null);
    setBusyStep("land");
    try {
      const res = await fetch("/api/demo-land", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          recipient: walletAddr,
          amountUsdc: landAmount,
          sponsorId: recipeMode === "Sponsored" ? 1 : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "land_usdc failed");
      setLandingReceipt(json as LandReceipt);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to land USDC");
    } finally {
      setBusyStep(null);
    }
  };

  const handleAtomicActivate = async () => {
    if (!landingReceipt || !sponsorMeta) return;
    if (!ephemeralKp) {
      setErrorMsg(
        "Browser 1-tap auth signing is active for generated 0-XLM ephemeral wallets. Click 'Generate Brand-New 0-XLM Wallet' above to run the full 0-XLM atomic claim in 1 click."
      );
      return;
    }

    setErrorMsg(null);
    setBusyStep("activate");
    try {
      const currentSnap = await fetchHorizonSnapshot(walletAddr);
      const isAlreadyActive = currentSnap.exists && currentSnap.hasUsdcTrustline;
      const recipe: "Standard" | "MultiAsset" =
        recipeMode === "MultiAsset" ? "MultiAsset" : "Standard";

      const signedXdr = await buildBrowserSponsoredClaimXdr({
        contractId: sponsorMeta.mainContractId,
        sponsorPublicKey: sponsorMeta.sponsorPublicKey,
        recipientKeypair: ephemeralKp,
        landingId: landingReceipt.landingId,
        recipe,
        direct: isAlreadyActive,
      });

      const res = await fetch("/api/sponsor-tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transactionXdr: signedXdr }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Sponsored activation failed");

      setActivateReceipt(json as ActivateReceipt);
      const postSnap = await fetchHorizonSnapshot(walletAddr);
      setAfterSnap(postSnap);
      fetchQuote(recipeMode);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Atomic activation failed");
    } finally {
      setBusyStep(null);
    }
  };

  const mainContractId =
    quoteData?.contractId ??
    sponsorMeta?.mainContractId ??
    "CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC";

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070b14]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 shadow-lg shadow-cyan-500/20">
              <Rocket className="h-5 w-5 text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">Landpad</h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Protocol 30 Testnet Live
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Zero-XLM Atomic Onboarding & Programmable Arrival Protocol
              </p>
            </div>
          </div>

          <a
            href={`https://lab.stellar.org/r/testnet/contract/${mainContractId}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          >
            <span>Contract: {shortenAddr(mainContractId, 6, 6)}</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-6xl gap-1 px-6 pb-3">
          {[
            { id: "hero" as TabId, label: "Hero 1-Click Demo", icon: Zap },
            { id: "cctp" as TabId, label: "CCTP Bridge", icon: Layers },
            { id: "attack" as TabId, label: "Attack Lab (6 Live Tests)", icon: ShieldAlert },
            { id: "pool" as TabId, label: "Reserve Pool & Gov", icon: Coins },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {activeTab === "hero" && (
          <div className="space-y-6">
            {/* Hero Banner */}
            <section className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900/90 via-slate-900/60 to-cyan-950/30 p-6">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                    60-Second Live Testnet Verification
                  </p>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
                    Land USDC on a Brand-New <span className="text-cyan-400">0-XLM</span> Stellar Wallet in 1 Atomic Tx
                  </h2>
                  <p className="mt-2 text-sm text-slate-300">
                    Normally sending USDC to an uninitialized Stellar address fails (<code className="rounded bg-slate-800 px-1.5 py-0.5 text-rose-300">HTTP 404</code>).
                    Landpad catches incoming USDC in a Pending Vault, then uses Protocol 26 (<code className="text-cyan-300">CAP-0073</code>) + live Reflector & RedStone oracles + Protocol 30 (<code className="text-cyan-300">CAP-84 W...</code>) to activate the wallet, open trustlines, and deliver net USDC + starter gas atomically.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 text-center sm:min-w-[260px]">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-xs text-slate-400">Live XLM/USD</div>
                    <div className="mt-1 font-mono text-lg font-bold text-emerald-400">
                      {quoteData && !quoteData.quote.sponsored
                        ? `$${formatStroops(quoteData.quote.xlmPriceUsd7, 4)}`
                        : quoteData?.quote.sponsored
                        ? "$0.00 Fee"
                        : "..."}
                    </div>
                    <div className="text-[11px] text-slate-500">Reflector + RedStone</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                    <div className="text-xs text-slate-400">Reserve Pool</div>
                    <div className="mt-1 font-mono text-lg font-bold text-cyan-300">
                      {quoteData ? `${formatStroops(quoteData.pool.totalPoolXlm, 1)} XLM` : "..."}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Tank #1: {quoteData ? `${formatStroops(quoteData.sponsorTank1Xlm, 1)} XLM` : "..."}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {errorMsg && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* 4-Step Pipeline Grid */}
            <div className="grid gap-6 lg:grid-cols-2">
              {/* STEP 1: Wallet */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                    Step 1
                  </span>
                  {beforeSnap && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        beforeSnap.exists
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {beforeSnap.exists
                        ? `Horizon HTTP 200 — Active`
                        : `Horizon HTTP 404 — 0 XLM (Does Not Exist)`}
                    </span>
                  )}
                </div>
                <h3 className="mt-3 text-lg font-semibold text-white">
                  Generate a Brand-New 0-XLM Wallet
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Create a fresh random Stellar keypair right in your browser (zero extensions needed) or connect Varial / Freighter.
                </p>

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    onClick={handleGenerateZeroXlmWallet}
                    disabled={checkingWallet}
                    className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 disabled:opacity-50"
                  >
                    {checkingWallet ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Generate Brand-New 0-XLM Wallet
                  </button>
                  <button
                    onClick={handleConnectVarial}
                    disabled={checkingWallet}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Wallet className="h-4 w-4" />
                    Connect Varial / Freighter
                  </button>
                </div>

                {walletAddr && (
                  <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>
                        Recipient Address ({walletMode === "ephemeral" ? "Ephemeral 0-XLM" : "Varial"})
                      </span>
                      <a
                        href={`https://stellar.expert/explorer/testnet/account/${walletAddr}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                      >
                        Explorer <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <div className="mt-1 break-all font-mono text-xs text-slate-200">{walletAddr}</div>
                  </div>
                )}
              </div>

              {/* STEP 2: Arrival Recipe */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                    Step 2
                  </span>
                  {loadingQuote && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                      <Loader2 className="h-3 w-3 animate-spin" /> Live quote...
                    </span>
                  )}
                </div>
                <h3 className="mt-3 text-lg font-semibold text-white">Choose Arrival Recipe</h3>
                <p className="mt-1 text-sm text-slate-400">
                  Executed atomically inside the single activation transaction.
                </p>

                <div className="mt-4 grid gap-2.5">
                  {[
                    {
                      id: "Standard" as RecipeMode,
                      title: "Standard Recipe (2.0 XLM)",
                      desc: "Create account (1.0) + USDC trustline (0.5) + starter gas (0.5)",
                      badge: "Self-Sustaining Pool",
                    },
                    {
                      id: "MultiAsset" as RecipeMode,
                      title: "Multi-Asset Recipe (2.5 XLM)",
                      desc: "Create account + BOTH USDC & EURC trustlines + starter gas",
                      badge: "USDC + EURC",
                    },
                    {
                      id: "Sponsored" as RecipeMode,
                      title: "dApp-Sponsored Welcome ($0.00 Fee)",
                      desc: `2.0 XLM paid by CAP-84 W... Sponsor Tank #1 (${shortenAddr(SAMPLE_W_TANK_1, 6, 6)})`,
                      badge: "$0.00 Fee",
                    },
                  ].map((opt) => {
                    const selected = recipeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => setRecipeMode(opt.id)}
                        className={`flex items-start justify-between rounded-xl border p-3 text-left transition ${
                          selected
                            ? "border-cyan-500/60 bg-cyan-500/10"
                            : "border-slate-800 bg-slate-950/50 hover:border-slate-700"
                        }`}
                      >
                        <div>
                          <div className="text-sm font-semibold text-white">{opt.title}</div>
                          <div className="mt-0.5 text-xs text-slate-400">{opt.desc}</div>
                        </div>
                        <span className="ml-2 shrink-0 rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                          {opt.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Live Quote Strip */}
                {quoteData && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs">
                    <span className="text-slate-400">
                      Live On-Chain Quote ({formatStroops(quoteData.quote.xlmNeeded, 1)} XLM):
                    </span>
                    <span className="font-mono font-semibold text-emerald-300">
                      {quoteData.quote.sponsored
                        ? "$0.00 USDC (Sponsored by Tank #1)"
                        : `$${formatStroops(quoteData.quote.totalFeeUsdc, 4)} USDC ($${formatStroops(quoteData.quote.xlmCostUsdc, 4)} XLM + $${formatStroops(quoteData.quote.serviceFeeUsdc, 2)} fee)`}
                    </span>
                  </div>
                )}
              </div>

              {/* STEP 3: Safe Touchdown (land_usdc) */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                    Step 3
                  </span>
                  {landingReceipt && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Landed in Vault (#{landingReceipt.landingId})
                    </span>
                  )}
                </div>
                <h3 className="mt-3 text-lg font-semibold text-white">
                  Land USDC into Pending Vault
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Sends real Circle Testnet USDC to your recipient without reverting—even though the wallet is still <code className="text-rose-300">404</code>.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                    {[3, 5, 10].map((amt) => (
                      <button
                        key={amt}
                        onClick={() => setLandAmount(amt)}
                        className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition ${
                          landAmount === amt
                            ? "bg-slate-800 text-cyan-300"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        ${amt}.00
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={handleLandUsdc}
                    disabled={!walletAddr || busyStep !== null}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyStep === "land" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowRight className="h-4 w-4" />
                    )}
                    Land {landAmount}.00 USDC on Testnet
                  </button>
                </div>

                {landingReceipt && (
                  <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-300">
                        PendingLanding #{landingReceipt.landingId} ({landingReceipt.amountUsdc}.00 USDC)
                      </span>
                      <a
                        href={landingReceipt.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-cyan-300 hover:underline"
                      >
                        Stellar Expert <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400">
                      tx: {shortenAddr(landingReceipt.hash, 12, 12)}
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 4: 1-Tap Atomic Activate */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                    Step 4
                  </span>
                  {activateReceipt && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Activated Atomically!
                    </span>
                  )}
                </div>
                <h3 className="mt-3 text-lg font-semibold text-white">
                  1-Tap Atomic Activation (0 XLM)
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  Recipient signs 1 Soroban auth entry in-browser; <code className="text-cyan-300">/api/sponsor-tx</code> pays the network fee and creates the account + trustlines + USDC delivery in 1 tx.
                </p>

                <div className="mt-4">
                  <button
                    onClick={handleAtomicActivate}
                    disabled={!landingReceipt || busyStep !== null}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-cyan-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {busyStep === "activate" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Signing & Submitting Atomic Protocol 30 Tx...
                      </>
                    ) : (
                      <>
                        <Zap className="h-4 w-4" />
                        1-Tap Atomic Activate (0 XLM Required)
                      </>
                    )}
                  </button>
                </div>

                {activateReceipt && afterSnap && (
                  <div className="mt-4 space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-300">
                        {activateReceipt.functionName} Confirmed!
                      </span>
                      <a
                        href={activateReceipt.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-cyan-300 hover:underline"
                      >
                        View Atomic Tx <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div className="rounded-lg bg-slate-950/70 p-2.5">
                        <div className="text-[11px] text-slate-400">BEFORE</div>
                        <div className="mt-0.5 font-mono font-semibold text-rose-300">
                          HTTP {beforeSnap?.httpStatus ?? 404} · 0 XLM
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-950/70 p-2.5">
                        <div className="text-[11px] text-slate-400">AFTER (1 ATOMIC TX)</div>
                        <div className="mt-0.5 font-mono font-semibold text-emerald-300">
                          HTTP {afterSnap.httpStatus} · {Number(afterSnap.xlm).toFixed(1)} XLM ·{" "}
                          {Number(afterSnap.usdc).toFixed(4)} USDC
                        </div>
                        <div className="mt-0.5 text-[11px] text-cyan-300">
                          Trustlines: {afterSnap.hasUsdcTrustline ? "USDC ✓" : ""}{" "}
                          {afterSnap.hasEurcTrustline ? "EURC ✓" : ""}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "cctp" && <CctpBridgePanel mainContractId={mainContractId} />}
        {activeTab === "attack" && <AttackLabPanel />}
        {activeTab === "pool" && (
          <ReservePoolGovPanel
            mainContractId={mainContractId}
            pool={quoteData?.pool ?? null}
            sponsorTank1Xlm={quoteData?.sponsorTank1Xlm ?? null}
            config={quoteData?.config ?? null}
          />
        )}
      </main>
    </div>
  );
}
