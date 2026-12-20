import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

/**
 * Official Circle CCTP Stellar Testnet (Domain 27) contract references.
 * Verified against https://developers.circle.com/cctp/references/stellar-contracts
 */
export const CIRCLE_CCTP_TESTNET = {
  domainId: 27,
  tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  usdcSacId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
} as const;

export interface CctpLandingHookParams {
  landpadContractId: string;
  recipient: string;
  amountUsdc6Dec: bigint;
  sponsorId?: bigint | null;
}

export interface CctpLandingHookPayload {
  domainId: number;
  forwarderContractId: string;
  targetContractId: string;
  entrypoint: "on_cctp_receive";
  recipient: string;
  amountUsdc6Dec: bigint;
  amountUsdc7Dec: bigint;
  sponsorId: bigint | null;
  hookDataHex: string;
  hookDataBase64: string;
}

/**
 * Scales a 6-decimal EVM/CCTP USDC amount to 7-decimal Stellar USDC (`* 10`).
 */
export function scaleCctpToStellar(amount6Dec: bigint): bigint {
  if (amount6Dec <= 0n) {
    throw new Error("CCTP USDC amount must be strictly positive");
  }
  return amount6Dec * 10n;
}

/**
 * Formats a 7-decimal Stellar stroop amount (XLM, USDC, or EURC) into a human-readable decimal string.
 */
export function formatStellarAmount7(stroops: bigint, maxDecimals = 4): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / 10_000_000n;
  const frac = (abs % 10_000_000n).toString().padStart(7, "0").slice(0, maxDecimals);
  return `${negative ? "-" : ""}${whole.toString()}.${frac}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Builds the XDR-encoded hook payload for Circle's `CctpForwarder` (Domain 27)
 * targeting Landpad's `on_cctp_receive(recipient, amount_6dec, sponsor_id)` entrypoint.
 */
export function buildCctpForwarderHookData(params: CctpLandingHookParams): CctpLandingHookPayload {
  const amountUsdc7Dec = scaleCctpToStellar(params.amountUsdc6Dec);
  const sponsorId = params.sponsorId ?? null;

  const argsVec = xdr.ScVal.scvVec([
    new Address(params.landpadContractId).toScVal(),
    xdr.ScVal.scvSymbol("on_cctp_receive"),
    new Address(params.recipient).toScVal(),
    nativeToScVal(params.amountUsdc6Dec, { type: "i128" }),
    sponsorId === null ? xdr.ScVal.scvVoid() : nativeToScVal(sponsorId, { type: "u64" }),
  ]);

  const rawBytes = new Uint8Array(argsVec.toXDR());
  return {
    domainId: CIRCLE_CCTP_TESTNET.domainId,
    forwarderContractId: CIRCLE_CCTP_TESTNET.cctpForwarder,
    targetContractId: params.landpadContractId,
    entrypoint: "on_cctp_receive",
    recipient: params.recipient,
    amountUsdc6Dec: params.amountUsdc6Dec,
    amountUsdc7Dec,
    sponsorId,
    hookDataHex: "0x" + bytesToHex(rawBytes),
    hookDataBase64: bytesToBase64(rawBytes),
  };
}
