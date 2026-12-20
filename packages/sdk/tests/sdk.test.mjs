import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Keypair, Networks, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  CIRCLE_CCTP_TESTNET,
  LandpadClient,
  STELLAR_TESTNET_DEFAULTS,
  buildCctpForwarderHookData,
  decodeSponsorTankAddress,
  encodeSponsorTankAddress,
  formatStellarAmount7,
  isValidSponsorTankAddress,
  scaleCctpToStellar,
  toMuxedContractAddress,
} from "../dist/index.js";

describe("CAP-84 W... Muxed Sponsor Tank Addresses (muxed.ts)", () => {
  const contractId = STELLAR_TESTNET_DEFAULTS.mainContractId;

  it("round-trips multiple u64 sponsor IDs including boundaries", () => {
    const ids = [0n, 1n, 42n, 999_999_999n, (1n << 64n) - 1n];
    for (const id of ids) {
      const wAddr = encodeSponsorTankAddress(contractId, id);
      assert.ok(wAddr.startsWith("W"), `Expected W... prefix, got ${wAddr}`);
      assert.equal(isValidSponsorTankAddress(wAddr), true);

      const decoded = decodeSponsorTankAddress(wAddr);
      assert.equal(decoded.contractId, contractId);
      assert.equal(decoded.sponsorId, id);

      const sorobanAddr = toMuxedContractAddress(contractId, id);
      assert.equal(sorobanAddr.toString(), wAddr);
    }
  });

  it("rejects invalid contract IDs, negative IDs, and u64 overflow", () => {
    assert.throws(() => encodeSponsorTankAddress("G_INVALID", 1n));
    assert.throws(() => encodeSponsorTankAddress(contractId, -1n));
    assert.throws(() => encodeSponsorTankAddress(contractId, 1n << 64n));
    assert.equal(isValidSponsorTankAddress(contractId), false);
    assert.throws(() => decodeSponsorTankAddress(contractId));
  });
});

describe("Circle CCTP Domain 27 Hook Builder & Scaling (cctp.ts)", () => {
  it("scales 6-decimal CCTP USDC to 7-decimal Stellar USDC accurately", () => {
    assert.equal(scaleCctpToStellar(100_000_000n), 1_000_000_000n);
    assert.equal(scaleCctpToStellar(1n), 10n);
    assert.throws(() => scaleCctpToStellar(0n));
    assert.throws(() => scaleCctpToStellar(-50n));
  });

  it("formats 7-decimal stroops cleanly", () => {
    assert.equal(formatStellarAmount7(1_000_000_000n, 2), "100.00");
    assert.equal(formatStellarAmount7(3_409_722n, 4), "0.3409");
    assert.equal(formatStellarAmount7(0n, 2), "0.00");
    assert.equal(formatStellarAmount7(-25_000_000n, 2), "-2.50");
  });

  it("builds valid XDR-decodable Circle CctpForwarder hook data", () => {
    const recipient = Keypair.random().publicKey();
    const payload = buildCctpForwarderHookData({
      landpadContractId: STELLAR_TESTNET_DEFAULTS.mainContractId,
      recipient,
      amountUsdc6Dec: 50_000_000n, // 50.000000 USDC
      sponsorId: 1n,
    });

    assert.equal(payload.domainId, 27);
    assert.equal(payload.forwarderContractId, CIRCLE_CCTP_TESTNET.cctpForwarder);
    assert.equal(payload.entrypoint, "on_cctp_receive");
    assert.equal(payload.amountUsdc7Dec, 500_000_000n);
    assert.ok(payload.hookDataHex.startsWith("0x"));

    // Verify the base64 XDR decodes cleanly back to the exact 5 hook arguments
    const decodedScVal = xdr.ScVal.fromXDR(payload.hookDataBase64, "base64");
    const decodedNative = scValToNative(decodedScVal);
    assert.ok(Array.isArray(decodedNative));
    assert.equal(decodedNative.length, 5);
    assert.equal(decodedNative[0], STELLAR_TESTNET_DEFAULTS.mainContractId);
    assert.equal(decodedNative[1], "on_cctp_receive");
    assert.equal(decodedNative[2], recipient);
    assert.equal(BigInt(decodedNative[3]), 50_000_000n);
    assert.equal(BigInt(decodedNative[4]), 1n);
  });
});

describe("Horizon Account/Trustline Auto-Detection Routing (client.ts)", () => {
  const client = new LandpadClient();
  const dummyAddr = Keypair.random().publicKey();

  it("routes 404 (0-XLM) accounts to claim_and_activate", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(null, { status: 404 });
    try {
      const status = await client.checkAccountStatus(dummyAddr);
      assert.equal(status.exists, false);
      assert.equal(status.httpStatus, 404);
      assert.equal(status.hasUsdcTrustline, false);
      assert.equal(await client.isAccountActiveWithUsdc(dummyAddr), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("routes active account WITHOUT USDC trustline to claim_and_activate", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          balances: [{ asset_type: "native", balance: "10.0000000" }],
        }),
        { status: 200 }
      );
    try {
      const status = await client.checkAccountStatus(dummyAddr);
      assert.equal(status.exists, true);
      assert.equal(status.hasUsdcTrustline, false);
      assert.equal(await client.isAccountActiveWithUsdc(dummyAddr), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("routes active account WITH Circle USDC trustline to claim_direct ($0.00 fee)", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          balances: [
            { asset_type: "native", balance: "2.0000000" },
            {
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: STELLAR_TESTNET_DEFAULTS.usdcIssuer,
              balance: "4.6586600",
            },
          ],
        }),
        { status: 200 }
      );
    try {
      const status = await client.checkAccountStatus(dummyAddr);
      assert.equal(status.exists, true);
      assert.equal(status.hasUsdcTrustline, true);
      assert.equal(status.usdcBalance, "4.6586600");
      assert.equal(await client.isAccountActiveWithUsdc(dummyAddr), true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("rejects spoofed USDC from a different issuer", async () => {
    const origFetch = globalThis.fetch;
    const fakeIssuer = Keypair.random().publicKey();
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          balances: [
            { asset_type: "native", balance: "2.0000000" },
            {
              asset_type: "credit_alphanum4",
              asset_code: "USDC",
              asset_issuer: fakeIssuer,
              balance: "999.0000000",
            },
          ],
        }),
        { status: 200 }
      );
    try {
      assert.equal(await client.isAccountActiveWithUsdc(dummyAddr), false);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("formats Stellar Expert explorer URLs for Testnet and Mainnet", () => {
    assert.equal(
      client.explorerTxUrl("abc123"),
      "https://stellar.expert/explorer/testnet/tx/abc123"
    );
    const pubClient = new LandpadClient({ networkPassphrase: Networks.PUBLIC });
    assert.equal(
      pubClient.explorerTxUrl("abc123"),
      "https://stellar.expert/explorer/public/tx/abc123"
    );
  });
});
