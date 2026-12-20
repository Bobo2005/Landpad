import { NextResponse } from "next/server";
import {
  Address,
  Keypair,
  Networks,
  Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getLandpadServerConfig } from "@/lib/server-env";

const ALLOWED_FUNCTIONS = new Set(["claim_and_activate", "claim_direct"]);

export const maxDuration = 60;

export async function GET() {
  const cfg = getLandpadServerConfig();
  if (!cfg.sponsorSecret) {
    return NextResponse.json(
      { error: "SPONSOR_SECRET_KEY is not configured on the server" },
      { status: 500 }
    );
  }
  const sponsorPublicKey = Keypair.fromSecret(cfg.sponsorSecret).publicKey();
  return NextResponse.json({
    network: "TESTNET",
    sponsorPublicKey,
    mainContractId: cfg.mainContractId,
    attackLabContractId: cfg.attackLabContractId,
  });
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`sponsor:${ip}`, 30, 60_000)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a few seconds and retry." },
      { status: 429 }
    );
  }

  const cfg = getLandpadServerConfig();
  if (!cfg.sponsorSecret) {
    return NextResponse.json(
      { error: "SPONSOR_SECRET_KEY is not configured on the server" },
      { status: 500 }
    );
  }

  let body: { transactionXdr?: string };
  try {
    body = (await req.json()) as { transactionXdr?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.transactionXdr || typeof body.transactionXdr !== "string") {
    return NextResponse.json({ error: "Missing transactionXdr" }, { status: 400 });
  }

  const sponsorKp = Keypair.fromSecret(cfg.sponsorSecret);
  const allowedContracts = new Set([cfg.mainContractId, cfg.attackLabContractId]);

  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(body.transactionXdr, Networks.TESTNET);
    if (!(parsed instanceof Transaction)) {
      return NextResponse.json(
        { error: "Forbidden: FeeBump inner transactions are not accepted directly." },
        { status: 403 }
      );
    }
    tx = parsed;
  } catch {
    return NextResponse.json({ error: "Invalid Stellar Testnet transaction XDR" }, { status: 400 });
  }

  // STRICT ALLOWLIST 1: Source account must match the Testnet sponsor account
  if (tx.source !== sponsorKp.publicKey()) {
    return NextResponse.json(
      { error: "Forbidden: Transaction source account must be the Landpad Testnet sponsor." },
      { status: 403 }
    );
  }

  // STRICT ALLOWLIST 2: Exactly one InvokeHostFunction operation
  if (tx.operations.length !== 1) {
    return NextResponse.json(
      { error: "Forbidden: Sponsored transactions must contain exactly 1 operation." },
      { status: 403 }
    );
  }

  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") {
    return NextResponse.json(
      { error: `Forbidden: Operation type '${op.type}' is not allowed.` },
      { status: 403 }
    );
  }

  // STRICT ALLOWLIST 3: Must invoke allowed Landpad contract & claim_* function ONLY
  const hostFn = op.func as unknown as {
    type?: string;
    value?: { contractAddress: xdr.ScAddress; functionName: string | Uint8Array };
    switch?: () => { name: string };
    invokeContract?: () => { contractAddress: () => xdr.ScAddress; functionName: () => Buffer | string };
  };

  let targetContractId = "";
  let targetFnName = "";
  try {
    if (typeof hostFn.type === "string" && hostFn.type === "hostFunctionTypeInvokeContract" && hostFn.value) {
      targetContractId = Address.fromScAddress(hostFn.value.contractAddress).toString();
      targetFnName =
        typeof hostFn.value.functionName === "string"
          ? hostFn.value.functionName
          : new TextDecoder().decode(hostFn.value.functionName);
    } else if (typeof hostFn.switch === "function" && hostFn.switch().name === "hostFunctionTypeInvokeContract" && hostFn.invokeContract) {
      const inv = hostFn.invokeContract();
      targetContractId = Address.fromScAddress(inv.contractAddress()).toString();
      targetFnName = inv.functionName().toString();
    } else {
      return NextResponse.json(
        { error: "Forbidden: Only contract invocation host functions are allowed." },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Forbidden: Unable to verify Soroban contract invocation." },
      { status: 403 }
    );
  }

  if (!allowedContracts.has(targetContractId)) {
    return NextResponse.json(
      { error: `Forbidden: Contract '${targetContractId}' is not on the Landpad allowlist.` },
      { status: 403 }
    );
  }

  if (!ALLOWED_FUNCTIONS.has(targetFnName)) {
    return NextResponse.json(
      { error: `Forbidden: Function '${targetFnName}' is not allowed for fee sponsorship.` },
      { status: 403 }
    );
  }

  // Sign & submit the allowlisted Testnet claim transaction
  try {
    tx.sign(sponsorKp);
    const server = new rpc.Server(cfg.rpcUrl);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") {
      return NextResponse.json(
        { error: "Soroban RPC rejected transaction", status: sent.status },
        { status: 400 }
      );
    }

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await server.getTransaction(sent.hash);
      if (res.status === "SUCCESS") {
        const returnValue = res.returnValue ? String(scValToNative(res.returnValue)) : null;
        return NextResponse.json({
          hash: sent.hash,
          explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
          contractId: targetContractId,
          functionName: targetFnName,
          returnValue,
        });
      }
      if (res.status === "FAILED") {
        return NextResponse.json(
          {
            error: "Transaction failed on-chain",
            hash: sent.hash,
            explorerUrl: `https://stellar.expert/explorer/testnet/tx/${sent.hash}`,
          },
          { status: 400 }
        );
      }
    }

    return NextResponse.json({ error: "Timed out waiting for Soroban confirmation", hash: sent.hash }, { status: 504 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to submit sponsored transaction" },
      { status: 500 }
    );
  }
}
