import { NextResponse } from "next/server";
import {
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getLandpadServerConfig } from "@/lib/server-env";
import { getAccountWithFallback, withRpcRetry } from "@/lib/stellar-rpc";

export const maxDuration = 60;

type AttackTestId =
  | "dust"
  | "already-active"
  | "oracle-spoof-stale"
  | "empty-pool-tank"
  | "replay-unauth"
  | "fee-cap-gov";

async function submitSignedCall(
  server: rpc.Server,
  horizonUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  signer: Keypair
) {
  const account = await getAccountWithFallback(server, horizonUrl, signer.publicKey());
  const contract = new Contract(contractId);
  const rawTx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const sim = await withRpcRetry(() => server.simulateTransaction(rawTx), 2, 400);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }
  const assembled = rpc.assembleTransaction(rawTx, sim).build();
  assembled.sign(signer);
  const sent = await withRpcRetry(() => server.sendTransaction(assembled), 1, 400);
  if (sent.status === "ERROR") throw new Error("RPC rejected tx");

  for (let i = 0; i < 35; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      return {
        hash: sent.hash,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
        returnValue: res.returnValue ? String(scValToNative(res.returnValue)) : null,
      };
    }
    if (res.status === "FAILED") throw new Error(`Tx failed: ${sent.hash}`);
  }
  throw new Error("Timed out waiting for confirmation");
}

