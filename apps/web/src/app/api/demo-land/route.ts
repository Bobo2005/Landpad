import { NextResponse } from "next/server";
import {
  Address,
  Contract,
  Keypair,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getLandpadServerConfig } from "@/lib/server-env";
import { getAccountWithFallback, withRpcRetry } from "@/lib/stellar-rpc";

const MIN_DEMO_USDC = 0.01;
const MAX_DEMO_USDC = 25.0;

export const maxDuration = 60;

export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`demo-land:${ip}`, 20, 60_000)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a few seconds and retry." },
      { status: 429 }
    );
  }

  const cfg = getLandpadServerConfig();
  if (!cfg.demoSenderSecret) {
    return NextResponse.json(
      { error: "DEMO_SENDER_SECRET_KEY is not configured on the server" },
      { status: 500 }
    );
  }

  let body: {
    recipient?: string;
    amountUsdc?: number;
    sponsorId?: number | null;
    useAttackLab?: boolean;
    ttlSecs?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.recipient || !StrKey.isValidEd25519PublicKey(body.recipient)) {
    return NextResponse.json({ error: "Invalid Stellar G... recipient address" }, { status: 400 });
  }

  const amountNum = body.amountUsdc ?? 5.0;
  if (typeof amountNum !== "number" || Number.isNaN(amountNum) || amountNum < MIN_DEMO_USDC || amountNum > MAX_DEMO_USDC) {
    return NextResponse.json(
      { error: `amountUsdc must be between ${MIN_DEMO_USDC} and ${MAX_DEMO_USDC} USDC` },
      { status: 400 }
    );
  }

  const amountStroops = BigInt(Math.round(amountNum * 10_000_000));
  const sponsorId =
    body.sponsorId !== undefined && body.sponsorId !== null ? BigInt(body.sponsorId) : null;
  const ttlSecs = BigInt(Math.max(60, Math.min(86_400, body.ttlSecs ?? 3_600)));
  const contractId = body.useAttackLab ? cfg.attackLabContractId : cfg.mainContractId;

  try {
    const senderKp = Keypair.fromSecret(cfg.demoSenderSecret);
    const server = new rpc.Server(cfg.rpcUrl);
    const account = await getAccountWithFallback(server, cfg.horizonUrl, senderKp.publicKey());
    const contract = new Contract(contractId);

    const rawTx = new TransactionBuilder(account, {
      fee: "1000000",
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          "land_usdc",
          new Address(senderKp.publicKey()).toScVal(),
          new Address(body.recipient).toScVal(),
          nativeToScVal(amountStroops, { type: "i128" }),
          sponsorId === null ? xdr.ScVal.scvVoid() : nativeToScVal(sponsorId, { type: "u64" }),
          nativeToScVal(ttlSecs, { type: "u64" })
        )
      )
      .setTimeout(60)
      .build();

    const sim = await withRpcRetry(() => server.simulateTransaction(rawTx), 2, 400);
    if (rpc.Api.isSimulationError(sim)) {
      return NextResponse.json({ error: `Simulation failed: ${sim.error}` }, { status: 400 });
    }

    const assembled = rpc.assembleTransaction(rawTx, sim).build();
    assembled.sign(senderKp);

    const sent = await withRpcRetry(() => server.sendTransaction(assembled), 1, 400);
    if (sent.status === "ERROR") {
      return NextResponse.json({ error: "Soroban RPC rejected land_usdc transaction" }, { status: 400 });
    }

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await server.getTransaction(sent.hash);
      if (res.status === "SUCCESS") {
        const landingId = res.returnValue ? String(scValToNative(res.returnValue)) : null;
        return NextResponse.json({
          landingId,
          hash: sent.hash,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
          contractId,
          recipient: body.recipient,
          amountUsdc: amountNum,
          amountStroops: amountStroops.toString(),
          sponsorId: sponsorId === null ? null : sponsorId.toString(),
        });
      }
      if (res.status === "FAILED") {
        return NextResponse.json({ error: "land_usdc failed on-chain", hash: sent.hash }, { status: 400 });
      }
    }

    return NextResponse.json({ error: "Timed out waiting for land_usdc confirmation" }, { status: 504 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to execute demo land_usdc" },
      { status: 500 }
    );
  }
}
