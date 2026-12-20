# Landpad — Project Memory (`memory.md`)

> **Purpose:** Single source of truth for architectural decisions, verified on-chain addresses, known constraints, rejected ideas, and live project state. Update this file after every major milestone or discovery.

---

## 1. Project Identity & Context

- **Project:** Landpad — Zero-XLM Onboarding & Programmable Arrival Protocol for Stellar
- **Hackathon:** Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)
- **Host Platform:** DoraHacks
- **Submission Window:** December 14 – December 29, 2026
- **Prize Target:** 1st Place Overall (\$3,000, paid in XLM; \$10,000 total pool across top 10)
- **Workspace Path:** `c:\Users\USER\Downloads\Landpad`
- **Target Environment:** Stellar Protocol 30 ("Bell") **Testnet** (`Test SDF Network ; September 2015`)

---

## 2. Locked Architectural Decisions (ADRs)

| ID | Decision | Rationale | Status |
| :--- | :--- | :--- | :--- |
| **ADR-01** | **2-Phase Safe Landing → 1-Tap Atomic Claim** | In Protocol 26 (`CAP-0073`), `usdc_sac.trust(&recipient)` requires `recipient.require_auth()`. A sender/CCTP relayer cannot force a trustline unilaterally, so funds must land in a Pending Vault first and be claimed atomically by the recipient in 1 fee-sponsored tx. | Locked |
| **ADR-02** | **Split `claim_and_activate` vs `claim_direct`** | Cleaner and safer than a caller-supplied `already_active: bool` flag. SDK/UI auto-detects account existence + trustline on Horizon/RPC and routes already-active recipients to `claim_direct` (`$0.00` fee). | Locked |
| **ADR-03** | **Dual-Mode Ingestion (CCTP + Direct Stellar)** | Supports official Circle `CctpForwarder` (Domain 27) hooks **and** direct Stellar Testnet `land_usdc` deposits through the exact same Pending Vault and atomic activation path, so judges don't need Sepolia ETH/USDC faucets to verify Working Product. | Locked |
| **ADR-04** | **Live Testnet Oracles for Main Flow; `mock_oracle` Strictly for Attack Lab** | Hackathon rules penalize unverifiable/mocked core logic. Main flow reads live Stellar Testnet oracle contracts; `mock_oracle` is deployed separately on Testnet strictly for deterministic Attack Lab stale/spoof tests and explicitly labeled in UI & `README.md`. | Locked |
| **ADR-05** | **Time-Box `ML-DSA-65` (`CAP-87`) to Day 4** | Working Product (30 pts) is the tie-breaker. Keep `ML-DSA-65` governance if it compiles and signs cleanly on Day 4; otherwise fall back cleanly to standard Soroban admin auth without delaying core delivery. | Locked |
| **ADR-06** | **Next.js `/api/sponsor-tx` Testnet Relay + Hosted Live Demo** | A brand-new `0 XLM` browser keypair cannot pay its own Soroban network fee. A minimal server-side Testnet-only fee-bump relay (or OZ Relayer Channels) enables 1-click browser verification on a hosted Vercel URL with zero wallet setup. | Locked |
| **ADR-07** | **Rule 5 Neutral `AGENTS.md`** | Official Rule 5 disqualifies hidden/misleading evaluation content. `AGENTS.md` is strictly dry technical setup, env vars, commands, and contract IDs. | Locked |
| **ADR-08** | **Honest LP Economics Framing** | Reserve Pool LPs provide XLM inventory and receive proportional remaining XLM + USDC (oracle swap + flat service fee). Describe accurately as an automated XLM-to-USDC liquidity/inventory pool, not passive yield farming. | Locked |
| **ADR-09** | **100% Testnet Deployment (No Mainnet)** | Official rules state *"Testnet or mainnet, your choice."* Unaudited 11-day contracts should not risk real user funds; Testnet enables free judge verification and Attack Lab execution. | Locked |

---

## 3. Verified & Pending On-Chain Addresses (Stellar Protocol 30 Testnet)

