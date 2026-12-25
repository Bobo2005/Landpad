"use client";

import { Address, Keypair, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  HorizonAccountSnapshot,
  buildBrowserSponsoredClaimXdr,
  connectVarialWallet,
  fetchHorizonSnapshot,
  formatStroops,
  friendlyErrorMessage,
} from "./stellar-browser";

export const MAIN_CONTRACT_ID = "CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC";

export const CIRCLE_TESTNET_CONTRACTS = [
  {
    label: "Circle Forwarder",
    url: "https://lab.stellar.org/r/testnet/contract/CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  },
  {
    label: "Token Bridge",
    url: "https://lab.stellar.org/r/testnet/contract/CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  },
  {
    label: "Message Verifier",
    url: "https://lab.stellar.org/r/testnet/contract/CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  },
] as const;

export type Quote = {
  contractId: string;
  xlmPrice: number;
  serviceFeeUsdc: number;
  totalFeeUsdc: number;
  poolXlm: string;
  poolUsdcEarned: string;
  poolShares: string;
  tankXlm: string;
  tankAddress: string;
  rules: {
    fee: string;
    maxFee: string;
    maxPriceDiff: string;
    settingsLock: string;
  };
};

// In-memory ephemeral 0-XLM keypair (cleared when user connects Varial)
let activeEphemeralKeypair: Keypair | null = null;

function encodeWAddress(contractId: string, sponsorId: bigint): string {
  const raw = StrKey.decodeContract(contractId);
  const payload = new Uint8Array(40);
  payload.set(raw, 0);
  new DataView(payload.buffer, 32, 8).setBigUint64(0, sponsorId, false);
  return StrKey.encodeMuxedContract(payload);
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const r = await fetch(input, init);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error(friendlyErrorMessage((d as { error?: string }).error || `Request failed (${r.status})`));
  }
  return d as T;
}

export async function getQuote(
  partnerId?: string,
  recipe: "Standard" | "MultiAsset" = "Standard",
  sponsored = false
): Promise<Quote> {
  const params = new URLSearchParams({ recipe, sponsored: String(sponsored) });
  if (partnerId && /^\d+$/.test(partnerId.trim())) {
    params.set("partnerId", partnerId.trim());
  }

  const raw = await fetchJson<{
    contractId: string;
    partnerId?: string;
    quote: {
      xlmPriceUsd7: string;
      serviceFeeUsdc: string;
      totalFeeUsdc: string;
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
      maxOracleSpreadBps: number;
      pqEnabled: boolean;
    };
  }>(`/api/quote?${params.toString()}`, { cache: "no-store" });

  const cid = raw.contractId || MAIN_CONTRACT_ID;
  const pid = BigInt(raw.partnerId ?? "1");

  return {
    contractId: cid,
    xlmPrice: Number(raw.quote.xlmPriceUsd7) / 10_000_000,
    serviceFeeUsdc: Number(raw.config.serviceFeeUsdc) / 10_000_000,
    totalFeeUsdc: Number(raw.quote.totalFeeUsdc) / 10_000_000,
    poolXlm: `${formatStroops(raw.pool.totalPoolXlm, 1)} XLM`,
    poolUsdcEarned: `$${formatStroops(raw.pool.totalPoolUsdc, 2)}`,
    poolShares: formatStroops(raw.pool.totalLpShares, 1),
    tankXlm: formatStroops(raw.sponsorTank1Xlm, 1),
    tankAddress: encodeWAddress(cid, pid),
    rules: {
      fee: `$${formatStroops(raw.config.serviceFeeUsdc, 2)}`,
      maxFee: `$${formatStroops(raw.config.maxServiceFeeUsdc, 2)}`,
      maxPriceDiff: `${raw.config.maxOracleSpreadBps / 100}%`,
      settingsLock: raw.config.pqEnabled ? "Quantum-safe lock" : "Fee-cap protected",
    },
  };
}

export async function demoLand(
  destination: string,
  amount: number,
  bundle: string
): Promise<{ landingId: string; txHash: string; explorerUrl: string }> {
  const res = await fetchJson<{
    landingId: string;
    hash: string;
    explorerUrl: string;
  }>("/api/demo-land", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: destination,
      amountUsdc: amount,
      sponsorId: bundle === "sponsored" ? 1 : null,
    }),
  });
  return {
    landingId: res.landingId,
    txHash: res.hash,
    explorerUrl: res.explorerUrl,
  };
}

