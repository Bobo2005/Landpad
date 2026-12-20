import fs from "node:fs";
import path from "node:path";
import {
  Address,
  Contract,
  Horizon,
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

function loadEnv(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

async function checkHorizonStatus(horizonUrl: string, pubkey: string) {
  const res = await fetch(`${horizonUrl}/accounts/${pubkey}`);
  if (res.status === 404) return { exists: false as const, status: 404 };
  if (!res.ok) throw new Error(`Horizon error ${res.status} for ${pubkey}`);
  const data = (await res.json()) as {
    balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }>;
  };
  return { exists: true as const, status: 200, balances: data.balances };
}

async function submitAndWait(server: rpc.Server, tx: ReturnType<TransactionBuilder["build"]>) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(sent.errorResult?.toXDR("base64") || sent)}`);
  }
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      return { hash: sent.hash, res };
    }
    if (res.status === "FAILED") {
      throw new Error(`Transaction FAILED (${sent.hash})`);
    }
  }
  throw new Error(`Timeout waiting for tx ${sent.hash}`);
}

async function invokeContract(
  server: rpc.Server,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  feePayer: Keypair,
  extraSigners: Keypair[] = []
) {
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
    throw new Error(`Simulation failed for ${method}: ${sim.error}`);
  }

  // Sign Soroban auth entries for any extra signer (e.g., 0-XLM recipient!)
  const latestLedger = (await server.getLatestLedger()).sequence;
  const validUntil = latestLedger + 100;
  const signerByPub = new Map<string, Keypair>();
  for (const kp of extraSigners) {
    signerByPub.set(kp.publicKey(), kp);
  }

  if (extraSigners.length > 0 && sim.result && sim.result.auth && sim.result.auth.length > 0) {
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
            // Entry belongs to a different signer address; skip cleanly.
          }
        }
      }
      signedAuth.push(entry);
    }
    sim.result.auth = signedAuth;
  }

  const assembled = rpc.assembleTransaction(rawTx, sim).build();
  assembled.sign(feePayer);

  const { hash, res } = await submitAndWait(server, assembled);
  const returnVal = res.returnValue ? scValToNative(res.returnValue) : null;
  return { hash, returnVal };
}

function recipeScVal(variant: "Standard" | "MultiAsset"): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant)]);
}

function optionU64ScVal(val: bigint | null): xdr.ScVal {
  return val === null ? xdr.ScVal.scvVoid() : nativeToScVal(val, { type: "u64" });
}

function formatBalances(
  balances: Array<{ asset_type: string; asset_code?: string; balance: string }>
): string {
  return balances
    .map((b) => `${b.asset_type === "native" ? "XLM" : b.asset_code}: ${b.balance}`)
    .join(" | ");
}

async function main() {
  const env = loadEnv(ENV_PATH);
  const rpcUrl = env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
  const horizonUrl = env.NEXT_PUBLIC_STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
  const mainId = env.NEXT_PUBLIC_LANDPAD_CONTRACT_ID;

  const server = new rpc.Server(rpcUrl);
  const sponsorKp = Keypair.fromSecret(env.SPONSOR_SECRET_KEY);
  const senderKp = Keypair.fromSecret(env.DEMO_SENDER_SECRET_KEY);

  // Check Demo Sender USDC balance first
  const senderState = await checkHorizonStatus(horizonUrl, senderKp.publicKey());
  if (!senderState.exists) throw new Error("Demo Sender does not exist on Testnet");
  const senderUsdc = senderState.balances.find((b) => b.asset_code === "USDC");
  console.log(`Demo Sender (${senderKp.publicKey()}) USDC balance: ${senderUsdc?.balance ?? "0"}`);
  if (!senderUsdc || Number(senderUsdc.balance) < 15) {
    throw new Error(`Demo Sender needs at least 15 Testnet USDC (currently ${senderUsdc?.balance ?? "0"}).`);
  }

  const results: Record<string, unknown> = {};

  // =========================================================================
  // 1. STANDARD RECIPE: Brand-new 404 (0 XLM) account -> Active + USDC in 1 tx
  // =========================================================================
  console.log("\n=== 1. STANDARD RECIPE (404 0-XLM -> Active + USDC in 1 Atomic Tx) ===");
  const r1 = Keypair.random();
  const r1Before = await checkHorizonStatus(horizonUrl, r1.publicKey());
  console.log(`  Recipient 1: ${r1.publicKey()} -> Horizon BEFORE: HTTP ${r1Before.status}`);
  if (r1Before.exists) throw new Error("Expected 404 before activation");

  const land1 = await invokeContract(
    server,
    mainId,
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(r1.publicKey()).toScVal(),
      nativeToScVal(50_000_000n, { type: "i128" }), // 5.00 USDC
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  console.log(`  land_usdc (id=${land1.returnVal}): https://stellar.expert/explorer/testnet/tx/${land1.hash}`);

  const act1 = await invokeContract(
    server,
    mainId,
    "claim_and_activate",
    [nativeToScVal(BigInt(land1.returnVal), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp,
    [r1]
  );
  console.log(`  claim_and_activate (Standard, net=${act1.returnVal}): https://stellar.expert/explorer/testnet/tx/${act1.hash}`);

  const r1After = await checkHorizonStatus(horizonUrl, r1.publicKey());
  if (!r1After.exists) throw new Error("Expected 200 after activation");
  console.log(`  Horizon AFTER: HTTP ${r1After.status} | ${formatBalances(r1After.balances)}`);
  results.standard = {
    recipient: r1.publicKey(),
    landingId: String(land1.returnVal),
    landTx: land1.hash,
    activateTx: act1.hash,
    afterBalances: r1After.balances,
  };

  // =========================================================================
  // 2. MULTI-ASSET RECIPE: Brand-new 404 (0 XLM) -> Active + USDC + EURC in 1 tx
  // =========================================================================
  console.log("\n=== 2. MULTI-ASSET RECIPE (404 0-XLM -> Active + USDC + EURC in 1 Atomic Tx) ===");
  const r2 = Keypair.random();
  const r2Before = await checkHorizonStatus(horizonUrl, r2.publicKey());
  console.log(`  Recipient 2: ${r2.publicKey()} -> Horizon BEFORE: HTTP ${r2Before.status}`);

  const land2 = await invokeContract(
    server,
    mainId,
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(r2.publicKey()).toScVal(),
      nativeToScVal(50_000_000n, { type: "i128" }), // 5.00 USDC
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  console.log(`  land_usdc (id=${land2.returnVal}): https://stellar.expert/explorer/testnet/tx/${land2.hash}`);

  const act2 = await invokeContract(
    server,
    mainId,
    "claim_and_activate",
    [nativeToScVal(BigInt(land2.returnVal), { type: "u64" }), recipeScVal("MultiAsset")],
    sponsorKp,
    [r2]
  );
  console.log(`  claim_and_activate (MultiAsset, net=${act2.returnVal}): https://stellar.expert/explorer/testnet/tx/${act2.hash}`);

  const r2After = await checkHorizonStatus(horizonUrl, r2.publicKey());
  if (!r2After.exists) throw new Error("Expected 200 after MultiAsset activation");
  console.log(`  Horizon AFTER: HTTP ${r2After.status} | ${formatBalances(r2After.balances)}`);
  results.multiAsset = {
    recipient: r2.publicKey(),
    landingId: String(land2.returnVal),
    landTx: land2.hash,
    activateTx: act2.hash,
    afterBalances: r2After.balances,
  };

  // =========================================================================
  // 3. SPONSOR TANK ($0.00 FEE): Brand-new 404 (0 XLM) -> 100% USDC + 2.0 XLM
  // =========================================================================
  console.log("\n=== 3. SPONSOR TANK #1 ($0.00 Fee -> 100% USDC + 2.0 XLM in 1 Atomic Tx) ===");
  const r3 = Keypair.random();
  const r3Before = await checkHorizonStatus(horizonUrl, r3.publicKey());
  console.log(`  Recipient 3: ${r3.publicKey()} -> Horizon BEFORE: HTTP ${r3Before.status}`);

  const land3 = await invokeContract(
    server,
    mainId,
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(r3.publicKey()).toScVal(),
      nativeToScVal(30_000_000n, { type: "i128" }), // 3.00 USDC
      optionU64ScVal(1n), // Sponsor Tank #1
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  console.log(`  land_usdc (id=${land3.returnVal}, sponsor=1): https://stellar.expert/explorer/testnet/tx/${land3.hash}`);

  const act3 = await invokeContract(
    server,
    mainId,
    "claim_and_activate",
    [nativeToScVal(BigInt(land3.returnVal), { type: "u64" }), recipeScVal("Standard")],
    sponsorKp,
    [r3]
  );
  console.log(`  claim_and_activate (SponsorTank, net=${act3.returnVal}): https://stellar.expert/explorer/testnet/tx/${act3.hash}`);

  const r3After = await checkHorizonStatus(horizonUrl, r3.publicKey());
  if (!r3After.exists) throw new Error("Expected 200 after SponsorTank activation");
  console.log(`  Horizon AFTER: HTTP ${r3After.status} | ${formatBalances(r3After.balances)}`);
  results.sponsorTank = {
    recipient: r3.publicKey(),
    landingId: String(land3.returnVal),
    landTx: land3.hash,
    activateTx: act3.hash,
    afterBalances: r3After.balances,
  };

  // =========================================================================
  // 4. CLAIM_DIRECT (Already-Active Account -> 100% USDC, $0.00 fee)
  // =========================================================================
  console.log("\n=== 4. CLAIM_DIRECT (Already-Active Account -> $0.00 Fee Fast-Path) ===");
  const land4 = await invokeContract(
    server,
    mainId,
    "land_usdc",
    [
      new Address(senderKp.publicKey()).toScVal(),
      new Address(r3.publicKey()).toScVal(),
      nativeToScVal(20_000_000n, { type: "i128" }), // 2.00 USDC
      optionU64ScVal(null),
      nativeToScVal(3600n, { type: "u64" }),
    ],
    senderKp
  );
  console.log(`  land_usdc (id=${land4.returnVal}): https://stellar.expert/explorer/testnet/tx/${land4.hash}`);

  const direct4 = await invokeContract(
    server,
    mainId,
    "claim_direct",
    [nativeToScVal(BigInt(land4.returnVal), { type: "u64" })],
    sponsorKp,
    [r3]
  );
  console.log(`  claim_direct (net=${direct4.returnVal}): https://stellar.expert/explorer/testnet/tx/${direct4.hash}`);

  const r3Final = await checkHorizonStatus(horizonUrl, r3.publicKey());
  if (!r3Final.exists) throw new Error("Expected 200 after claim_direct");
  console.log(`  Horizon FINAL: HTTP ${r3Final.status} | ${formatBalances(r3Final.balances)}`);
  results.claimDirect = {
    recipient: r3.publicKey(),
    landingId: String(land4.returnVal),
    landTx: land4.hash,
    claimTx: direct4.hash,
    afterBalances: r3Final.balances,
  };

  console.log("\n✅ ALL 4 LIVE STELLAR PROTOCOL 30 TESTNET FLOWS VERIFIED!");
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
