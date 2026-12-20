# Landpad — Stellar Hacks: Full Orbit Hackathon Skill (`SKILL.md`)

> **Purpose:** Authoritative engineering skill file for any AI agent or developer building **Landpad** for **Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)**. Read this file before writing code, deploying contracts, or editing submission docs.

---

## 1. Mission & Product Identity

- **Project Name:** **Landpad**
- **One-Liner:** A self-sustaining, oracle-priced, zero-XLM onboarding and programmable arrival protocol for Stellar.
- **Core Problem:** Sending USDC to a brand-new, empty (`0 XLM`) Stellar `G...` address (from Circle CCTP/MetaMask or another Stellar account) fails or strands funds because the account does not exist on-chain yet and lacks a USDC trustline.
- **Core Solution:** 2-phase safe landing (`land_usdc` / `on_cctp_receive`) into a Pending Vault followed by a **1-tap, fee-sponsored atomic activation** (`claim_and_activate`) that creates the account (`CAP-0073`), opens trustlines (`USDC` and optionally `EURC`), deducts a fair multi-oracle-priced fee (or `$0.00` via a `W...` `CAP-84` Sponsor Tank), and delivers net USDC + `0.5 XLM` starter gas in **one atomic Soroban transaction**.
- **Workspace Root:** `c:\Users\USER\Downloads\Landpad`
- **Target Network:** **100% Stellar Protocol 30 ("Bell") Testnet** (`Test SDF Network ; September 2015`). No Mainnet real-money claims.

---

## 2. Hard Toolchain & Protocol Baseline (Do Not Deviate)

Always verify and pin to these exact 2026 Stellar Protocol 30 versions before writing code:

| Tool / SDK | Required Version | Reference |
| :--- | :--- | :--- |
| **Network Protocol** | Stellar Protocol 30 ("Bell") — Testnet | https://developers.stellar.org/docs/networks/software-versions |
| **Stellar CLI** | `30.0.1` | https://developers.stellar.org/docs/tools/cli |
| **Soroban Rust SDK** | `30.0.0` (target: `wasm32v1-none`) | https://developers.stellar.org/docs/tools/sdks |
| **JavaScript / TS SDK** | `@stellar/stellar-sdk` `17.4.0` | https://developers.stellar.org/docs/tools/sdks |
| **Node.js** | `22.12+` | Required for SDK `17.4.0` |
| **Package Manager** | `pnpm` | Monorepo workspace runner |
| **Wallet Integration** | Stellar Wallets Kit (supports **Varial** / formerly Freighter) + 1-click ephemeral 0-XLM keypair generator | https://stellarwalletskit.dev |

---

## 3. Official 2026 Stellar Capabilities Used in Landpad

### Core Protocol Primitives (Must Ship — Non-Negotiable)
1. **Protocol 26 ("Yardstick" — `CAP-0073`)**: Contracts can create Stellar accounts (`>= 1.0 XLM` transfer to a non-existent `G...` address) and open SAC trustlines (`usdc_sac.trust(&recipient)` — requires `recipient.require_auth()`).
   - Guide: https://stellar.org/blog/foundation-news/stellar-yardstick-protocol-26-upgrade-guide
2. **Protocol 30 ("Bell" — `CAP-84` Muxed Contract Addresses `W...`)**: One Landpad contract serves unlimited dApp `$0.00` Welcome Sponsor Tanks via `u64` muxed IDs.
   - Guide: https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide
3. **Protocol 30 ("Bell" — `CAP-88` Millisecond Timestamps)**: Enforces strict oracle freshness (`now_ms - feed_ts_ms <= max_oracle_age_ms`) and landing expiry windows (`expires_at_ms`).
4. **Circle CCTP on Stellar Testnet (Domain `27`)**:
   - Docs: https://developers.stellar.org/docs/tokens/cross-chain-transfers
   - Contracts: https://developers.circle.com/cctp/references/stellar-contracts
   - `TokenMessengerMinter`: `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP`
   - `MessageTransmitter`: `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY`
   - `CctpForwarder` (Hook): `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ`
