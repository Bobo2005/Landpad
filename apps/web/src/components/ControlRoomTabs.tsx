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
import { formatStroops, shortenAddr } from "@/lib/stellar-browser";

const CIRCLE_CCTP = {
  domainId: 27,
  tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
};

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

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
// 1. CCTP Bridge Panel (Circle Domain 27 Hook Inspector)
// -----------------------------------------------------------------------------

export function CctpBridgePanel({ mainContractId }: { mainContractId: string }) {
  const [recipient, setRecipient] = useState<string>(() => Keypair.random().publicKey());
  const [amount6Input, setAmount6Input] = useState<string>("100.000000");
  const [sponsorIdInput, setSponsorIdInput] = useState<string>("1");

  const hookPreview = useMemo(() => {
    try {
      if (!StrKey.isValidEd25519PublicKey(recipient.trim())) {
        return { error: "Enter a valid Stellar G... recipient address." };
      }
      const parsedFloat = Number(amount6Input);
      if (Number.isNaN(parsedFloat) || parsedFloat <= 0) {
        return { error: "Enter a positive EVM USDC amount (6 decimals)." };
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
        amount6: amount6.toString(),
        amount7: amount7.toString(),
        hex: "0x" + bytesToHex(raw),
        base64: bytesToBase64(raw),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Encoding error" };
    }
  }, [mainContractId, recipient, amount6Input, sponsorIdInput]);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2 text-cyan-300">
          <Layers className="h-5 w-5" />
          <h2 className="text-lg font-bold text-white">
            Circle CCTP Stellar Hook Inspector (Domain {CIRCLE_CCTP.domainId})
          </h2>
        </div>
        <p className="mt-2 text-sm text-slate-300">
          Circle’s official Stellar CCTP forwarder requires destinations to hold a USDC trustline.
          By routing CCTP transfers to Landpad’s <code className="text-cyan-300">on_cctp_receive</code> hook,
          6-decimal EVM USDC is safely scaled (<code className="text-cyan-300">* 10</code>) to 7-decimal Stellar USDC and held in the Pending Vault—never reverting on a `0 XLM` MetaMask Stellar address.
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="text-xs font-medium text-slate-400">
              Destination Stellar G... Address (Even Uninitialized 0-XLM)
            </label>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-400">EVM USDC (6 Decimals)</label>
            <input
              value={amount6Input}
              onChange={(e) => setAmount6Input(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 max-w-xs">
          <label className="text-xs font-medium text-slate-400">
            Optional Sponsor Tank ID (blank = Reserve Pool)
          </label>
          <input
            value={sponsorIdInput}
            onChange={(e) => setSponsorIdInput(e.target.value)}
            placeholder="1"
            className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        {hookPreview.error ? (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {hookPreview.error}
          </div>
        ) : (
          <div className="mt-5 space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="text-slate-400">EVM / CCTP Input (10^6 units)</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-amber-300">
                  {hookPreview.amount6}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Stellar Native Output (10^7 stroops, checked * 10)</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-emerald-300">
                  {hookPreview.amount7}
                </div>
              </div>
            </div>
            <div>
              <div className="text-slate-400">XDR Hook Payload (Base64 for CctpForwarder)</div>
              <div className="mt-1 break-all rounded-lg bg-slate-900 p-2.5 font-mono text-[11px] text-cyan-200">
                {hookPreview.base64}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Official Circle Testnet Contracts */}
      <div className="grid gap-3 md:grid-cols-3">
        {[
          { label: "Circle CctpForwarder (Hook)", id: CIRCLE_CCTP.cctpForwarder },
          { label: "Circle TokenMessengerMinter", id: CIRCLE_CCTP.tokenMessengerMinter },
          { label: "Circle MessageTransmitter", id: CIRCLE_CCTP.messageTransmitter },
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
// 2. Attack Lab Panel (6 Live On-Chain Adversarial Tests)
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

const ATTACK_TESTS = [
  {
    id: "dust",
    title: "1. Dust Deposit Trap (0.05 USDC)",
    desc: "Lands 0.05 USDC (< $0.34 activation fee) and proves claim_and_activate rejects #5 while preserving refundability.",
    badge: "Main Contract · Live Oracles",
  },
  {
    id: "already-active",
    title: "2. Already-Active Zero Double-Charge",
    desc: "Verifies $0.00 activation fee fast-path (claim_direct / SponsorTank) with live confirmed Stellar Expert proof.",
    badge: "Main Contract · Live",
  },
  {
    id: "oracle-spoof-stale",
    title: "3. Single-Oracle Spoof ($0.02 vs $0.12) & Stale Feed",
    desc: "Triggers live #7 OracleSpreadTooHigh and #6 OracleStale rejections on-chain, then restores healthy feeds.",
    badge: "Attack Lab · mock_oracle",
  },
  {
    id: "empty-pool-tank",
    title: "4. Empty Sponsor Tank / Pool Fallback",
    desc: "Lands 3 USDC targeting unfunded Tank #999999 and proves clean #10 rejection with zero trapped funds.",
    badge: "Main Contract · Live",
  },
  {
    id: "replay-unauth",
    title: "5. Replay & Unauthorized Claim Protection",
    desc: "Attempts to replay already-claimed PendingLanding #1 and proves deterministic #4 NotPending rejection.",
    badge: "Main Contract · Live",
  },
  {
    id: "fee-cap-gov",
    title: "6. Unauthorized Fee Hike & Governance Cap",
    desc: "Attempts to hike service_fee_usdc to $0.90 (> $0.50 ceiling) and proves on-chain #13 FeeExceedsCap rejection.",
    badge: "Main Contract · Live",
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
      if (!res.ok) throw new Error(json.error || "Attack test failed");
      setResults((prev) => ({ ...prev, [testId]: json as AttackResult }));
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [testId]: {
          testId,
          passed: false,
          expectedCode: "Expected deterministic rejection",
          actualOutput: err instanceof Error ? err.message : "Error",
          contractId: "",
          usesMockOracle: testId === "oracle-spoof-stale",
          explorerUrl: "",
          note: "Execution error",
        },
      }));
    } finally {
      setRunningId(null);
    }
  };

  const runAll = async () => {
    setRunningAll(true);
    for (const t of ATTACK_TESTS) {
      await runSingle(t.id);
    }
    setRunningAll(false);
  };

  return (
    <div className="space-y-6">
      {/* Honest Transparency Badge */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/20 p-4 text-sm text-amber-100">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div>
          <span className="font-semibold text-amber-300">Oracle Transparency Disclosure:</span>{" "}
          Test #3 (Oracle Spoof & Stale Feed) runs against our isolated <strong>Attack Lab</strong> contract using{" "}
          <code className="rounded bg-slate-900 px-1.5 py-0.5 text-amber-200">mock_oracle</code> so judges can safely simulate spoofed/stale feeds on-chain. The{" "}
          <strong>Hero 1-Click Demo</strong> and Tests #1, #2, #4, #5, and #6 run directly against our <strong>Main Landpad</strong> contract backed by{" "}
          <strong>live Reflector + RedStone</strong> Stellar Testnet oracles.
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Live On-Chain Attack Lab</h2>
          <p className="text-sm text-slate-400">
            Click any test to verify deterministic Soroban Protocol 30 error codes live on Testnet.
          </p>
        </div>
        <button
          onClick={runAll}
          disabled={runningAll || runningId !== null}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400 disabled:opacity-50"
        >
          {runningAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
          Run All 6 Live Attack Tests
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {ATTACK_TESTS.map((t) => {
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
                  Fire Test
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
                          <span className="text-emerald-300">DEFENSE PASSED</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-rose-400" />
                          <span className="text-rose-300">FAILED</span>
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
                        Explorer <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-300">
                    Expected: {r.expectedCode}
                  </div>
                  <div className="break-all font-mono text-[11px] text-slate-400">{r.actualOutput}</div>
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
// 3. Reserve Pool & Governance Panel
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
      return "Enter a valid non-negative integer u64 Sponsor ID";
    }
  }, [mainContractId, tankIdInput]);

  return (
    <div className="space-y-6">
      {/* Self-Sustaining Reserve Pool */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2">
          <Coins className="h-5 w-5 text-cyan-400" />
          <h2 className="text-lg font-bold text-white">
            Self-Sustaining XLM-to-USDC Reserve Pool (LP Inventory)
          </h2>
        </div>
        <p className="mt-1.5 text-sm text-slate-400">
          Permissionless XLM inventory pool: LPs deposit XLM (<code className="text-cyan-300">deposit_xlm_pool</code>) and earn fair oracle-priced USDC + a flat{" "}
          <code className="text-cyan-300">$0.10</code> onboarding fee whenever non-sponsored users activate a wallet. LPs can withdraw their proportional remaining XLM + earned USDC anytime via{" "}
          <code className="text-cyan-300">withdraw_lp</code>.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">Available Pool XLM</div>
            <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">
              {pool ? `${formatStroops(pool.totalPoolXlm, 2)} XLM` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">Earned Pool USDC</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">
              {pool ? `$${formatStroops(pool.totalPoolUsdc, 4)}` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="text-xs text-slate-400">Total LP Shares</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-200">
              {pool ? formatStroops(pool.totalLpShares, 2) : "..."}
            </div>
          </div>
        </div>
      </div>

      {/* CAP-84 W... Sponsor Tank Inspector */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <h3 className="text-base font-bold text-white">
          Protocol 30 CAP-84 <code className="text-cyan-300">W...</code> dApp Sponsor Tank Inspector
        </h3>
        <p className="mt-1 text-sm text-slate-400">
          One Landpad contract hosts unlimited dApp Welcome Tanks via Protocol 30 muxed contract addresses (<code className="text-cyan-300">W...</code>). Tank #1 currently holds{" "}
          <strong className="text-emerald-300">
            {sponsorTank1Xlm ? `${formatStroops(sponsorTank1Xlm, 2)} XLM` : "..."}
          </strong>
          .
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-4">
          <div>
            <label className="text-xs text-slate-400">Sponsor Tank ID (u64)</label>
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
              Derived CAP-84 Muxed Contract Address (`W...`)
            </label>
            <div className="mt-1 break-all rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-cyan-300">
              {derivedW}
            </div>
          </div>
        </div>
      </div>

      {/* Governance & Fee-Cap Guard */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-400" />
          <h3 className="text-base font-bold text-white">
            On-Chain Governance & Fee-Cap Guardrails
          </h3>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Current Service Fee</div>
            <div className="mt-1 font-mono text-base font-bold text-white">
              {config ? `$${formatStroops(config.serviceFeeUsdc, 2)} USDC` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Hard Fee Ceiling</div>
            <div className="mt-1 font-mono text-base font-bold text-emerald-300">
              {config ? `$${formatStroops(config.maxServiceFeeUsdc, 2)} USDC` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Max Oracle Spread</div>
            <div className="mt-1 font-mono text-base font-bold text-white">
              {config ? `${config.maxOracleSpreadBps} bps (${config.maxOracleSpreadBps / 100}%)` : "..."}
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="text-slate-400">Governance Mode</div>
            <div className="mt-1 font-mono text-sm font-bold text-cyan-300">
              {config?.pqEnabled ? "CAP-87 ML-DSA-65 PQ" : "Admin Cap + PQ Ready"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Nonce: {config?.governanceNonce ?? "0"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
