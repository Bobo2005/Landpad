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
import { toMuxedContractAddress } from "./muxed.js";
import {
  AccountStatus,
  ActivationQuote,
  ArrivalRecipe,
  LandingStatus,
  LandpadNetworkConfig,
  PendingLanding,
  PoolStats,
  ProtocolConfig,
  STELLAR_TESTNET_DEFAULTS,
} from "./types.js";

function recipeScVal(recipe: ArrivalRecipe): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(recipe)]);
}

function optionU64ScVal(val?: bigint | null): xdr.ScVal {
  return val === undefined || val === null
    ? xdr.ScVal.scvVoid()
    : nativeToScVal(val, { type: "u64" });
}

function parseEnumTag(val: unknown): string {
  if (typeof val === "string") return val;
  if (Array.isArray(val) && typeof val[0] === "string") return val[0];
  return String(val);
}

export interface TxResult<T = unknown> {
  hash: string;
  explorerUrl: string;
  returnValue: T;
}

export interface SponsoredClaimBuildResult {
  /** Base64 XDR of the prepared Soroban transaction with the 0-XLM recipient's auth entry signed. */
  transactionXdr: string;
  method: "claim_and_activate" | "claim_direct";
  validUntilLedger: number;
}

export class LandpadClient {
  public readonly config: LandpadNetworkConfig;
  public readonly server: rpc.Server;
  public readonly contract: Contract;

  constructor(partial?: Partial<LandpadNetworkConfig>) {
    this.config = {
      contractId: partial?.contractId ?? STELLAR_TESTNET_DEFAULTS.mainContractId,
      rpcUrl: partial?.rpcUrl ?? STELLAR_TESTNET_DEFAULTS.rpcUrl,
      horizonUrl: partial?.horizonUrl ?? STELLAR_TESTNET_DEFAULTS.horizonUrl,
      networkPassphrase: partial?.networkPassphrase ?? Networks.TESTNET,
      usdcIssuer: partial?.usdcIssuer ?? STELLAR_TESTNET_DEFAULTS.usdcIssuer,
      eurcIssuer: partial?.eurcIssuer ?? STELLAR_TESTNET_DEFAULTS.eurcIssuer,
    };
    this.server = new rpc.Server(this.config.rpcUrl);
    this.contract = new Contract(this.config.contractId);
  }

  public explorerTxUrl(hash: string): string {
    const net = this.config.networkPassphrase === Networks.PUBLIC ? "public" : "testnet";
    return `https://stellar.expert/explorer/${net}/tx/${hash}`;
  }

  // ---------------------------------------------------------------------------
  // Horizon Account & Trustline Auto-Detection
  // ---------------------------------------------------------------------------

  public async checkAccountStatus(address: string): Promise<AccountStatus> {
    const res = await fetch(`${this.config.horizonUrl}/accounts/${encodeURIComponent(address)}`);
    if (res.status === 404) {
      return {
        exists: false,
        httpStatus: 404,
        xlmBalance: "0.0000000",
        usdcBalance: "0.0000000",
        eurcBalance: "0.0000000",
        hasUsdcTrustline: false,
        hasEurcTrustline: false,
      };
    }
    if (!res.ok) {
      throw new Error(`Horizon returned HTTP ${res.status} for ${address}`);
    }
    const body = (await res.json()) as {
      balances: Array<{
        asset_type: string;
        asset_code?: string;
        asset_issuer?: string;
        balance: string;
      }>;
    };

    const native = body.balances.find((b) => b.asset_type === "native");
    const usdc = body.balances.find(
      (b) => b.asset_code === "USDC" && b.asset_issuer === this.config.usdcIssuer
    );
    const eurc = body.balances.find(
      (b) => b.asset_code === "EURC" && b.asset_issuer === this.config.eurcIssuer
    );

    return {
      exists: true,
      httpStatus: 200,
      xlmBalance: native?.balance ?? "0.0000000",
      usdcBalance: usdc?.balance ?? "0.0000000",
      eurcBalance: eurc?.balance ?? "0.0000000",
      hasUsdcTrustline: Boolean(usdc),
      hasEurcTrustline: Boolean(eurc),
    };
  }

