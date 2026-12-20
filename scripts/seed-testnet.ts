import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  Asset,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const ROOT = path.resolve(process.cwd());
const ENV_PATH = path.join(ROOT, ".env");

function loadEnv(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`.env not found at ${filePath}. Copy .env.example to .env and add your Testnet keys first.`);
  }
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

const STELLAR_BIN = path.join(
  process.env.USERPROFILE || process.env.HOME || "",
  ".cargo",
  "bin",
  process.platform === "win32" ? "stellar.exe" : "stellar"
);

function stellarInvoke(contractId: string, sourceSecret: string, args: string[]): string {
  const fullArgs = [
    "contract",
    "invoke",
    "--id",
    contractId,
    "--network",
    "testnet",
    "--",
    ...args,
  ];
  return execFileSync(STELLAR_BIN, fullArgs, {
    encoding: "utf8",
    env: { ...process.env, STELLAR_ACCOUNT: sourceSecret },
  }).trim();
}

async function ensureFriendbot(horizon: Horizon.Server, pubkey: string, label: string) {
  try {
    await horizon.loadAccount(pubkey);
    console.log(`  [OK] ${label} (${pubkey}) exists on Testnet`);
  } catch {
    console.log(`  [FUND] Funding ${label} (${pubkey}) via Friendbot...`);
    const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pubkey)}`);
    if (!res.ok) throw new Error(`Friendbot failed for ${pubkey}: ${res.status}`);
  }
}

async function ensureUsdcTrustline(horizon: Horizon.Server, kp: Keypair, label: string) {
  const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
  const account = await horizon.loadAccount(kp.publicKey());
  const existing = account.balances.find(
    (b) => b.asset_type !== "native" && "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === usdc.issuer
  );
  if (existing && "balance" in existing) {
    console.log(`  [OK] ${label} USDC trustline active (balance: ${existing.balance} USDC)`);
    return Number(existing.balance);
  }

  console.log(`  [TRUST] Opening Circle Testnet USDC trustline on ${label}...`);
  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .setTimeout(60)
    .build();
  tx.sign(kp);
  await horizon.submitTransaction(tx);
  console.log(`  [OK] USDC trustline opened on ${label}`);
  return 0;
}

async function main() {
  const env = loadEnv(ENV_PATH);
  const horizonUrl = env.NEXT_PUBLIC_STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
  const horizon = new Horizon.Server(horizonUrl);

  const mainId = env.NEXT_PUBLIC_LANDPAD_CONTRACT_ID;
  const attackLabId = env.NEXT_PUBLIC_LANDPAD_ATTACK_LAB_CONTRACT_ID;
  if (!mainId || !attackLabId) {
    throw new Error("Missing deployed contract IDs in .env. Run scripts/deploy-testnet.ps1 first.");
  }

  const adminKp = Keypair.fromSecret(env.ADMIN_SECRET_KEY);
  const sponsorKp = Keypair.fromSecret(env.SPONSOR_SECRET_KEY);
  const senderKp = Keypair.fromSecret(env.DEMO_SENDER_SECRET_KEY);

  console.log("=== 1. Verifying Your Testnet Accounts ===");
  await ensureFriendbot(horizon, adminKp.publicKey(), "Admin");
  await ensureFriendbot(horizon, sponsorKp.publicKey(), "Sponsor");
  await ensureFriendbot(horizon, senderKp.publicKey(), "Demo Sender");

  console.log("\n=== 2. Seeding Main Landpad Reserve Pool (50 XLM) & Sponsor Tank #1 (20 XLM) ===");
  const poolStatsRaw = stellarInvoke(mainId, env.ADMIN_SECRET_KEY, ["get_pool_stats"]);
  console.log("  Current Main Pool Stats:", poolStatsRaw);
  const poolStats = JSON.parse(poolStatsRaw);
  if (BigInt(poolStats.total_pool_xlm) < 500_000_000n) {
    console.log("  Depositing 50 XLM into Main Reserve Pool...");
    stellarInvoke(mainId, env.ADMIN_SECRET_KEY, [
      "deposit_xlm_pool",
      "--lp",
      adminKp.publicKey(),
      "--amount_xlm",
      "500000000",
    ]);
  } else {
    console.log("  [OK] Main Reserve Pool already seeded (>= 50 XLM)");
  }

  const tankRaw = stellarInvoke(mainId, env.ADMIN_SECRET_KEY, ["get_sponsor_tank", "--sponsor_id", "1"]);
  if (BigInt(tankRaw.replace(/"/g, "")) < 200_000_000n) {
    console.log("  Funding Main Sponsor Tank #1 with 20 XLM...");
    stellarInvoke(mainId, env.SPONSOR_SECRET_KEY, [
      "fund_sponsor_tank",
      "--sponsor",
      sponsorKp.publicKey(),
      "--sponsor_id",
      "1",
      "--amount_xlm",
      "200000000",
    ]);
  } else {
    console.log("  [OK] Main Sponsor Tank #1 already funded (>= 20 XLM)");
  }

  console.log("\n=== 3. Seeding Attack Lab Landpad Reserve Pool (10 XLM) ===");
  const attackStats = JSON.parse(stellarInvoke(attackLabId, env.ADMIN_SECRET_KEY, ["get_pool_stats"]));
  if (BigInt(attackStats.total_pool_xlm) < 100_000_000n) {
    stellarInvoke(attackLabId, env.ADMIN_SECRET_KEY, [
      "deposit_xlm_pool",
      "--lp",
      adminKp.publicKey(),
      "--amount_xlm",
      "100000000",
    ]);
    console.log("  [OK] Attack Lab Reserve Pool seeded with 10 XLM");
  } else {
    console.log("  [OK] Attack Lab Reserve Pool already seeded");
  }

  console.log("\n=== 4. Verifying LIVE Dual-Oracle Quote on Main Landpad (Reflector + RedStone) ===");
  const liveQuote = stellarInvoke(mainId, env.ADMIN_SECRET_KEY, [
    "quote_activation",
    "--recipe",
    "Standard",
  ]);
  console.log("  LIVE Main Quote (Standard):", liveQuote);

  console.log("\n=== 5. Ensuring Demo Sender Circle Testnet USDC Trustline ===");
  const usdcBal = await ensureUsdcTrustline(horizon, senderKp, "Demo Sender");
  if (usdcBal < 10) {
    console.log("\n⚠️  ACTION NEEDED (10 seconds):");
    console.log(`   Your Demo Sender (${senderKp.publicKey()}) has ${usdcBal} Testnet USDC.`);
    console.log("   Visit https://faucet.circle.com -> select 'Stellar' -> 'USDC' -> paste:");
    console.log(`   ${senderKp.publicKey()}`);
  } else {
    console.log(`\n✅ Your Demo Sender is ready with ${usdcBal} Circle Testnet USDC!`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
