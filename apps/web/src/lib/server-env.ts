import fs from "node:fs";
import path from "node:path";

let cachedRootEnv: Record<string, string> | null = null;

function readRootEnv(): Record<string, string> {
  if (cachedRootEnv) return cachedRootEnv;
  const out: Record<string, string> = {};
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq > 0) {
          const k = trimmed.slice(0, eq).trim();
          const v = trimmed.slice(eq + 1).trim();
          if (!(k in out)) out[k] = v;
        }
      }
    }
  }
  cachedRootEnv = out;
  return out;
}

export function getServerEnv(key: string, fallback = ""): string {
  const fromProc = process.env[key];
  if (fromProc && fromProc.trim().length > 0) return fromProc.trim();
  const fromFile = readRootEnv()[key];
  if (fromFile && fromFile.trim().length > 0) return fromFile.trim();
  return fallback;
}

export function getLandpadServerConfig() {
  return {
    rpcUrl: getServerEnv("NEXT_PUBLIC_STELLAR_RPC_URL", "https://soroban-testnet.stellar.org"),
    horizonUrl: getServerEnv("NEXT_PUBLIC_STELLAR_HORIZON_URL", "https://horizon-testnet.stellar.org"),
    mainContractId: getServerEnv(
      "NEXT_PUBLIC_LANDPAD_CONTRACT_ID",
      "CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC"
    ),
    attackLabContractId: getServerEnv(
      "NEXT_PUBLIC_LANDPAD_ATTACK_LAB_CONTRACT_ID",
      "CCZY3QCTXXXPMTWHIX52CF6ENBFQJJZ5QFN5LGWW4ZIMDC56SPVTAZX4"
    ),
    mockOraclePrimaryId: getServerEnv(
      "NEXT_PUBLIC_MOCK_ORACLE_PRIMARY_ID",
      "CAF5HMZD6YRYQ6TV5ZBIB4E7EXSPASEKJQ5ALIKFQ4AQDGDKMPRHCTG6"
    ),
    mockOracleSecondaryId: getServerEnv(
      "NEXT_PUBLIC_MOCK_ORACLE_SECONDARY_ID",
      "CD4G2E2W2WNNTEZIGOCY4T6NX6D5JAHPV6PS736K5XLG4ZEIWYNEQ5PW"
    ),
    usdcSacId: getServerEnv(
      "NEXT_PUBLIC_USDC_SAC_ID",
      "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
    ),
    eurcSacId: getServerEnv(
      "NEXT_PUBLIC_EURC_SAC_ID",
      "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ"
    ),
    xlmSacId: getServerEnv(
      "NEXT_PUBLIC_XLM_SAC_ID",
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
    ),
    sponsorSecret: getServerEnv("SPONSOR_SECRET_KEY"),
    demoSenderSecret: getServerEnv("DEMO_SENDER_SECRET_KEY"),
    adminSecret: getServerEnv("ADMIN_SECRET_KEY"),
  };
}
