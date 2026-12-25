import { NextResponse } from "next/server";
import {
  Account,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { getLandpadServerConfig } from "@/lib/server-env";
import { withRpcRetry } from "@/lib/stellar-rpc";

async function simRead(
  server: rpc.Server,
  contract: Contract,
  source: string,
  method: string,
  args: xdr.ScVal[]
) {
  const account = new Account(source, "0");
  const tx = new TransactionBuilder(account, {
    fee: "100000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await withRpcRetry(() => server.simulateTransaction(tx), 2, 400);
  if (rpc.Api.isSimulationError(sim) || !sim.result) {
    throw new Error(rpc.Api.isSimulationError(sim) ? sim.error : `No result for ${method}`);
  }
  return scValToNative(sim.result.retval);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const recipeParam = searchParams.get("recipe") === "MultiAsset" ? "MultiAsset" : "Standard";
  const sponsored = searchParams.get("sponsored") === "true";
  const partnerIdParam = searchParams.get("partnerId");
  const partnerId =
    partnerIdParam !== null && partnerIdParam.trim() !== "" && /^\d+$/.test(partnerIdParam.trim())
      ? BigInt(partnerIdParam.trim())
      : 1n;

  const cfg = getLandpadServerConfig();
  const server = new rpc.Server(cfg.rpcUrl);
  const contract = new Contract(cfg.mainContractId);
  const simSource = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

  try {
    const [quoteRaw, poolRaw, tankRaw, configRaw] = await Promise.all([
      simRead(server, contract, simSource, "quote_activation", [
        xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(recipeParam)]),
        sponsored ? nativeToScVal(partnerId, { type: "u64" }) : xdr.ScVal.scvVoid(),
      ]) as Promise<Record<string, unknown>>,
      simRead(server, contract, simSource, "get_pool_stats", []) as Promise<Record<string, unknown>>,
      simRead(server, contract, simSource, "get_sponsor_tank", [
        nativeToScVal(partnerId, { type: "u64" }),
      ]) as Promise<bigint | string | number>,
      simRead(server, contract, simSource, "get_config", []) as Promise<Record<string, unknown>>,
    ]);

    return NextResponse.json({
      recipe: recipeParam,
      contractId: cfg.mainContractId,
      partnerId: partnerId.toString(),
      quote: {
        xlmNeeded: String(quoteRaw.xlm_needed),
        xlmPriceUsd7: String(quoteRaw.xlm_price_usd_7),
        xlmCostUsdc: String(quoteRaw.xlm_cost_usdc),
        serviceFeeUsdc: String(quoteRaw.service_fee_usdc),
        totalFeeUsdc: String(quoteRaw.total_fee_usdc),
        sponsored: Boolean(quoteRaw.sponsored),
      },
      pool: {
        totalPoolXlm: String(poolRaw.total_pool_xlm),
        totalPoolUsdc: String(poolRaw.total_pool_usdc),
        totalLpShares: String(poolRaw.total_lp_shares),
      },
      sponsorTank1Xlm: String(tankRaw),
      config: {
        serviceFeeUsdc: String(configRaw.service_fee_usdc),
        maxServiceFeeUsdc: String(configRaw.max_service_fee_usdc),
        maxOracleAgeSecs: String(configRaw.max_oracle_age_secs),
        maxOracleSpreadBps: Number(configRaw.max_oracle_spread_bps),
        governanceNonce: String(configRaw.governance_nonce),
        paused: Boolean(configRaw.paused),
        pqEnabled: Boolean(configRaw.pq_admin_pubkey),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch live quote" },
      { status: 500 }
    );
  }
}
