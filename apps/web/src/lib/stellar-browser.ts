"use client";

import {
  isConnected as freighterIsConnected,
  requestAccess as freighterRequestAccess,
  signAuthEntry as freighterSignAuthEntry,
} from "@stellar/freighter-api";
import {
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

export const TESTNET_RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON_URL =
  process.env.NEXT_PUBLIC_STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const EURC_ISSUER = "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO";

export interface HorizonAccountSnapshot {
  exists: boolean;
  httpStatus: number;
  xlm: string;
  usdc: string;
  eurc: string;
  hasUsdcTrustline: boolean;
  hasEurcTrustline: boolean;
}

export async function fetchHorizonSnapshot(address: string): Promise<HorizonAccountSnapshot> {
  const res = await fetch(`${TESTNET_HORIZON_URL}/accounts/${encodeURIComponent(address)}`, {
    cache: "no-store",
  });
  if (res.status === 404) {
    return {
      exists: false,
      httpStatus: 404,
      xlm: "0.0000000",
      usdc: "0.0000000",
      eurc: "0.0000000",
      hasUsdcTrustline: false,
      hasEurcTrustline: false,
    };
  }
  if (!res.ok) {
    throw new Error(`Horizon returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    balances: Array<{
      asset_type: string;
      asset_code?: string;
      asset_issuer?: string;
      balance: string;
    }>;
  };
  const native = data.balances.find((b) => b.asset_type === "native");
  const usdc = data.balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER);
  const eurc = data.balances.find((b) => b.asset_code === "EURC" && b.asset_issuer === EURC_ISSUER);
  return {
    exists: true,
    httpStatus: 200,
    xlm: native?.balance ?? "0.0000000",
    usdc: usdc?.balance ?? "0.0000000",
    eurc: eurc?.balance ?? "0.0000000",
    hasUsdcTrustline: Boolean(usdc),
    hasEurcTrustline: Boolean(eurc),
  };
}

export function formatStroops(stroops: string | bigint, decimals = 4): string {
  const val = typeof stroops === "string" ? BigInt(stroops) : stroops;
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").slice(0, decimals);
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

export function shortenAddr(addr: string, head = 6, tail = 6): string {
  if (!addr || addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Prepares & signs the recipient's Soroban auth entry in the browser — supporting BOTH:
 *  - 1-click ephemeral 0-XLM Keypair, AND
 *  - Connected Varial / Freighter browser extension via `signAuthEntry`
 * Ready to be submitted live to `/api/sponsor-tx`.
 */
export async function buildBrowserSponsoredClaimXdr(params: {
  contractId: string;
  sponsorPublicKey: string;
  recipientAddress: string;
  recipientKeypair: Keypair | null;
  landingId: string;
  recipe: "Standard" | "MultiAsset";
  direct: boolean;
}): Promise<string> {
  const server = new rpc.Server(TESTNET_RPC_URL);
  const sponsorAccount = await server.getAccount(params.sponsorPublicKey);
  const contract = new Contract(params.contractId);

  const method = params.direct ? "claim_direct" : "claim_and_activate";
  const args = params.direct
    ? [nativeToScVal(BigInt(params.landingId), { type: "u64" })]
    : [
        nativeToScVal(BigInt(params.landingId), { type: "u64" }),
        xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(params.recipe)]),
      ];

  const rawTx = new TransactionBuilder(sponsorAccount, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(120)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  const latestLedger = (await server.getLatestLedger()).sequence;
  const validUntil = latestLedger + 100;

  if (sim.result && sim.result.auth && sim.result.auth.length > 0) {
    const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
    for (const rawEntry of sim.result.auth) {
      let entry =
        typeof rawEntry === "string"
          ? xdr.SorobanAuthorizationEntry.fromXDR(rawEntry, "base64")
          : rawEntry;
      if (entry.credentials.type !== "sorobanCredentialsSourceAccount") {
        try {
          if (params.recipientKeypair) {
            entry = await authorizeEntry(
              entry,
              params.recipientKeypair,
              validUntil,
              Networks.TESTNET,
              params.recipientAddress
            );
          } else {
            // Real Varial / Freighter extension signing for Soroban auth entry
            const varialSigner = async (preimage: xdr.HashIdPreimage): Promise<Uint8Array> => {
              const preimageB64 = preimage.toXDR("base64");
              const res = await freighterSignAuthEntry(preimageB64, {
                address: params.recipientAddress,
              });
              if (res.error) {
                throw new Error(
                  typeof res.error === "string" ? res.error : JSON.stringify(res.error)
                );
              }
              if (!res.signedAuthEntry) {
                throw new Error("Varial / Freighter did not return a signed auth entry.");
              }
              return typeof res.signedAuthEntry === "string"
                ? base64ToUint8Array(res.signedAuthEntry)
                : new Uint8Array(res.signedAuthEntry);
            };

            entry = await authorizeEntry(
              entry,
              varialSigner as unknown as Parameters<typeof authorizeEntry>[1],
              validUntil,
              Networks.TESTNET,
              params.recipientAddress
            );
          }
        } catch (err) {
          if (!params.recipientKeypair) throw err;
        }
      }
      signedAuth.push(entry);
    }
    sim.result.auth = signedAuth;
  }

  const assembled = rpc.assembleTransaction(rawTx, sim).build();
  return assembled.toXDR();
}

/**
 * Connects Varial (formerly Freighter) browser extension via `@stellar/freighter-api`.
 */
export async function connectVarialWallet(): Promise<string> {
  const conn = await freighterIsConnected();
  if (!conn.isConnected) {
    throw new Error(
      "Varial / Freighter extension not detected. Install Varial or use the 1-Click Ephemeral 0-XLM Wallet button for instant testing."
    );
  }
  const access = await freighterRequestAccess();
  if (access.error) {
    throw new Error(typeof access.error === "string" ? access.error : JSON.stringify(access.error));
  }
  if (!access.address) {
    throw new Error("Varial / Freighter returned an empty address.");
  }
  return access.address;
}
