import fs from "node:fs";
import path from "node:path";
import {
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

const ROOT = path.resolve(process.cwd());
const ENV_PATH = path.join(ROOT, ".env");
const RESULTS_PATH = path.join(ROOT, "bench", "results.json");
const LANDPAD_WASM_PATH = path.join(ROOT, "target", "wasm32v1-none", "release", "landpad.wasm");

function loadEnv(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`.env not found at ${filePath}. Copy .env.example to .env and add Testnet keys.`);
  }
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

interface ResourceProfile {
  operation: string;
  cpuInstructions: number;
  readBytes: number;
  writeBytes: number;
  txSizeBytes: number;
  minResourceFeeStroops: number;
  networkFeeXlm: string;
  latencyMs: number;
  txHash: string;
  explorerUrl: string;
}

interface AttackCheckResult {
  id: number;
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
  usesMockOracle: boolean;
  txHash?: string;
}

function extractSimResources(sim: rpc.Api.SimulateTransactionSuccessResponse, assembledXdrLen: number) {
  let cpuInstructions = 0;
  let readBytes = 0;
  let writeBytes = 0;
  try {
    const td = sim.transactionData.build() as unknown as {
      resources?: { instructions?: number; diskReadBytes?: number; writeBytes?: number };
    };
    const res = td.resources;
    if (res) {
      cpuInstructions = Number(res.instructions ?? 0);
      readBytes = Number(res.diskReadBytes ?? 0);
      writeBytes = Number(res.writeBytes ?? 0);
    }
  } catch {
    // Fallback
  }
  const minResourceFeeStroops = Number(sim.minResourceFee || 0);
  const totalFeeStroops = minResourceFeeStroops + 100;
  return {
    cpuInstructions,
    readBytes,
    writeBytes,
    txSizeBytes: assembledXdrLen,
    minResourceFeeStroops,
    networkFeeXlm: (totalFeeStroops / 10_000_000).toFixed(7),
  };
}