### Official External Contracts (Pre-Verified from Circle Docs)
- **Network Passphrase:** `Test SDF Network ; September 2015`
- **Circle CCTP Domain ID (Stellar):** `27`
- **Circle `TokenMessengerMinter`:** `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP`
- **Circle `MessageTransmitter`:** `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY`
- **Circle `CctpForwarder` (Hook):** `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ`

### Verified On-Chain Addresses & Live Testnet Endpoints (Phase 1 Smoke Check — Dec 19, 2026)
- **Soroban RPC URL (Testnet):** `https://soroban-testnet.stellar.org` (Verified: `version 30.0.1`, `captiveCoreVersion: stellar-core 30.0.0`, `protocolVersion: 30`)
- **Horizon URL (Testnet):** `https://horizon-testnet.stellar.org` (Verified: `current_protocol_version: 30`, passphrase: `Test SDF Network ; September 2015`)
- **Native XLM SAC (Testnet):** `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- **Circle Testnet USDC:**
  - Issuer: `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
  - SAC ID: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
  - Flags: `auth_required: false`, `auth_revocable: true`, `auth_immutable: false`, `auth_clawback_enabled: false` (permissionless `CAP-0073` trustlines confirmed!)
- **Circle Testnet EURC:**
  - Issuer: `GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO`
  - SAC ID: `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ`
  - Flags: `auth_required: false`, `auth_revocable: false`, `auth_immutable: false`, `auth_clawback_enabled: false` (permissionless `CAP-0073` trustlines confirmed!)
- **Primary Live Oracle — Reflector External CEX/DEX (SEP-40 Testnet):**
  - Contract ID: `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`
  - Interface: `decimals() -> u32` (`14`), `lastprice(Asset::Other(Symbol::new(&env, "XLM"))) -> Option<PriceData { price: i128, timestamp: u64 }>`
  - Live Sample: `price = 12076577303266` (`$0.12076577` at 14 decimals), `timestamp = 1797657600` (Unix **seconds** — normalize `* 1000` to ms)
- **Secondary Live Oracle — RedStone Multi-Feed Adapter (Testnet):**
  - Contract ID: `CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`
  - Interface: `read_price_data_for_feed(feed_id: String) -> Result<PriceData { package_timestamp: u64, price: U256, write_timestamp: u64 }, Error>` (pass `feed_id = "XLM"`)
  - Live Sample: `price = 12052918` (`$0.12052918` at 8 decimals), `package_timestamp = 1797656230000`, `write_timestamp = 1797656240000` (Unix **milliseconds**)
  - Verified Spread vs. Reflector: `~20 bps` (`0.20%`) — well within `200 bps` guard!
  - **Testnet Heartbeat Note:** RedStone Testnet pushes on ~15–30 min intervals; configure live Testnet `max_oracle_age_ms` to `3_600_000` ms (60 min) for Main demo, while Attack Lab uses tight freshness bounds (`60_000` ms) to demonstrate `OracleStale` deterministically.
- **Installed Local Toolchain (Verified Dec 19, 2026):**
  - `node`: `v24.21.0` (`npm 12.2.2`, `corepack 0.36.0`)
  - `pnpm`: `12.30.1`
  - `stellar`: `30.0.1` (`stellar-xdr 30.0.0`, installed at `C:\Users\USER\.cargo\bin\stellar.exe`)
  - `git`: `2.52.0.windows.1`
  - `rustc` / `cargo` / `rustup`: `rustc 1.100.1 (20ddd0171 2026-11-25)` (`stable-x86_64-pc-windows-gnu`, `rustup 1.29.4`, installed target: `wasm32v1-none`)

### Landpad Deployed Contracts (LIVE on Stellar Protocol 30 Testnet — User-Owned Wallets, CAP-0073 Verified)
- **`landpad` Main Contract ID (LIVE Reflector + RedStone Oracles):** `CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC`
  - Explorer: `https://lab.stellar.org/r/testnet/contract/CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC`