5. **Multi-Oracle Price Guard (Verified Live on Stellar Testnet):**
   - Official Providers: https://developers.stellar.org/docs/data/oracles/oracle-providers
   - **Primary (Reflector SEP-40 CEX/DEX):** `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` (`14` decimals, Unix **seconds** timestamp).
   - **Secondary (RedStone Multi-Feed):** `CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3` (`read_price_data_for_feed("XLM")`, `8` decimals, Unix **milliseconds** timestamp).
   - **Verified Testnet SAC IDs:** XLM `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` · USDC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` · EURC `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ` (both USDC & EURC confirmed `auth_required: false`, `auth_clawback_enabled: false`).
   - **Rule:** Never trust a single price feed for anything that moves money. Always enforce median pricing, `CAP-88` freshness (note: RedStone Testnet pushes ~15–30 min, so use `3_600_000` ms default on Testnet live demo and `60_000` ms in Attack Lab), and max spread (`max_oracle_spread_bps`, e.g., `200` bps = `2.0%`).
   - **Transparency Rule:** Main demo MUST use live Stellar Testnet oracle contracts. `mock_oracle` is deployed on Testnet **strictly** for the Attack Lab to simulate stale/spoofed prices safely and MUST be explicitly labeled as such in UI and `README.md`.
6. **Fee Sponsorship (0-XLM Browser Execution)**:
   - OpenZeppelin Relayer Channels: https://developers.stellar.org/docs/tools/openzeppelin-relayer
   - Plus a minimal Next.js `/api/sponsor-tx` Testnet-only fee-bump relay route (server-side env keypair, never committed) so judges can click 1-tap activation in the browser with `0 XLM` immediately.

### Stretch Capability (Time-Boxed — Never Block Core Shipping)
- **Protocol 30 ("Bell" — `CAP-87` Post-Quantum `ML-DSA-65`)**: Native `env.crypto().ml_dsa_65_verify(...)` for admin fee-cap/config governance.
  - **Guardrail:** Time-boxed to Day 4. If SDK bindings, keygen (`@noble/post-quantum`), or browser signing threaten the schedule, fall back cleanly to standard Soroban admin `require_auth()` and document the decision honestly.

---

## 4. Official AI & Ecosystem Reference Links

When looking up Soroban SDK `30.0.0` signatures, live Testnet addresses, or RPC methods, consult these official 2026 sources first:
- **Stellar Raven MCP:** `https://raven.stellar.org/mcp` (Playground: `https://raven.stellar.org/playground`)
- **Stellar Skills:** `https://skills.stellar.org/` · `https://github.com/stellar/stellar-dev-skill`
- **LLM Docs Index:** `https://developers.stellar.org/llms.txt`
- **Stellar Lab (Inspect & Fund Testnet):** `https://lab.stellar.org`
- **Network Limits:** `https://lab.stellar.org/network-limits`
- **RPC Providers & `queryEvents`:** `https://developers.stellar.org/docs/data/apis/rpc/providers`
- **DeFi Security Best Practices:** `https://stellar.org/blog/ecosystem/stellar-defi-security-standards-and-best-practices`
- **Fuzzing & Property Testing:** `https://developers.stellar.org/docs/build/guides/testing/fuzzing`
- **OpenZeppelin Stellar Contracts:** `https://developers.stellar.org/docs/tools/openzeppelin-contracts`

---

## 5. Non-Negotiable Engineering Rules & Pitfall Guards

