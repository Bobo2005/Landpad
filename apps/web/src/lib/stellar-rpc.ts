import { Account, rpc } from "@stellar/stellar-sdk";

const TRANSIENT_RE =
  /fetch failed|timeout|timed out|etimedout|econnreset|enotfound|eai_again|socket|network|502|503|504|account not found/i;

export async function withRpcRetry<T>(fn: () => Promise<T>, retries = 2, delayMs = 500): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < retries && TRANSIENT_RE.test(msg)) {
        await new Promise((r) => setTimeout(r, delayMs * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/**
 * Fetches a Stellar account sequence via Soroban RPC with retry, falling back
 * to Horizon if Soroban RPC hits a transient connect timeout (which stellar-sdk
 * otherwise surfaces misleadingly as "Account not found: G...").
 */
export async function getAccountWithFallback(
  server: rpc.Server,
  horizonUrl: string,
  address: string
): Promise<Account> {
  try {
    return await withRpcRetry(() => server.getAccount(address), 1, 400);
  } catch (rpcErr) {
    try {
      const res = await fetch(`${horizonUrl}/accounts/${encodeURIComponent(address)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { sequence?: string };
        if (data.sequence) {
          return new Account(address, data.sequence);
        }
      }
      if (res.status === 404) {
        throw new Error(`Stellar Testnet account ${address} is not funded yet.`);
      }
    } catch (horizonErr) {
      if (horizonErr instanceof Error && horizonErr.message.includes("not funded")) {
        throw horizonErr;
      }
    }
    throw rpcErr;
  }
}