- **`landpad` Attack Lab Contract ID (Isolated `mock_oracle` Instance):** `CCZY3QCTXXXPMTWHIX52CF6ENBFQJJZ5QFN5LGWW4ZIMDC56SPVTAZX4`
- **`mock_oracle` Primary (Attack Lab ONLY):** `CAF5HMZD6YRYQ6TV5ZBIB4E7EXSPASEKJQ5ALIKFQ4AQDGDKMPRHCTG6`
- **`mock_oracle` Secondary (Attack Lab ONLY):** `CD4G2E2W2WNNTEZIGOCY4T6NX6D5JAHPV6PS736K5XLG4ZEIWYNEQ5PW`
- **User-Owned Testnet Operational Wallets (Public Keys Only — User Secrets in Gitignored `.env`):**
  - Admin: `GBOKAFTPG3PPJ77FFATHVJZPYQFTCQYWOKKMZBNJYYE5QJCYZAY2FS5B`
  - Sponsor: `GC44AVITRZGDIRF6DX3TAXC7V7NM6XTCR3BWAIEUIWCFOTUIU3IK5K25`
  - Demo Sender: `GASGGOXOPVWXM57UUA5BW5FWTDSCTH3NTZVTNEWGIE4IHEC5FYRLQDUE`
- **Live Hosted Control Room URL (Vercel):** `https://uselandpad.vercel.app` (Verified live on Protocol 30 Testnet: live Reflector + RedStone quote `$0.1172`, Reserve Pool `45.5 XLM`, Tank `#1` `18.0 XLM`, ephemeral `HTTP 404` wallet generation working!)
- **Sample `W...` Sponsor Tank Muxed Address (Sponsor ID `1`, `CAP-84`):** `WDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL24AAAAAAAAAAAAHL4G`
- **Verified Live Tx Hashes (Phase 9 & Phase 10 — Stellar Protocol 30 Testnet):**
  - Main `landpad` deploy tx: `0db8bb0535b4959a997fefe112cd4e5de485e962b6f216eb9cca682d7b3f0a9e`
  - Main `landpad` initialize tx: `c29cfafe549bd0901d9a8379468e849f96ff7803b33fca963691d144f24ce1b1`
  - Main Reserve Pool seed (50 XLM) tx: `48de5f177f870e551a2bbfe24302e3a21f38289365e30b339cd6f3244566c33b`
  - Main Sponsor Tank #1 seed (20 XLM) tx: `5a71c3be47b71aa878e3d93d35ea44201307cebcd206d5b1e471a7cbbd511031`
  - **Standard (`404` 0-XLM `GDNSE3...` → Active + `2.0 XLM` + `4.6586600 USDC` in 1 atomic tx):**
    - `land_usdc`: `ba85b981aaa96a3c16bff609d22ecd3430f0653e9b150f37ca070dfae9d740bd`
    - `claim_and_activate`: `e968286a52252b391565a06dafc90eadfe61f05acd4b83ea83426e8a6a749903`
  - **MultiAsset (`404` 0-XLM `GBICAB...` → Active + `2.5 XLM` + `USDC` + `EURC` trustlines + `4.5983250 USDC` in 1 atomic tx):**
    - `land_usdc`: `318393386a10a49a528509f7b08571e7afeeccbabfcce2f676586e6dcaa17ab3`
    - `claim_and_activate`: `27831c6781f4cfbe9f812c6482e4415a4d231607f131e3cedfc8746f7f92ab36`
  - **SponsorTank `#1` (`$0.00` fee — `404` 0-XLM `GA7YWR...` → Active + `2.0 XLM` + `3.0000000 USDC` in 1 atomic tx):**
    - `land_usdc`: `d8b809949ce94bd39f218dd3c8953ccad29ad36ae516a270911bf45f25f8e0c4`
    - `claim_and_activate`: `e3f398855816f49b5276fc862e079b3390e1f66b9b174a0ccad8a5068ccca543`
  - **Already-Active `claim_direct` (`$0.00` fee — `GA7YWR...` → `+2.0000000 USDC` = `5.0000000 USDC`):**
    - `land_usdc`: `3a89ec4c424fbabb6a4a45c8dcb999d8b6ceb47f7c02432d3a45da6b9df1de76`
    - `claim_direct`: `23f0cb652e58a3705c1c43ceb6f0f0bab03f9ab6bd1dd0c1428a910a0a87cf64`

---

## 4. Known Technical Traps & Exact Mitigations