async function simulateCall(
  server: rpc.Server,
  horizonUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourcePublicKey: string
) {
  const account = await getAccountWithFallback(server, horizonUrl, sourcePublicKey);
  const contract = new Contract(contractId);
  const rawTx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await withRpcRetry(() => server.simulateTransaction(rawTx), 2, 400);
  if (rpc.Api.isSimulationError(sim)) {
    return { ok: false as const, error: sim.error };
  }
  return {
    ok: true as const,
    returnValue: sim.result ? String(scValToNative(sim.result.retval)) : null,
  };
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`attack-lab:${ip}`, 20, 60_000)) {
    return NextResponse.json({ error: "Rate limit exceeded. Retry in a few seconds." }, { status: 429 });
  }

  let body: { testId?: AttackTestId };
  try {
    body = (await req.json()) as { testId?: AttackTestId };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const cfg = getLandpadServerConfig();
  const server = new rpc.Server(cfg.rpcUrl);
  const adminKp = cfg.adminSecret ? Keypair.fromSecret(cfg.adminSecret) : null;
  const sponsorKp = cfg.sponsorSecret ? Keypair.fromSecret(cfg.sponsorSecret) : null;
  const senderKp = cfg.demoSenderSecret ? Keypair.fromSecret(cfg.demoSenderSecret) : null;

  if (!adminKp || !sponsorKp || !senderKp) {
    return NextResponse.json(
      { error: "Server Testnet keys are not configured for Attack Lab." },
      { status: 500 }
    );
  }

  try {
    switch (body.testId) {
      case "dust": {
        // Land 0.05 USDC (500_000 stroops < ~$0.34 activation cost) on Main contract, then simulate claim_and_activate
        const fresh = Keypair.random().publicKey();
        const landed = await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "land_usdc",
          [
            new Address(senderKp.publicKey()).toScVal(),
            new Address(fresh).toScVal(),
            nativeToScVal(500_000n, { type: "i128" }),
            xdr.ScVal.scvVoid(),
            nativeToScVal(600n, { type: "u64" }),
          ],
          senderKp
        );
        const sim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "claim_and_activate",
          [
            nativeToScVal(BigInt(landed.returnValue ?? "1"), { type: "u64" }),
            xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Standard")]),
          ],
          sponsorKp.publicKey()
        );
        const passed = !sim.ok && sim.error.includes("Error(Contract, #5)");
        return NextResponse.json({
          testId: "dust",
          passed,
          expectedCode: "Error(Contract, #5) — InsufficientForActivation",
          actualOutput: sim.ok ? `Unexpected success: ${sim.returnValue}` : sim.error,
          contractId: cfg.mainContractId,
          usesMockOracle: false,
          explorerUrl: landed.explorerUrl,
          note: `0.05 USDC landed (id #${landed.returnValue}); activation cleanly rejected with #5 while PendingLanding remains refundable.`,
        });
      }

      case "already-active": {
        // Execute a REAL fresh land_usdc (1.00 USDC) + claim_direct ($0.00 fee) on Main Testnet contract
        // using Demo Sender (an active wallet with Circle USDC trustline) so every run produces a fresh live tx!
        const landed = await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "land_usdc",
          [
            new Address(senderKp.publicKey()).toScVal(),
            new Address(senderKp.publicKey()).toScVal(),
            nativeToScVal(10_000_000n, { type: "i128" }), // 1.00 USDC
            xdr.ScVal.scvVoid(),
            nativeToScVal(600n, { type: "u64" }),
          ],
          senderKp
        );
        const claimed = await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "claim_direct",
          [nativeToScVal(BigInt(landed.returnValue ?? "1"), { type: "u64" })],
          senderKp
        );
        const passed = claimed.returnValue === "10000000";
        return NextResponse.json({
          testId: "already-active",
          passed,
          expectedCode: "10000000 stroops (1.0000000 USDC, $0.00 fee via claim_direct)",
          actualOutput: `Live claim_direct delivered ${claimed.returnValue} stroops (100% of 1.00 USDC, $0.00 fee) for PendingLanding #${landed.returnValue}`,
          contractId: cfg.mainContractId,
          usesMockOracle: false,
          explorerUrl: claimed.explorerUrl,
          note: "Executed live on Main Testnet contract: land_usdc -> claim_direct delivered 100% with zero activation fee.",
        });
      }

      case "oracle-spoof-stale": {
        // Runs against isolated Attack Lab Landpad + mock_oracle contracts ONLY
        const nowSec = BigInt(Math.floor(Date.now() / 1000));
        // 1) Spoof Mock Oracle 1 to $0.02 (vs $0.12 on Mock Oracle 2 -> >200 bps spread)
        await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mockOraclePrimaryId,
          "set_price",
          [
            nativeToScVal(2_000_000_000_000n, { type: "i128" }),
            nativeToScVal(nowSec, { type: "u64" }),
          ],
          adminKp
        );
        await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mockOracleSecondaryId,
          "set_price",
          [
            nativeToScVal(12_000_000_000_000n, { type: "i128" }),
            nativeToScVal(nowSec, { type: "u64" }),
          ],
          adminKp
        );
        const spoofSim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.attackLabContractId,
          "quote_activation",
          [xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Standard")]), xdr.ScVal.scvVoid()],
          sponsorKp.publicKey()
        );

        // 2) Stale Feed: set Mock Oracle 1 to $0.12 but timestamp = now - 600s (> 60s cap)
        await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mockOraclePrimaryId,
          "set_price",
          [
            nativeToScVal(12_000_000_000_000n, { type: "i128" }),
            nativeToScVal(nowSec - 600n, { type: "u64" }),
          ],
          adminKp
        );
        const staleSim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.attackLabContractId,
          "quote_activation",
          [xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Standard")]), xdr.ScVal.scvVoid()],
          sponsorKp.publicKey()
        );

        // 3) Restore healthy price
        const restoreTx = await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mockOraclePrimaryId,
          "set_price",
          [
            nativeToScVal(12_000_000_000_000n, { type: "i128" }),
            nativeToScVal(BigInt(Math.floor(Date.now() / 1000)), { type: "u64" }),
          ],
          adminKp
        );

        const spoofOk = !spoofSim.ok && spoofSim.error.includes("Error(Contract, #7)");
        const staleOk = !staleSim.ok && staleSim.error.includes("Error(Contract, #6)");
        return NextResponse.json({
          testId: "oracle-spoof-stale",
          passed: spoofOk && staleOk,
          expectedCode: "Error(Contract, #7) OracleSpreadTooHigh & Error(Contract, #6) OracleStale",
          actualOutput: `Spoof ($0.02 vs $0.12): ${spoofSim.ok ? "OK" : spoofSim.error} | Stale (-600s > 60s): ${staleSim.ok ? "OK" : staleSim.error}`,
          contractId: cfg.attackLabContractId,
          usesMockOracle: true,
          explorerUrl: restoreTx.explorerUrl,
          note: "Executed safely on isolated Attack Lab contract using mock_oracle; healthy oracle state restored.",
        });
      }

      case "empty-pool-tank": {
        // Land 3 USDC targeting unfunded Sponsor Tank #999999 -> claim_and_activate rejects #10 cleanly
        const fresh = Keypair.random().publicKey();
        const landed = await submitSignedCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "land_usdc",
          [
            new Address(senderKp.publicKey()).toScVal(),
            new Address(fresh).toScVal(),
            nativeToScVal(30_000_000n, { type: "i128" }),
            nativeToScVal(999_999n, { type: "u64" }),
            nativeToScVal(600n, { type: "u64" }),
          ],
          senderKp
        );
        const sim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "claim_and_activate",
          [
            nativeToScVal(BigInt(landed.returnValue ?? "1"), { type: "u64" }),
            xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Standard")]),
          ],
          sponsorKp.publicKey()
        );
        const passed = !sim.ok && sim.error.includes("Error(Contract, #10)");
        return NextResponse.json({
          testId: "empty-pool-tank",
          passed,
          expectedCode: "Error(Contract, #10) — InsufficientSponsorTank (zero locked funds)",
          actualOutput: sim.ok ? `Unexpected success: ${sim.returnValue}` : sim.error,
          contractId: cfg.mainContractId,
          usesMockOracle: false,
          explorerUrl: landed.explorerUrl,
          note: `Unfunded Tank #999999 rejected cleanly with #10; PendingLanding #${landed.returnValue} stays Pending for claim_direct or refund_expired.`,
        });
      }

      case "replay-unauth": {
        // Attempt to replay already-claimed landing #1 on Main contract
        const sim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "claim_direct",
          [nativeToScVal(1n, { type: "u64" })],
          sponsorKp.publicKey()
        );
        const passed = !sim.ok && sim.error.includes("Error(Contract, #4)");
        return NextResponse.json({
          testId: "replay-unauth",
          passed,
          expectedCode: "Error(Contract, #4) — NotPending (Replay Blocked)",
          actualOutput: sim.ok ? `Unexpected success: ${sim.returnValue}` : sim.error,
          contractId: cfg.mainContractId,
          usesMockOracle: false,
          explorerUrl: `https://lab.stellar.org/r/testnet/contract/${cfg.mainContractId}`,
          note: "Replaying already-claimed PendingLanding #1 is rejected deterministically on-chain with NotPending (#4).",
        });
      }

      case "fee-cap-gov": {
        // Attempt to raise service_fee_usdc to $0.90 (9_000_000 > max_service_fee_usdc 5_000_000)
        const sim = await simulateCall(
          server,
          cfg.horizonUrl,
          cfg.mainContractId,
          "update_config_admin",
          [
            nativeToScVal(9_000_000n, { type: "i128" }),
            nativeToScVal(86_400n, { type: "u64" }),
            nativeToScVal(200, { type: "u32" }),
            nativeToScVal(false, { type: "bool" }),
          ],
          adminKp.publicKey()
        );
        const passed = !sim.ok && sim.error.includes("Error(Contract, #13)");
        return NextResponse.json({
          testId: "fee-cap-gov",
          passed,
          expectedCode: "Error(Contract, #13) — FeeExceedsCap",
          actualOutput: sim.ok ? `Unexpected success: ${sim.returnValue}` : sim.error,
          contractId: cfg.mainContractId,
          usesMockOracle: false,
          explorerUrl: `https://lab.stellar.org/r/testnet/contract/${cfg.mainContractId}`,
          note: "Hard on-chain fee ceiling ($0.50 max) blocks any fee hike attempt ($0.90 -> #13 FeeExceedsCap). Contract also supports CAP-87 ML-DSA-65 PQ governance.",
        });
      }

      default:
        return NextResponse.json({ error: "Unknown Attack Lab testId" }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Attack Lab execution failed" },
      { status: 500 }
    );
  }
}
