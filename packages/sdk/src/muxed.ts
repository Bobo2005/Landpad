import { Address, StrKey } from "@stellar/stellar-sdk";

const MAX_U64 = (1n << 64n) - 1n;

/**
 * Encodes a Landpad `C...` contract ID and a `u64` dApp Sponsor Tank ID
 * into a Protocol 30 CAP-84 `W...` muxed contract address.
 */
export function encodeSponsorTankAddress(contractId: string, sponsorId: bigint): string {
  if (!StrKey.isValidContract(contractId)) {
    throw new Error(`Invalid Stellar contract ID: ${contractId}`);
  }
  if (sponsorId < 0n || sponsorId > MAX_U64) {
    throw new Error(`sponsorId must be a valid u64 (0..2^64-1), received: ${sponsorId}`);
  }

  const rawContract = StrKey.decodeContract(contractId);
  const payload = new Uint8Array(40);
  payload.set(rawContract, 0);

  const view = new DataView(payload.buffer, payload.byteOffset + 32, 8);
  view.setBigUint64(0, sponsorId, false); // big-endian u64

  return StrKey.encodeMuxedContract(payload);
}

/**
 * Decodes a Protocol 30 CAP-84 `W...` muxed contract address back into
 * its underlying `C...` contract ID and `u64` Sponsor Tank ID.
 */
export function decodeSponsorTankAddress(muxedAddress: string): {
  contractId: string;
  sponsorId: bigint;
} {
  if (!StrKey.isValidMuxedContract(muxedAddress)) {
    throw new Error(`Invalid CAP-84 W... muxed contract address: ${muxedAddress}`);
  }

  const raw = StrKey.decodeMuxedContract(muxedAddress);
  if (raw.length !== 40) {
    throw new Error(`Unexpected muxed contract payload length: ${raw.length}`);
  }

  const contractBytes = raw.subarray(0, 32);
  const contractId = StrKey.encodeContract(contractBytes);
  const view = new DataView(raw.buffer, raw.byteOffset + 32, 8);
  const sponsorId = view.getBigUint64(0, false);

  return { contractId, sponsorId };
}

/**
 * Returns true if `address` is a valid Protocol 30 CAP-84 `W...` muxed contract address.
 */
export function isValidSponsorTankAddress(address: string): boolean {
  return StrKey.isValidMuxedContract(address);
}

/**
 * Converts a `W...` muxed contract string into a Soroban `Address` for contract calls
 * expecting a `MuxedAddress` parameter (e.g., `fund_sponsor_tank_muxed`).
 */
export function toMuxedContractAddress(contractId: string, sponsorId: bigint): Address {
  const encoded = encodeSponsorTankAddress(contractId, sponsorId);
  return Address.fromString(encoded);
}