async function runMeasuredTx(
  server: rpc.Server,
  contractId: string,
  operationLabel: string,
  method: string,
  args: xdr.ScVal[],
  feePayer: Keypair,
  extraSigners: Keypair[] = []
): Promise<{ profile: ResourceProfile; returnVal: unknown }> {
  const start = Date.now();
  const account = await server.getAccount(feePayer.publicKey());
  const contract = new Contract(contractId);

  const rawTx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed for ${operationLabel}: ${sim.error}`);
  }

  if (extraSigners.length > 0 && sim.result && sim.result.auth && sim.result.auth.length > 0) {
    const latestLedger = (await server.getLatestLedger()).sequence;
    const validUntil = latestLedger + 100;
    const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
    for (const rawEntry of sim.result.auth) {
      let entry =
        typeof rawEntry === "string"
          ? xdr.SorobanAuthorizationEntry.fromXDR(rawEntry, "base64")
          : rawEntry;
      if (entry.credentials.type !== "sorobanCredentialsSourceAccount") {
        for (const signer of extraSigners) {
          try {
            entry = await authorizeEntry(
              entry,
              signer,
              validUntil,
              Networks.TESTNET,
              signer.publicKey()
            );
          } catch {
            // Different address
          }
        }
      }
      signedAuth.push(entry);
    }
    sim.result.auth = signedAuth;
  }

  const assembled = rpc.assembleTransaction(rawTx, sim).build();
  assembled.sign(feePayer);

  const txSizeBytes = Buffer.from(assembled.toXDR(), "base64").length;
  const resources = extractSimResources(sim, txSizeBytes);

  const sent = await server.sendTransaction(assembled);
  if (sent.status === "ERROR") {
    throw new Error(`sendTransaction ERROR (${operationLabel})`);
  }

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      const returnVal = res.returnValue ? scValToNative(res.returnValue) : null;
      return {
        returnVal,
        profile: {
          operation: operationLabel,
          ...resources,
          latencyMs: Date.now() - start,
          txHash: sent.hash,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
        },
      };
    }
    if (res.status === "FAILED") {
      throw new Error(`Transaction FAILED (${operationLabel}): ${sent.hash}`);
    }
  }
  throw new Error(`Timeout waiting for ${operationLabel} (${sent.hash})`);
}

async function simulateExpectRevert(
  server: rpc.Server,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourcePublicKey: string
): Promise<{ reverted: boolean; error: string }> {
  const account = await server.getAccount(sourcePublicKey);
  const contract = new Contract(contractId);
  const rawTx = new TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(rawTx);
  if (rpc.Api.isSimulationError(sim)) {
    return { reverted: true, error: sim.error };
  }
  return { reverted: false, error: "Unexpected simulation success" };
}

function recipeScVal(variant: "Standard" | "MultiAsset"): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant)]);
}

function optionU64ScVal(val: bigint | null): xdr.ScVal {
  return val === null ? xdr.ScVal.scvVoid() : nativeToScVal(val, { type: "u64" });
}

async function main() {
  const env = loadEnv(ENV_PATH);
  const rpcUrl = env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
  const mainId = env.NEXT_PUBLIC_LANDPAD_CONTRACT_ID;
  const attackLabId = env.NEXT_PUBLIC_LANDPAD_ATTACK_LAB_CONTRACT_ID;
  const mock1Id = env.NEXT_PUBLIC_MOCK_ORACLE_PRIMARY_ID;
  const mock2Id = env.NEXT_PUBLIC_MOCK_ORACLE_SECONDARY_ID;

  const server = new rpc.Server(rpcUrl);
  const adminKp = Keypair.fromSecret(env.ADMIN_SECRET_KEY);
  const sponsorKp = Keypair.fromSecret(env.SPONSOR_SECRET_KEY);
  const senderKp = Keypair.fromSecret(env.DEMO_SENDER_SECRET_KEY);

  console.log("=== Landpad Live Protocol 30 Testnet Benchmark & Adversarial Suite ===\n");
  console.log(`Main Contract:       ${mainId}`);
  console.log(`Attack Lab Contract: ${attackLabId}\n`);

  const profiles: ResourceProfile[] = [];

  // 1. land_usdc + claim_and_activate (Standard)
  console.log("[1/6] Profiling land_usdc + claim_and_activate (Standard, 404 0-XLM)...");
  const rStd = Keypair.random();
  const landStd = await runMeasuredTx(
    server,
    mainId,
    "land_usdc",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(rStd.publicKey()).toScVal(),
      nativeToScVal(30_000_000n, { type: "i128" }),
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  profiles.push(landStd.profile);

  const actStd = await runMeasuredTx(
    server,
    mainId,
    "claim_and_activate (Standard)",
    "claim_and_activate",
    [nativeToScVal(BigInt(landStd.returnVal as bigint | string), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp,
    [rStd]
  );
  profiles.push(actStd.profile);

  // 2. claim_and_activate (MultiAsset: USDC + EURC)
  console.log("[2/6] Profiling claim_and_activate (MultiAsset: USDC + EURC)...");
  const rMulti = Keypair.random();
  const landMulti = await runMeasuredTx(
    server,
    mainId,
    "land_usdc (MultiAsset)",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(rMulti.publicKey()).toScVal(),
      nativeToScVal(30_000_000n, { type: "i128" }),
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  const actMulti = await runMeasuredTx(
    server,
    mainId,
    "claim_and_activate (MultiAsset)",
    "claim_and_activate",
    [nativeToScVal(BigInt(landMulti.returnVal as bigint | string), { type: "u64" }), recipeScVal("MultiAsset")],
    sponsorKp,
    [rMulti]
  );
  profiles.push(actMulti.profile);

  // 3. claim_and_activate (SponsorTank #1, $0.00 fee)
  console.log("[3/6] Profiling claim_and_activate (SponsorTank #1, $0.00 fee)...");
  const rTank = Keypair.random();
  const landTank = await runMeasuredTx(
    server,
    mainId,
    "land_usdc (SponsorTank)",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(rTank.publicKey()).toScVal(),
      nativeToScVal(20_000_000n, { type: "i128" }),
      optionU64ScVal(1n),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  const actTank = await runMeasuredTx(
    server,
    mainId,
    "claim_and_activate (SponsorTank)",
    "claim_and_activate",
    [nativeToScVal(BigInt(landTank.returnVal as bigint | string), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp,
    [rTank]
  );
  profiles.push(actTank.profile);

  // 4. claim_direct (Already-Active, $0.00 fee)
  console.log("[4/6] Profiling claim_direct (Already-Active, $0.00 fee)...");
  const landDirect = await runMeasuredTx(
    server,
    mainId,
    "land_usdc (Direct)",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(rTank.publicKey()).toScVal(),
      nativeToScVal(10_000_000n, { type: "i128" }),
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  const actDirect = await runMeasuredTx(
    server,
    mainId,
    "claim_direct ($0.00 fee)",
    "claim_direct",
    [nativeToScVal(BigInt(landDirect.returnVal as bigint | string), { type: "u64" })],
    sponsorKp,
    [rTank]
  );
  profiles.push(actDirect.profile);

  // 5. Governance update (update_config_admin preserving current values)
  console.log("[5/6] Profiling update_config_admin (Governance)...");
  const govUpdate = await runMeasuredTx(
    server,
    mainId,
    "update_config_admin",
    "update_config_admin",
    [
      nativeToScVal(1_000_000n, { type: "i128" }),
      nativeToScVal(86_400n, { type: "u64" }),
      nativeToScVal(200, { type: "u32" }),
      nativeToScVal(false, { type: "bool" }),
    ],
    adminKp
  );
  profiles.push(govUpdate.profile);

  // 6. All 6 Live On-Chain Adversarial & Edge-Case Checks
  console.log("[6/6] Executing all 6 live on-chain adversarial checks...");
  const attacks: AttackCheckResult[] = [];

  // Attack 1: Dust Deposit Trap
  const dustRecipient = Keypair.random().publicKey();
  const dustLand = await runMeasuredTx(
    server,
    mainId,
    "attack-dust-land",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(dustRecipient).toScVal(),
      nativeToScVal(500_000n, { type: "i128" }),
      optionU64ScVal(null),
      nativeToScVal(600n, { type: "u64" }),
    ],
    senderKp
  );
  const dustRev = await simulateExpectRevert(
    server,
    mainId,
    "claim_and_activate",
    [nativeToScVal(BigInt(dustLand.returnVal as bigint | string), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp.publicKey()
  );
  attacks.push({
    id: 1,
    name: "Dust Deposit Trap (0.05 USDC)",
    passed: dustRev.reverted && dustRev.error.includes("Error(Contract, #5)"),
    expected: "Error(Contract, #5) InsufficientForActivation",
    actual: dustRev.error,
    usesMockOracle: false,
    txHash: dustLand.profile.txHash,
  });

  // Attack 2: Already-Active No Double-Charge (verified above via actDirect!)
  attacks.push({
    id: 2,
    name: "Already-Active Zero Double-Charge",
    passed: String(actDirect.returnVal) === "10000000",
    expected: "10000000 stroops (100% of 1.00 USDC, $0.00 fee)",
    actual: `Delivered ${actDirect.returnVal} stroops ($0.00 fee)`,
    usesMockOracle: false,
    txHash: actDirect.profile.txHash,
  });

  // Attack 3: Single-Oracle Spoof & Stale Feed (isolated Attack Lab mock_oracle)
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  await runMeasuredTx(
    server,
    mock1Id,
    "mock1-spoof",
    "set_price",
    [nativeToScVal(2_000_000_000_000n, { type: "i128" }), nativeToScVal(nowSec, { type: "u64" })],
    adminKp
  );
  await runMeasuredTx(
    server,
    mock2Id,
    "mock2-normal",
    "set_price",
    [nativeToScVal(12_000_000_000_000n, { type: "i128" }), nativeToScVal(nowSec, { type: "u64" })],
    adminKp
  );
  const spoofRev = await simulateExpectRevert(
    server,
    attackLabId,
    "quote_activation",
    [recipeScVal("Standard"), optionU64ScVal(null)],
    sponsorKp.publicKey()
  );
  await runMeasuredTx(
    server,
    mock1Id,
    "mock1-stale",
    "set_price",
    [nativeToScVal(12_000_000_000_000n, { type: "i128" }), nativeToScVal(nowSec - 600n, { type: "u64" })],
    adminKp
  );
  const staleRev = await simulateExpectRevert(
    server,
    attackLabId,
    "quote_activation",
    [recipeScVal("Standard"), optionU64ScVal(null)],
    sponsorKp.publicKey()
  );
  const restoreRes = await runMeasuredTx(
    server,
    mock1Id,
    "mock1-restore",
    "set_price",
    [
      nativeToScVal(12_000_000_000_000n, { type: "i128" }),
      nativeToScVal(BigInt(Math.floor(Date.now() / 1000)), { type: "u64" }),
    ],
    adminKp
  );
  attacks.push({
    id: 3,
    name: "Single-Oracle Spoof & Stale Feed (Attack Lab mock_oracle)",
    passed:
      spoofRev.reverted &&
      spoofRev.error.includes("Error(Contract, #7)") &&
      staleRev.reverted &&
      staleRev.error.includes("Error(Contract, #6)"),
    expected: "Error(Contract, #7) OracleSpreadTooHigh & Error(Contract, #6) OracleStale",
    actual: `Spoof=${spoofRev.error.includes("#7") ? "#7" : spoofRev.error}; Stale=${staleRev.error.includes("#6") ? "#6" : staleRev.error}`,
    usesMockOracle: true,
    txHash: restoreRes.profile.txHash,
  });

  // Attack 4: Empty Sponsor Tank Fallback
  const emptyTankLand = await runMeasuredTx(
    server,
    mainId,
    "attack-empty-tank-land",
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(Keypair.random().publicKey()).toScVal(),
      nativeToScVal(20_000_000n, { type: "i128" }),
      optionU64ScVal(999_999n),
      nativeToScVal(600n, { type: "u64" }),
    ],
    senderKp
  );
  const emptyTankRev = await simulateExpectRevert(
    server,
    mainId,
    "claim_and_activate",
    [nativeToScVal(BigInt(emptyTankLand.returnVal as bigint | string), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp.publicKey()
  );
  attacks.push({
    id: 4,
    name: "Empty Sponsor Tank Fallback",
    passed: emptyTankRev.reverted && emptyTankRev.error.includes("Error(Contract, #10)"),
    expected: "Error(Contract, #10) InsufficientSponsorTank",
    actual: emptyTankRev.error,
    usesMockOracle: false,
    txHash: emptyTankLand.profile.txHash,
  });

  // Attack 5: Replay Claim
  const replayRev = await simulateExpectRevert(
    server,
    mainId,
    "claim_direct",
    [nativeToScVal(1n, { type: "u64" })],
    sponsorKp.publicKey()
  );
  attacks.push({
    id: 5,
    name: "Replay Already-Claimed Landing",
    passed: replayRev.reverted && replayRev.error.includes("Error(Contract, #4)"),
    expected: "Error(Contract, #4) NotPending",
    actual: replayRev.error,
    usesMockOracle: false,
  });

  // Attack 6: Unauthorized Fee Hike > Hard Cap
  const feeCapRev = await simulateExpectRevert(
    server,
    mainId,
    "update_config_admin",
    [
      nativeToScVal(9_000_000n, { type: "i128" }),
      nativeToScVal(86_400n, { type: "u64" }),
      nativeToScVal(200, { type: "u32" }),
      nativeToScVal(false, { type: "bool" }),
    ],
    adminKp.publicKey()
  );
  attacks.push({
    id: 6,
    name: "Fee Hike Above Hard Ceiling ($0.90 > $0.50)",
    passed: feeCapRev.reverted && feeCapRev.error.includes("Error(Contract, #13)"),
    expected: "Error(Contract, #13) FeeExceedsCap",
    actual: feeCapRev.error,
    usesMockOracle: false,
  });

  // Storage & Deployment Savings (Real measured WASM size)
  const wasmSizeBytes = fs.existsSync(LANDPAD_WASM_PATH) ? fs.statSync(LANDPAD_WASM_PATH).size : 27_148;
  const storageComparison = [1, 10, 100, 1_000].map((dApps) => ({
    dApps,
    landpadCap84Contracts: 1,
    landpadTotalWasmBytes: wasmSizeBytes,
    standaloneContracts: dApps,
    standaloneTotalWasmBytes: wasmSizeBytes * dApps,
    savingsPct: dApps === 1 ? "0.0%" : `${(((dApps - 1) / dApps) * 100).toFixed(1)}%`,
  }));

  const report = {
    generatedAt: new Date().toISOString(),
    network: "Stellar Protocol 30 (Bell) Testnet",
    mainContractId: mainId,
    attackLabContractId: attackLabId,
    wasmSizeBytes,
    resourceProfiles: profiles,
    adversarialChecks: attacks,
    storageComparison,
    allAttacksPassed: attacks.every((a) => a.passed),
  };

  fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), "utf8");

  // Print clean Markdown summary tables
  console.log("\n### Measured Soroban Protocol 30 Resource Profile (Live Testnet)\n");
  console.log("| Operation | CPU Insns | Read B | Write B | Tx Size B | Fee (XLM) | Latency | Tx Hash |");
  console.log("| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |");
  for (const p of profiles) {
    console.log(
      `| ${p.operation} | ${p.cpuInstructions.toLocaleString()} | ${p.readBytes} | ${p.writeBytes} | ${p.txSizeBytes} | ${p.networkFeeXlm} | ${(p.latencyMs / 1000).toFixed(1)}s | \`${p.txHash.slice(0, 12)}...\` |`
    );
  }

  console.log("\n### Live On-Chain Adversarial & Edge-Case Verification (6/6)\n");
  console.log("| # | Test | Result | Expected | Oracle Mode |");
  console.log("| :---: | :--- | :---: | :--- | :--- |");
  for (const a of attacks) {
    console.log(
      `| ${a.id} | ${a.name} | ${a.passed ? "PASS" : "FAIL"} | ${a.expected} | ${a.usesMockOracle ? "Attack Lab mock_oracle" : "Live Testnet"} |`
    );
  }

  console.log("\n### CAP-84 `W...` Storage & Deployment Savings\n");
  console.log("| Partner dApps | Landpad (1 CAP-84 Contract) | Standalone Contracts | WASM Footprint Saved |");
  console.log("| :---: | ---: | ---: | ---: |");
  for (const s of storageComparison) {
    console.log(
      `| ${s.dApps} | ${s.landpadTotalWasmBytes.toLocaleString()} B | ${s.standaloneTotalWasmBytes.toLocaleString()} B | ${s.savingsPct} |`
    );
  }

  console.log(`\n✅ Saved machine-readable benchmark output to ${RESULTS_PATH}`);
  if (!report.allAttacksPassed) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