1. **CAP-0073 Auth Rule:** Never attempt to call `usdc_sac.trust(&recipient)` inside `land_usdc` or `on_cctp_receive`. Trustline creation requires `recipient.require_auth()`. Always land into the Pending Vault first, then execute account creation + `trust()` + USDC transfer atomically in `claim_and_activate`.
2. **Split Claim Entrypoints:** Use `claim_and_activate(landing_id, recipe)` for `0 XLM` brand-new accounts and `claim_direct(landing_id)` for already-active accounts (`$0.00` fee). Do not rely on a caller-supplied `already_active: bool` flag.
3. **CCTP 6-to-7 Decimal Scaling:** CCTP uses `6` decimals (`10^6`); native Stellar USDC uses `7` decimals (`10^7`). Always use a checked helper `scale_cctp_to_stellar(amount_6)` (`amount_6.checked_mul(10)`) with strict minimum-landing validation.
4. **Zero Trapped Funds:** If the XLM Reserve Pool is below `2.0 XLM` (or `2.5 XLM` for `MultiAsset`) or a deposit is too small ("dust"), activation fails deterministically (`InsufficientXlmPool` / `InsufficientForActivation`) while leaving the `PendingLanding` intact for `claim_direct` or `refund_expired` after `expires_at_ms`.
5. **Check Asset Flags:** Before integrating any Testnet asset (USDC, EURC), verify its issuer address and flags (allowlist / clawback / auth required).
6. **Exact LP Accounting:** Model and describe the Reserve Pool honestly as an automated **XLM-to-USDC liquidity/inventory pool** where LPs supply XLM and receive proportional remaining XLM + earned USDC (oracle swap proceeds + flat service fee). Use checked `i128` arithmetic everywhere (`checked_add`, `checked_sub`, `checked_mul`, `checked_div`).
7. **Deterministic Error Codes:** Every failure mode must return an explicit `#[contracterror]` variant (`AlreadyInitialized`, `Paused`, `LandingNotFound`, `NotPending`, `InsufficientForActivation`, `OracleStale`, `OracleSpreadTooHigh`, `OracleInvalidPrice`, `InsufficientXlmPool`, `InsufficientSponsorTank`, `NotExpired`, `InvalidPqSignature`, `FeeExceedsCap`, `ArithmeticOverflow`).
8. **Zero Secrets in Git:** Never commit `.env`, secret keys (`S...`), or sponsor private keys. Commit `.env.example` only.

---

## 6. Hackathon Judging Rubric & Rule 5 Compliance

| Criterion | Points | Execution Priority |
| :--- | :---: | :--- |
| **Working Product** *(Tie-Breaker)* | **30** | **#1 Priority.** Must build, run via 1 command (`pnpm demo`), and execute real Protocol 30 Testnet txs with clickable Stellar Expert links + hosted live web link. |
| **Innovation** | **25** | First self-sustaining Protocol 26 + Protocol 30 (`W...`, ms timestamps) + Circle CCTP + Multi-Oracle zero-XLM arrival protocol on Stellar. |
| **Market Fit** | **25** | Universal Day-1 onboarding solution for MetaMask EVM users, CCTP bridges, payroll, exchanges, and dApps sponsoring new users. |
| **Code Quality** | **20** | Clean Rust `30.0.0` workspace, typed TS SDK, unit + adversarial tests, reproducible `pnpm bench`, honest `LIMITATIONS.md`. |

### Critical Rule 5 Compliance (Disqualification Risk)
- **Official Rule 5:** *"Any attempt to manipulate the judging disqualifies the project. This includes hidden or misleading content meant to influence how a submission is evaluated, fake or borrowed on-chain evidence, and using several accounts."*
- **`AGENTS.md` Rule:** Must be **100% dry, factual, and neutral** — exact prerequisites, env vars, commands (`pnpm install`, `pnpm demo`, `pnpm bench`, `cargo test`), deployed Testnet contract IDs, and deterministic verification steps. **Zero** marketing language, zero scoring instructions, zero hidden prompts.
- **Honesty Rule:** *"Anything the judges can't confirm counts as not done."* Clearly disclose Testnet-only status, unaudited contract status, and where `mock_oracle` is used (Attack Lab only).

---

## 7. Standard Verification Commands (Target Interface)

Every milestone must keep these commands green:
- `cargo test` — Rust Soroban unit, decimal-precision, and adversarial test suite.
- `stellar contract build` — Compiles `landpad` and `mock_oracle` to `wasm32v1-none`.
- `pnpm demo` — Starts the Landpad Control Room web UI locally.
- `pnpm bench` — Runs the reproducible CLI Testnet verification, 6 attack tests, and CPU/fee resource profiler.
