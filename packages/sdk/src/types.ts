export type ArrivalRecipe = "Standard" | "MultiAsset";

export type LandingStatus = "Pending" | "Claimed" | "Refunded";

export interface PendingLanding {
  id: bigint;
  sender: string;
  recipient: string;
  amountUsdc: bigint;
  sponsorId: bigint | null;
  createdAt: bigint;
  expiresAt: bigint;
  status: LandingStatus;
}

export interface ActivationQuote {
  xlmNeeded: bigint;
  xlmPriceUsd7: bigint;
  xlmCostUsdc: bigint;
  serviceFeeUsdc: bigint;
  totalFeeUsdc: bigint;
  sponsored: boolean;
}

export interface ProtocolConfig {
  admin: string;
  usdcToken: string;
  eurcToken: string;
  xlmToken: string;
  oraclePrimary: string;
  oracleSecondary: string;
  secondaryIsRedstone: boolean;
  cctpForwarder: string;
  serviceFeeUsdc: bigint;
  maxServiceFeeUsdc: bigint;
  maxOracleAgeSecs: bigint;
  maxOracleSpreadBps: number;
  pqAdminPubkey: Uint8Array | null;
  governanceNonce: bigint;
  paused: boolean;
}

export interface PoolStats {
  totalPoolXlm: bigint;
  totalPoolUsdc: bigint;
  totalLpShares: bigint;
}

export interface AccountStatus {
  exists: boolean;
  httpStatus: number;
  xlmBalance: string;
  usdcBalance: string;
  eurcBalance: string;
  hasUsdcTrustline: boolean;
  hasEurcTrustline: boolean;
}

export interface LandpadNetworkConfig {
  contractId: string;
  rpcUrl: string;
  horizonUrl: string;
  networkPassphrase: string;
  usdcIssuer: string;
  eurcIssuer: string;
}

export const STELLAR_TESTNET_DEFAULTS = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
  xlmSacId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  usdcSacId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  eurcSacId: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  eurcIssuer: "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
  reflectorOracleId: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  redstoneOracleId: "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",
  mainContractId: "CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC",
  attackLabContractId: "CCZY3QCTXXXPMTWHIX52CF6ENBFQJJZ5QFN5LGWW4ZIMDC56SPVTAZX4",
} as const;