1. **6-Decimal vs. 7-Decimal USDC Mismatch:** EVM/CCTP uses `10^6`; Stellar uses `10^7`. Always multiply CCTP amounts by `10` with overflow checking (`checked_mul(10)`).
2. **Windows Sandbox & PowerShell 5.1:** On Windows, do not use `&&` in PowerShell 5.1; use `;` and check `$LASTEXITCODE`. Keep deployment scripts in clean `.ps1` + cross-platform TypeScript (`tsx`).
3. **Verified `soroban-sdk v30.1.0` APIs (Phase 2 Smoke Compile — Dec 19, 2026):**
   - **Build Command:** `soroban-sdk v30.1.0` requires building WASM via `stellar contract build` (which sets `STELLAR_CLI_VERSION=30.0.1` automatically); raw `cargo check --target wasm32v1-none` without `STELLAR_CLI_VERSION` fails the build script. Host `cargo test` runs normally.
   - **`CAP-0073` Trustline:** `token::StellarAssetClient::new(&env, &sac).trust(&addr)` — verified compiling cleanly!
   - **`CAP-84` Muxed Contract Address (`W...`):** `MuxedAddress` parameter with `recipient.address() -> Address` and `recipient.id() -> Option<u64>` — verified compiling cleanly!
   - **`CAP-87` Post-Quantum `ML-DSA-65`:** `env.crypto().ml_dsa_65_verify(&pubkey: &BytesN<1952>, &msg: &Bytes, &sig: &BytesN<3309>, &ctx: &Bytes)` (4 args including FIPS 204 domain-separation `ctx`, traps on invalid sig) — verified compiling cleanly!
   - **Ledger Timestamp (`env.ledger().timestamp()`):** `soroban-sdk 30.1.0` exposes `env.ledger().timestamp() -> u64` in **Unix seconds** (there is no `timestamp_ms()` method on `Ledger`; CAP-88 millisecond close time is in ledger header/RPC metadata). Therefore, inside the contract, normalize oracle timestamps to **Unix seconds** (`ts / 1000` if `>= 10^12`, e.g., RedStone ms → sec; Reflector is already Unix seconds) and enforce `now_sec - feed_ts_sec <= max_oracle_age_secs`!
4. **Oracle Staleness Units:** Some SEP-40 feeds return seconds while `CAP-88` uses milliseconds. Normalize timestamps explicitly to milliseconds (`ts_sec * 1000` if `< 10^12`) before computing `now_ms - feed_ts_ms`.
6. **CRITICAL Protocol 26 `CAP-0073` Ordering Discovery (Verified Live on Testnet — Phase 10):** Inside `claim_and_activate`, `xlm_client.transfer(&contract, &recipient, &required_xlm)` MUST execute **before** `recipient.require_auth()` and `usdc_sac.trust(&recipient)`. A `404` `0 XLM` `G...` account has no `AccountEntry` in ledger storage until the `>= 1.0 XLM` transfer creates it in the same atomic tx; if `require_auth()` fails afterward, the entire Soroban transaction atomically reverts and rolls back the XLM transfer.

---

## 5. Explicitly Rejected Scope (Do Not Build)

- Custom cross-chain bridge (use Circle CCTP `CctpForwarder` only).
- Bloated DeFi DEX / swap router / yield aggregator inside Arrival Recipes.
- Saturated hackathon clichés (x402 paywalls, shielded pools, ZK KYC gates, agent marketplaces).
- Mainnet real-money deployment.

---

## 6. Current State Snapshot

- **Date:** December 19, 2026
- **Current Phase:** **Phase 16 Complete** (Live hosted Control Room deployed and verified at `https://uselandpad.vercel.app` with real Protocol 30 Testnet Reflector + RedStone quotes, Reserve Pool stats, and 0-XLM wallet generator!). Ready for **Phase 17 (Reproducible Benchmark & Verification CLI in `bench/run-bench.ts`)**.
- **Next Immediate Action:** Execute **Phase 17** — implement `bench/run-bench.ts` (`pnpm bench`) capturing real Testnet Soroban CPU instructions, memory, tx sizes, fees, and all 6 live adversarial checks.