export async function activateAndClaim(params: {
  walletAddress: string;
  landingId: string;
  bundle: string;
}): Promise<{
  txHash: string;
  explorerUrl: string;
  afterSnap: HorizonAccountSnapshot;
}> {
  try {
    const meta = await fetchJson<{ sponsorPublicKey: string; mainContractId: string }>(
      "/api/sponsor-tx",
      { cache: "no-store" }
    );
    const currentSnap = await fetchHorizonSnapshot(params.walletAddress);
    const isAlreadyActive = currentSnap.exists && currentSnap.hasUsdcTrustline;
    const recipe: "Standard" | "MultiAsset" =
      params.bundle === "usd-eur" ? "MultiAsset" : "Standard";

    const signedXdr = await buildBrowserSponsoredClaimXdr({
      contractId: meta.mainContractId,
      sponsorPublicKey: meta.sponsorPublicKey,
      recipientAddress: params.walletAddress,
      recipientKeypair: activeEphemeralKeypair,
      landingId: params.landingId,
      recipe,
      direct: isAlreadyActive,
    });

    const submitted = await fetchJson<{ hash: string; explorerUrl: string }>("/api/sponsor-tx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionXdr: signedXdr }),
    });

    const afterSnap = await fetchHorizonSnapshot(params.walletAddress);
    return {
      txHash: submitted.hash,
      explorerUrl: submitted.explorerUrl,
      afterSnap,
    };
  } catch (err) {
    throw new Error(friendlyErrorMessage(err));
  }
}

const ATTACK_IDS = [
  "dust",
  "already-active",
  "oracle-spoof-stale",
  "empty-pool-tank",
  "replay-unauth",
  "fee-cap-gov",
] as const;

const ATTACK_PLAIN_PASS: Record<string, string> = {
  dust: "Too-small deposit was safely rejected and kept refundable.",
  "already-active": "Active wallet received 100% ($1.00 USDC) with $0.00 fee.",
  "oracle-spoof-stale": "Both the fake price ($0.02 vs $0.12) and the stale price were blocked.",
  "empty-pool-tank": "Empty funding tank was rejected cleanly; user USDC stayed safe.",
  "replay-unauth": "Attempting to claim the same deposit twice was blocked.",
  "fee-cap-gov": "Raising the fee above the $0.50 maximum was blocked on-chain.",
};

export async function runAttack(
  index: number
): Promise<{ passed: boolean; message: string; explorerUrl?: string }> {
  const testId = ATTACK_IDS[index];
  if (!testId) throw new Error("Unknown safety test.");
  const res = await fetchJson<{
    passed: boolean;
    actualOutput: string;
    explorerUrl?: string;
  }>("/api/attack-lab", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ testId }),
  });

  return {
    passed: res.passed,
    message: res.passed ? ATTACK_PLAIN_PASS[testId] : friendlyErrorMessage(res.actualOutput),
    explorerUrl: res.explorerUrl,
  };
}

export async function createEmptyWallet(): Promise<{
  address: string;
  secretKey: string;
  statusText: string;
}> {
  try {
    const kp = Keypair.random();
    activeEphemeralKeypair = kp;
    const snap = await fetchHorizonSnapshot(kp.publicKey());
    return {
      address: kp.publicKey(),
      secretKey: kp.secret(),
      statusText: snap.exists ? "Wallet already active" : "Empty wallet · not activated yet",
    };
  } catch (err) {
    throw new Error(friendlyErrorMessage(err));
  }
}

export async function connectVarial(): Promise<{ address: string; statusText: string }> {
  try {
    const address = await connectVarialWallet();
    activeEphemeralKeypair = null;
    const snap = await fetchHorizonSnapshot(address);
    return {
      address,
      statusText: snap.exists
        ? snap.hasUsdcTrustline
          ? "Wallet already active · USDC enabled"
          : "Wallet active · USDC not enabled yet"
        : "Empty wallet · not activated yet",
    };
  } catch (err) {
    throw new Error(friendlyErrorMessage(err));
  }
}

export function buildCircleAttachment(
  recipient: string,
  amountUsdc: number,
  sponsorIdInput: string
): { valid: boolean; attachment: string } {
  try {
    const clean = recipient.trim();
    if (!StrKey.isValidEd25519PublicKey(clean) || Number.isNaN(amountUsdc) || amountUsdc <= 0) {
      return {
        valid: false,
        attachment: "Enter a valid Stellar G… wallet address and positive USDC amount.",
      };
    }
    const amount6 = BigInt(Math.round(amountUsdc * 1_000_000));
    const sponsorId =
      sponsorIdInput.trim() !== "" && /^\d+$/.test(sponsorIdInput.trim())
        ? BigInt(sponsorIdInput.trim())
        : null;

    const vec = xdr.ScVal.scvVec([
      new Address(MAIN_CONTRACT_ID).toScVal(),
      xdr.ScVal.scvSymbol("on_cctp_receive"),
      new Address(clean).toScVal(),
      nativeToScVal(amount6, { type: "i128" }),
      sponsorId === null ? xdr.ScVal.scvVoid() : nativeToScVal(sponsorId, { type: "u64" }),
    ]);
    return {
      valid: true,
      attachment: bytesToBase64(new Uint8Array(vec.toXDR())),
    };
  } catch (err) {
    return { valid: false, attachment: friendlyErrorMessage(err) };
  }
}
