"use client";

import React, { useMemo, useState } from "react";
import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  CheckCircle2,
  Coins,
  ExternalLink,
  Info,
  Layers,
  Loader2,
  Play,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { formatStroops, friendlyErrorMessage, shortenAddr } from "@/lib/stellar-browser";

const CIRCLE_CCTP = {
  domainId: 27,
  tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
};

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function encodeWAddress(contractId: string, sponsorId: bigint): string {
  const raw = StrKey.decodeContract(contractId);
  const payload = new Uint8Array(40);
  payload.set(raw, 0);
  new DataView(payload.buffer, 32, 8).setBigUint64(0, sponsorId, false);
  return StrKey.encodeMuxedContract(payload);
}

// -----------------------------------------------------------------------------
// 1. Cross-Chain Transfer Panel (Circle CCTP)
// -----------------------------------------------------------------------------

export function CctpBridgePanel({ mainContractId }: { mainContractId: string }) {
  const [recipient, setRecipient] = useState<string>(() => Keypair.random().publicKey());
  const [amountInput, setAmountInput] = useState<string>("100.00");
  const [sponsorIdInput, setSponsorIdInput] = useState<string>("1");

  const preview = useMemo(() => {
    try {
      if (!StrKey.isValidEd25519PublicKey(recipient.trim())) {
        return { error: "Please enter a valid Stellar wallet address (starts with G)." };
      }
      const parsedFloat = Number(amountInput);
      if (Number.isNaN(parsedFloat) || parsedFloat <= 0) {
        return { error: "Please enter a positive USDC amount." };
      }
      const amount6 = BigInt(Math.round(parsedFloat * 1_000_000));
      const amount7 = amount6 * 10n;
      const sponsorId =
        sponsorIdInput.trim() === "" ? null : BigInt(Math.max(0, Number(sponsorIdInput)));

      const vec = xdr.ScVal.scvVec([
        new Address(mainContractId).toScVal(),
        xdr.ScVal.scvSymbol("on_cctp_receive"),
        new Address(recipient.trim()).toScVal(),
        nativeToScVal(amount6, { type: "i128" }),
        sponsorId === null ? xdr.ScVal.scvVoid() : nativeToScVal(sponsorId, { type: "u64" }),
      ]);
      const raw = new Uint8Array(vec.toXDR());
      return {
        error: null,
        displayAmount: parsedFloat.toFixed(2),
        amount6: amount6.toString(),
        amount7: amount7.toString(),
        base64: bytesToBase64(raw),
      };
    } catch (e) {
      return { error: friendlyErrorMessage(e) };
    }
  }, [mainContractId, recipient, amountInput, sponsorIdInput]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2 text-cyan-300">
          <Layers className="h-5 w-5" />
          <h2 className="text-lg font-bold text-white">
            Send USDC From Ethereum or Base to an Empty Stellar Wallet
          </h2>
        </div>
        <p className="mt-2 text-sm text-slate-300">
          When you send USDC from another blockchain (like Ethereum or Base via Circle), Stellar normally rejects it if your destination wallet isn&apos;t set up yet.
          Landpad receives the transfer into a safe holding vault and automatically converts Ethereum&apos;s 6-decimal USDC format into Stellar&apos;s 7-decimal format so not a single cent is lost.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-400">
              Destination Stellar Wallet (Works Even If Brand-New & Empty)
            </label>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-400">Amount to Send (USDC)</label>
            <input
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 max-w-xs">
          <label className="text-xs font-medium text-slate-400">
            Partner App Sponsor ID (optional — leave blank for standard setup)
          </label>
          <input
            value={sponsorIdInput}
            onChange={(e) => setSponsorIdInput(e.target.value)}
            placeholder="1"
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        {preview.error ? (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {preview.error}
          </div>
        ) : (
          <div className="mt-5 space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="text-slate-400">Amount Sent from Ethereum / Base</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-amber-300">
                  ${preview.displayAmount} USDC ({preview.amount6} raw units)
                </div>
              </div>
              <div>
                <div className="text-slate-400">Exact Amount Held on Stellar</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-300">
                  ${preview.displayAmount} USDC ({preview.amount7} Stellar units)
                </div>
              </div>
            </div>
            <div>
              <div className="text-slate-400">Ready-to-Use Circle Transfer Attachment</div>
              <div className="mt-1 break-all rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-cyan-200">
                {preview.base64}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Official Circle Testnet Contracts */}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          { label: "Circle Transfer Forwarder (Testnet)", id: CIRCLE_CCTP.cctpForwarder },
          { label: "Circle Token Bridge (Testnet)", id: CIRCLE_CCTP.tokenMessengerMinter },
          { label: "Circle Message Verifier (Testnet)", id: CIRCLE_CCTP.messageTransmitter },
        ].map((c) => (
          <a
            key={c.id}
            href={`https://lab.stellar.org/r/testnet/contract/${c.id}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/50 p-4 transition hover:border-cyan-500/50"
          >
            <div>
              <div className="text-xs font-semibold text-white">{c.label}</div>
              <div className="mt-1 font-mono text-[11px] text-slate-400">
                {shortenAddr(c.id, 8, 8)}
              </div>
            </div>
            <ExternalLink className="h-4 w-4 text-cyan-400" />
          </a>
        ))}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 2. Safety Tests Panel (6 Live On-Chain Protections)
// -----------------------------------------------------------------------------

interface AttackResult {
  testId: string;
  passed: boolean;
  expectedCode: string;
  actualOutput: string;
  contractId: string;
  usesMockOracle: boolean;
  explorerUrl: string;
  note: string;
}

const SAFETY_TESTS = [
  {
    id: "dust",
    title: "1. Tiny Deposit Protection ($0.05)",
    desc: "If someone sends too little USDC to cover wallet setup, Landpad blocks activation cleanly so your money is never trapped and can be refunded.",
    badge: "Live Main App",
    plainPass: "Protected: Too-small deposit was safely rejected and kept refundable.",
  },
  {
    id: "already-active",
    title: "2. No Double-Charging Active Wallets",
    desc: "Sends $1.00 USDC to an already-active wallet and delivers 100% ($1.00) with $0.00 setup fee.",
    badge: "Live Main App",
    plainPass: "Protected: Active wallet received 100% ($1.00 USDC) with $0.00 fee.",
  },
  {
    id: "oracle-spoof-stale",
    title: "3. Fake or Outdated Price Defense",
    desc: "Simulates one price feed reporting a fake $0.02 price and an outdated price—proving Landpad blocks both automatically.",
    badge: "Isolated Test Sandbox",
    plainPass: "Protected: Both the fake price ($0.02 vs $0.12) and the outdated price were blocked.",
  },
  {
    id: "empty-pool-tank",
    title: "4. Empty Pool Safety Net",
    desc: "If a partner app's funding tank is empty, activation stops safely without locking the user's USDC.",
    badge: "Live Main App",
    plainPass: "Protected: Empty funding tank was rejected cleanly; user USDC stayed safe.",
  },
  {
    id: "replay-unauth",
    title: "5. Double-Claim & Theft Prevention",
    desc: "Tries to claim an already-completed deposit a second time and proves it is permanently blocked.",
    badge: "Live Main App",
    plainPass: "Protected: Attempting to claim the same deposit twice was blocked.",
  },
  {
    id: "fee-cap-gov",
    title: "6. Fee-Hike Lock (Maximum Fee Limit)",
    desc: "Tries to raise the service fee to $0.90 (above the hard $0.50 limit) and proves the rule cannot be broken.",
    badge: "Live Main App",
    plainPass: "Protected: Raising the fee above the $0.50 maximum was blocked on-chain.",
  },
] as const;

export function AttackLabPanel() {
  const [results, setResults] = useState<Record<string, AttackResult>>({});
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);

  const runSingle = async (testId: string) => {
    setRunningId(testId);
    try {
      const res = await fetch("/api/attack-lab", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ testId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Safety test could not finish.");
      setResults((prev) => ({ ...prev, [testId]: json as AttackResult }));
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [testId]: {
          testId,
          passed: false,
          expectedCode: "",
          actualOutput: friendlyErrorMessage(err),
          contractId: "",
          usesMockOracle: testId === "oracle-spoof-stale",
          explorerUrl: "",
          note: friendlyErrorMessage(err),
        },
      }));
    } finally {
      setRunningId(null);
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    for (const t of SAFETY_TESTS) {
      await runSingle(t.id);
    }
    setRunningAll(false);
  };

  return (
    <div className="space-y-6">
      {/* Honest Plain-English Transparency Note */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4 text-sm text-amber-100">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div>
          <span className="font-semibold text-amber-300">How these tests work:</span>{" "}
          Every button below runs a real check on Stellar Testnet. Test #3 uses a separate test price feed so we can safely simulate a fake or outdated price without touching the main app—while the{" "}
          <strong>1-Click Demo</strong> and all other tests run directly on the main app using live market prices.
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Live Safety & Protection Tests</h2>
          <p className="text-sm text-slate-400">
            Click any test below to prove live on Stellar Testnet that user funds cannot be stolen, double-charged, or trapped.
          </p>
        </div>
        <button
          onClick={runAll}
          disabled={runningAll || runningId !== null}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400 disabled:opacity-50"
        >
          {runningAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
          Run All 6 Safety Tests
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {SAFETY_TESTS.map((t) => {
          const r = results[t.id];
          const busy = runningId === t.id;
          return (
            <div key={t.id} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                    {t.badge}
                  </span>
                  <h3 className="mt-2 text-base font-semibold text-white">{t.title}</h3>
                </div>
                <button
                  onClick={() => runSingle(t.id)}
                  disabled={busy || runningAll}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  Run Test
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">{t.desc}</p>

              {r && (
                <div
                  className={`mt-4 space-y-1.5 rounded-xl border p-3 text-xs ${
                    r.passed
                      ? "border-emerald-500/40 bg-emerald-950/25"
                      : "border-rose-500/40 bg-rose-950/25"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      {r.passed ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          <span className="text-emerald-300">PROTECTED — TEST PASSED</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-rose-400" />
                          <span className="text-rose-300">NEEDS ATTENTION</span>
                        </>
                      )}
                    </span>
                    {r.explorerUrl && (
                      <a
                        href={r.explorerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-cyan-300 hover:underline"
                      >
                        View Proof <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="text-slate-200">{r.passed ? t.plainPass : r.actualOutput}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. Funding Pool & Rules Panel
// -----------------------------------------------------------------------------

interface PoolGovProps {
  mainContractId: string;
  pool: { totalPoolXlm: string; totalPoolUsdc: string; totalLpShares: string } | null;
  sponsorTank1Xlm: string | null;
  config: {
    serviceFeeUsdc: string;
    maxServiceFeeUsdc: string;
    maxOracleAgeSecs: string;
    maxOracleSpreadBps: number;
    governanceNonce: string;
    paused: boolean;
    pqEnabled: boolean;
  } | null;
}

export function ReservePoolGovPanel({
  mainContractId,
  pool,
  sponsorTank1Xlm,
  config,
}: PoolGovProps) {
  const [tankIdInput, setTankIdInput] = useState("1");

  const derivedW = useMemo(() => {
    try {
      const id = BigInt(Math.max(0, Number(tankIdInput || "0")));
      return encodeWAddress(mainContractId, id);
    } catch {
      return "Please enter a whole number (0 or higher).";
    }
  }, [mainContractId, tankIdInput]);

  return (
    <div className="space-y-6">
      {/* Community Setup Pool */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2">
          <Coins className="h-5 w-5 text-cyan-400" />
          <h2 className="text-lg font-bold text-white">
            Self-Sustaining Community XLM Pool
          </h2>
        </div>
        <p className="mt-1.5 text-sm text-slate-400">
          Instead of a single company losing money paying for everyone&apos;s wallet setup, anyone can supply XLM to this shared pool.
          Each time a new user activates a wallet, the pool supplies their 2.0 XLM and receives fair market value in USDC plus a small $0.10 fee. Contributors can withdraw their remaining XLM and earned USDC anytime.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">XLM Ready for New Wallets</div>
            <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">
              {pool ? `${formatStroops(pool.totalPoolXlm, 2)} XLM` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">USDC Earned by Pool</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">
              {pool ? `$${formatStroops(pool.totalPoolUsdc, 4)}` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">Active Pool Shares</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-200">
              {pool ? formatStroops(pool.totalLpShares, 2) : "..."}
            </div>
          </div>
        </div>
      </div>

      {/* Partner App Free-Welcome Tank Lookup */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <h3 className="text-base font-bold text-white">
          Partner App Free-Welcome Tank Lookup
        </h3>
        <p className="mt-1 text-sm text-slate-400">
          Any app on Stellar gets its own dedicated deposit address to pre-fund free ($0.00 fee) wallet setups for its users. Partner Tank #1 currently has{" "}
          <strong className="text-emerald-300">
            {sponsorTank1Xlm ? `${formatStroops(sponsorTank1Xlm, 2)} XLM` : "..."}
          </strong>{" "}
          available.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-4">
          <div>
            <label className="text-xs text-slate-400">Partner App ID</label>
            <input
              type="number"
              min={0}
              value={tankIdInput}
              onChange={(e) => setTankIdInput(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div className="md:col-span-3">
            <label className="text-xs text-slate-400">
              Dedicated Deposit Address for This Partner App
            </label>
            <div className="mt-1 break-all rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-cyan-300">
              {derivedW}
            </div>
          </div>
        </div>
      </div>

      {/* Fee Limits & Safety Rules */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <h3 className="text-base font-bold text-white">Built-In Fee Limits & Safety Rules</h3>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Current Service Fee</div>
            <div className="mt-1 font-mono text-base font-bold text-white">
              {config ? `$${formatStroops(config.serviceFeeUsdc, 2)} USDC` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Maximum Allowed Fee</div>
            <div className="mt-1 font-mono text-base font-bold text-emerald-300">
              {config ? `$${formatStroops(config.maxServiceFeeUsdc, 2)} USDC` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Max Price Difference</div>
            <div className="mt-1 font-mono text-base font-bold text-white">
              {config ? `${config.maxOracleSpreadBps / 100}%` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Settings Protection</div>
            <div className="mt-1 font-mono text-sm font-bold text-cyan-300">
              {config?.pqEnabled ? "Quantum-Safe Lock" : "Fee-Cap Protected"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Updates applied: {config?.governanceNonce ?? "0"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