  /**
   * Returns true if `address` already exists on-chain AND holds an active USDC trustline,
   * allowing callers to automatically route to `claimDirect` (`$0.00` activation fee).
   */
  public async isAccountActiveWithUsdc(address: string, usdcIssuer?: string): Promise<boolean> {
    const status = await this.checkAccountStatus(address);
    if (!status.exists) return false;
    if (!usdcIssuer || usdcIssuer === this.config.usdcIssuer) {
      return status.hasUsdcTrustline;
    }
    const res = await fetch(`${this.config.horizonUrl}/accounts/${encodeURIComponent(address)}`);
    if (!res.ok) return false;
    const body = (await res.json()) as {
      balances: Array<{ asset_code?: string; asset_issuer?: string }>;
    };
    return body.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === usdcIssuer);
  }

  // ---------------------------------------------------------------------------
  // Read-Only Contract Simulations
  // ---------------------------------------------------------------------------

  private async simulateReadOnly<T>(
    method: string,
    args: xdr.ScVal[],
    sourceAccount?: string
  ): Promise<T> {
    const simSource = sourceAccount ?? this.config.usdcIssuer;
    const account = await this.server.getAccount(simSource);
    const tx = new TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error in ${method}: ${sim.error}`);
    }
    if (!sim.result) {
      throw new Error(`Empty simulation result in ${method}`);
    }
    return scValToNative(sim.result.retval) as T;
  }

  public async quoteActivation(
    recipe: ArrivalRecipe,
    sponsorId?: bigint | null
  ): Promise<ActivationQuote> {
    const raw = await this.simulateReadOnly<Record<string, unknown>>("quote_activation", [
      recipeScVal(recipe),
      optionU64ScVal(sponsorId),
    ]);
    return {
      xlmNeeded: BigInt(raw.xlm_needed as bigint | string | number),
      xlmPriceUsd7: BigInt(raw.xlm_price_usd_7 as bigint | string | number),
      xlmCostUsdc: BigInt(raw.xlm_cost_usdc as bigint | string | number),
      serviceFeeUsdc: BigInt(raw.service_fee_usdc as bigint | string | number),
      totalFeeUsdc: BigInt(raw.total_fee_usdc as bigint | string | number),
      sponsored: Boolean(raw.sponsored),
    };
  }

  public async getLanding(landingId: bigint): Promise<PendingLanding> {
    const raw = await this.simulateReadOnly<Record<string, unknown>>("get_landing", [
      nativeToScVal(landingId, { type: "u64" }),
    ]);
    return {
      id: BigInt(raw.id as bigint | string | number),
      sender: String(raw.sender),
      recipient: String(raw.recipient),
      amountUsdc: BigInt(raw.amount_usdc as bigint | string | number),
      sponsorId:
        raw.sponsor_id === null || raw.sponsor_id === undefined
          ? null
          : BigInt(raw.sponsor_id as bigint | string | number),
      createdAt: BigInt(raw.created_at as bigint | string | number),
      expiresAt: BigInt(raw.expires_at as bigint | string | number),
      status: parseEnumTag(raw.status) as LandingStatus,
    };
  }

  public async getPoolStats(): Promise<PoolStats> {
    const raw = await this.simulateReadOnly<Record<string, unknown>>("get_pool_stats", []);
    return {
      totalPoolXlm: BigInt(raw.total_pool_xlm as bigint | string | number),
      totalPoolUsdc: BigInt(raw.total_pool_usdc as bigint | string | number),
      totalLpShares: BigInt(raw.total_lp_shares as bigint | string | number),
    };
  }

  public async getSponsorTank(sponsorId: bigint): Promise<bigint> {
    const raw = await this.simulateReadOnly<bigint | string | number>("get_sponsor_tank", [
      nativeToScVal(sponsorId, { type: "u64" }),
    ]);
    return BigInt(raw);
  }

  public async getLpShares(lpAddress: string): Promise<bigint> {
    const raw = await this.simulateReadOnly<bigint | string | number>("get_lp_shares", [
      new Address(lpAddress).toScVal(),
    ]);
    return BigInt(raw);
  }

  public async getConfig(): Promise<ProtocolConfig> {
    const raw = await this.simulateReadOnly<Record<string, unknown>>("get_config", []);
    return {
      admin: String(raw.admin),
      usdcToken: String(raw.usdc_token),
      eurcToken: String(raw.eurc_token),
      xlmToken: String(raw.xlm_token),
      oraclePrimary: String(raw.oracle_primary),
      oracleSecondary: String(raw.oracle_secondary),
      secondaryIsRedstone: Boolean(raw.secondary_is_redstone),
      cctpForwarder: String(raw.cctp_forwarder),
      serviceFeeUsdc: BigInt(raw.service_fee_usdc as bigint | string | number),
      maxServiceFeeUsdc: BigInt(raw.max_service_fee_usdc as bigint | string | number),
      maxOracleAgeSecs: BigInt(raw.max_oracle_age_secs as bigint | string | number),
      maxOracleSpreadBps: Number(raw.max_oracle_spread_bps),
      pqAdminPubkey: raw.pq_admin_pubkey ? new Uint8Array(raw.pq_admin_pubkey as Uint8Array) : null,
      governanceNonce: BigInt(raw.governance_nonce as bigint | string | number),
      paused: Boolean(raw.paused),
    };
  }

  // ---------------------------------------------------------------------------
  // 0-XLM Fee-Sponsored Claim Builder (for Browser + /api/sponsor-tx)
  // ---------------------------------------------------------------------------

  /**
   * Builds and signs the Soroban auth entry for a `0 XLM` recipient keypair using `sponsorAddress`
   * as the outer fee-paying transaction source account. The returned XDR can be sent directly to
   * `/api/sponsor-tx` (or signed by the sponsor keypair) and submitted on-chain.
   */
  public async buildSponsoredClaimTx(params: {
    sponsorAddress: string;
    recipientKeypair: Keypair;
    landingId: bigint;
    recipe?: ArrivalRecipe;
    direct?: boolean;
  }): Promise<SponsoredClaimBuildResult> {
    const method = params.direct ? "claim_direct" : "claim_and_activate";
    const args = params.direct
      ? [nativeToScVal(params.landingId, { type: "u64" })]
      : [nativeToScVal(params.landingId, { type: "u64" }), recipeScVal(params.recipe ?? "Standard")];

    const sponsorAccount = await this.server.getAccount(params.sponsorAddress);
    const rawTx = new TransactionBuilder(sponsorAccount, {
      fee: "1000000",
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(120)
      .build();

    const sim = await this.server.simulateTransaction(rawTx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }

    const latestLedger = (await this.server.getLatestLedger()).sequence;
    const validUntilLedger = latestLedger + 100;

    if (sim.result && sim.result.auth && sim.result.auth.length > 0) {
      const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
      for (const rawEntry of sim.result.auth) {
        let entry =
          typeof rawEntry === "string"
            ? xdr.SorobanAuthorizationEntry.fromXDR(rawEntry, "base64")
            : rawEntry;
        if (entry.credentials.type !== "sorobanCredentialsSourceAccount") {
          try {
            entry = await authorizeEntry(
              entry,
              params.recipientKeypair,
              validUntilLedger,
              this.config.networkPassphrase,
              params.recipientKeypair.publicKey()
            );
          } catch {
            // Entry belongs to another address; leave untouched.
          }
        }
        signedAuth.push(entry);
      }
      sim.result.auth = signedAuth;
    }

    const assembled = rpc.assembleTransaction(rawTx, sim).build();
    return {
      transactionXdr: assembled.toXDR(),
      method,
      validUntilLedger,
    };
  }

  // ---------------------------------------------------------------------------
  // Write Entrypoints (Submit & Wait for Confirmation)
  // ---------------------------------------------------------------------------

  private async submitInvoke<T>(
    method: string,
    args: xdr.ScVal[],
    feePayer: Keypair,
    extraSigners: Keypair[] = []
  ): Promise<TxResult<T>> {
    const account = await this.server.getAccount(feePayer.publicKey());
    const rawTx = new TransactionBuilder(account, {
      fee: "1000000",
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(60)
      .build();

    const sim = await this.server.simulateTransaction(rawTx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }

    if (extraSigners.length > 0 && sim.result && sim.result.auth && sim.result.auth.length > 0) {
      const latestLedger = (await this.server.getLatestLedger()).sequence;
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
                this.config.networkPassphrase,
                signer.publicKey()
              );
            } catch {
              // Entry belongs to another address.
            }
          }
        }
        signedAuth.push(entry);
      }
      sim.result.auth = signedAuth;
    }

    const assembled = rpc.assembleTransaction(rawTx, sim).build();
    assembled.sign(feePayer);

    const sent = await this.server.sendTransaction(assembled);
    if (sent.status === "ERROR") {
      throw new Error(`sendTransaction ERROR (${method}): ${sent.status}`);
    }

    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await this.server.getTransaction(sent.hash);
      if (res.status === "SUCCESS") {
        const returnValue = (res.returnValue ? scValToNative(res.returnValue) : null) as T;
        return {
          hash: sent.hash,
          explorerUrl: this.explorerTxUrl(sent.hash),
          returnValue,
        };
      }
      if (res.status === "FAILED") {
        throw new Error(`Transaction FAILED (${method}): ${sent.hash}`);
      }
    }
    throw new Error(`Timeout waiting for transaction ${sent.hash}`);
  }

  public async landUsdc(
    sender: Keypair,
    recipient: string,
    amountUsdc: bigint,
    sponsorId?: bigint | null,
    ttlSecs = 3600n
  ): Promise<TxResult<bigint>> {
    const res = await this.submitInvoke<bigint | string | number>(
      "land_usdc",
      [
        new Address(sender.publicKey()).toScVal(),
        new Address(recipient).toScVal(),
        nativeToScVal(amountUsdc, { type: "i128" }),
        optionU64ScVal(sponsorId),
        nativeToScVal(ttlSecs, { type: "u64" }),
      ],
      sender
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async claimAndActivate(
    sponsorFeePayer: Keypair,
    recipient: Keypair,
    landingId: bigint,
    recipe: ArrivalRecipe = "Standard"
  ): Promise<TxResult<bigint>> {
    const res = await this.submitInvoke<bigint | string | number>(
      "claim_and_activate",
      [nativeToScVal(landingId, { type: "u64" }), recipeScVal(recipe)],
      sponsorFeePayer,
      [recipient]
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async claimDirect(
    feePayer: Keypair,
    recipient: Keypair,
    landingId: bigint
  ): Promise<TxResult<bigint>> {
    const extras = feePayer.publicKey() === recipient.publicKey() ? [] : [recipient];
    const res = await this.submitInvoke<bigint | string | number>(
      "claim_direct",
      [nativeToScVal(landingId, { type: "u64" })],
      feePayer,
      extras
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async refundExpired(sender: Keypair, landingId: bigint): Promise<TxResult<bigint>> {
    const res = await this.submitInvoke<bigint | string | number>(
      "refund_expired",
      [nativeToScVal(landingId, { type: "u64" })],
      sender
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async depositXlmPool(lp: Keypair, amountXlm: bigint): Promise<TxResult<bigint>> {
    const res = await this.submitInvoke<bigint | string | number>(
      "deposit_xlm_pool",
      [new Address(lp.publicKey()).toScVal(), nativeToScVal(amountXlm, { type: "i128" })],
      lp
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async withdrawLp(lp: Keypair): Promise<TxResult<[bigint, bigint]>> {
    const res = await this.submitInvoke<[bigint | string, bigint | string]>(
      "withdraw_lp",
      [new Address(lp.publicKey()).toScVal()],
      lp
    );
    return {
      ...res,
      returnValue: [BigInt(res.returnValue[0]), BigInt(res.returnValue[1])],
    };
  }

  public async fundSponsorTank(
    sponsor: Keypair,
    sponsorId: bigint,
    amountXlm: bigint
  ): Promise<TxResult<bigint>> {
    const res = await this.submitInvoke<bigint | string | number>(
      "fund_sponsor_tank",
      [
        new Address(sponsor.publicKey()).toScVal(),
        nativeToScVal(sponsorId, { type: "u64" }),
        nativeToScVal(amountXlm, { type: "i128" }),
      ],
      sponsor
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }

  public async fundSponsorTankMuxed(
    sponsor: Keypair,
    sponsorId: bigint,
    amountXlm: bigint
  ): Promise<TxResult<bigint>> {
    const muxed = toMuxedContractAddress(this.config.contractId, sponsorId);
    const res = await this.submitInvoke<bigint | string | number>(
      "fund_sponsor_tank_muxed",
      [
        new Address(sponsor.publicKey()).toScVal(),
        muxed.toScVal(),
        nativeToScVal(amountXlm, { type: "i128" }),
      ],
      sponsor
    );
    return { ...res, returnValue: BigInt(res.returnValue) };
  }
}
