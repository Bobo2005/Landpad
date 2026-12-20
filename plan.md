# Landpad — Master Build Plan
**Hackathon:** Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)  
**Target:** 1st Place Overall ($3,000)  
**Timeline:** December 18 – December 29, 2026 (11 Days)  
**Network & Protocol Baseline:** Stellar Protocol 30 ("Bell") — Testnet Live  
**Toolchain Baseline:** Stellar CLI `30.0.1` · Soroban Rust SDK `30.0.0` · `@stellar/stellar-sdk` `17.4.0` · Node `22.12+`

---

## 1. Executive Summary

**Landpad** is a **self-sustaining, oracle-priced, zero-XLM onboarding and programmable arrival protocol** for Stellar.

In plain English: when someone sends USDC to a brand-new, empty Stellar wallet—whether from **Ethereum/Base via Circle CCTP** (e.g., MetaMask, which made Stellar a default network in 2026) or from a friend/exchange on Stellar—the transaction normally **fails or gets stranded** because the destination wallet does not exist on-chain yet, has `0 XLM`, and has no USDC trustline.

**Landpad** turns that 6-step, 15-minute failure wall into a **1-click, 5-second atomic landing**:
1. **Safe Touchdown:** Incoming USDC lands safely in Landpad's Pending Vault (via Circle's official `CctpForwarder` or direct Stellar deposit) — never reverting or stranding funds even if the recipient account does not exist yet.
2. **1-Tap Atomic Activation (0 XLM Required):** With one fee-sponsored signature from the recipient, Landpad atomically:
   - Fetches a **multi-oracle XLM/USD price** (verified fresh to the millisecond via **Protocol 30 CAP-88**),
   - Transfers `2.0 XLM` from its **Self-Sustaining XLM Reserve Pool** to the brand-new `G...` address (automatically creating the on-chain account via **Protocol 26 CAP-0073**),
   - Opens the recipient's **USDC trustline** (and optional **EURC** trustline) inside the **same** transaction via **Protocol 26 CAP-0073**,
   - Deducts the fair oracle-priced USDC activation cost (or `$0.00` if funded by a dApp's **`W...` CAP-84 Sponsor Tank**), and
   - Delivers the net USDC + `0.5 XLM` starter gas directly into the newly activated wallet.

---

## 2. Alignment with the 7-Stage Winning Methodology & Judging Rubric

### Hackathon Judging Rubric (100 Points)
| Criterion | Weight | How Landpad Scores Maximum Points |
| :--- | :---: | :--- |
| **Working Product** *(Tie-breaker)* | **30 pts** | 100% live on Protocol 30 Testnet with verifiable Contract IDs, live tx hashes proving a `404 Not Found` (0 XLM) account becomes active + USDC-funded in 1 atomic tx, one-command run (`pnpm demo`), and zero broken external dependencies. |
| **Innovation** | **25 pts** | First self-sustaining Protocol 26 (`CAP-0073`) + Protocol 30 (`CAP-84 W...`, `CAP-87 ML-DSA-65`, `CAP-88 ms`) + Circle CCTP + Multi-Oracle zero-XLM onboarding & arrival-recipe protocol on Stellar. |
| **Market Fit** | **25 pts** | Solves Stellar's #1 universal Day-1 onboarding bottleneck for MetaMask EVM users, CCTP bridges, exchanges, payroll payouts, and Stellar dApps sponsoring new users. |
| **Code Quality** | **20 pts** | Clean Rust Soroban `30.0.0` workspace + TypeScript SDK + unit/integration/adversarial test suite + reproducible benchmarks + honest `LIMITATIONS.md` + `AGENTS.md`. |

### 7-Stage Research & Execution Methodology
1. **Problem Discovery (`@encrypt_wizard`):** Solves a Day-1 structural wall hit by *every* new Stellar user—explicitly documented in Circle's own Stellar CCTP docs (*"destination user must have an active trustline for native USDC before funds can be forwarded"*).
2. **Creative Product Concept (`@neromtoobad`):** Instantly clear mental model — **"The Welcome Mat / Landing Pad for Stellar"** (land with `$100 USDC` and `0 XLM`, step off with an active wallet, trustlines, starter gas, and `$99.50 USDC`).
3. **Experimental Originality (`@Dollar782`):** Flips the assumption that gasless onboarding requires a centralized relayer bleeding money by introducing a **Self-Sustaining XLM Reserve Pool** (LPs supply XLM and earn small USDC activation fees) + **dApp-Sponsored `W...` Welcome Tanks**.
4. **Technical Research (`@winsznx`):** Verified exact CAP-0073 semantics (trustline creation requires recipient auth), CCTP 6-vs-7 decimal precision rules, official Stellar Testnet CCTP contract addresses, and multi-oracle staleness/spread defense before writing a single line of code.
5. **Engineering Completeness (`@dreyethh`):** Tight, ruthless scope—no fake bridges, no bloated multi-chain frontends, full error handling, graceful empty-pool fallback, recovery paths, and clear docs.
6. **Evidence & Benchmarking (`@jennyoliver57`):** Reproducible CLI benchmark (`pnpm bench`) + 6 live on-chain failure/attack tests + measured Traditional 6-Step vs. Landpad 1-Click comparison + real Soroban CPU/fee profiling (`Ed25519` vs. `ML-DSA-65`) + explicit `LIMITATIONS.md`.
7. **Onboarding & Accessibility (`@MystiqueMide`):** 60-second Judge Control Room UI with a 1-click **"Generate Brand-New 0-XLM Wallet → Land USDC → Activate Atomically"** flow and clickable Stellar Expert tx links—no EVM Sepolia faucets required to verify!

---

## 3. Competitive Landscape & Technical Gap Analysis

### Web-Verified Uniqueness
- **Name `Landpad`:** Clean — zero competing Stellar/Soroban or bridge protocols.
- **Existing Partial Primitives (Not Complete Solutions):**
  - `circlefin/stellar-cctp`: Official Circle CCTP contracts on Stellar Testnet, but explicitly fails/strands transfers if the destination `G...` account lacks a USDC trustline or doesn't exist.
  - `theahaco/authline`: Explored CAP-33 sponsored trustlines, not an oracle-priced, self-sustaining Protocol 26 + CCTP + Arrival Recipe landing protocol.
  - `oceans404/stellar-sponsored-agent-account`: Focused on sponsored agent provisioning, not universal consumer/cross-chain USDC landing with LP reserve economics and `W...` dApp sponsor tanks.

### Critical Technical Gaps Identified Early (and Our Exact Fixes)

| # | Technical Gap / Trap | Why It Breaks Naive Designs | Landpad's Clean Solution |
| :---: | :--- | :--- | :--- |
| **1** | **CAP-0073 `trust()` Requires Recipient Auth** | In Protocol 26, transferring `>= 1 XLM` creates a `G...` account without recipient auth, **but** calling `usdc_sac.trust(&recipient)` requires `recipient.require_auth()` (anti-spam protection). A CCTP relayer cannot force a trustline unilaterally. | **2-Phase Safe Landing → 1-Tap Atomic Claim:** Funds land safely in Landpad's Pending Vault (zero recipient sig needed, never fails). Recipient then signs **1** fee-sponsored auth entry to execute account creation + `trust()` + USDC delivery atomically in a single Soroban tx. |
| **2** | **CCTP 6-Decimal vs. Stellar 7-Decimal Mapping** | EVM USDC / CCTP messages use `6` decimals (`10^6`); native Stellar USDC uses `7` decimals (`10^7`). Naive math causes 10x errors or stuck dust. | Explicit, unit-tested `scale_cctp_to_stellar()` helper (`amount_6 * 10`) with overflow checks and strict minimum-landing validation. |
| **3** | **Single-Oracle Manipulation & Staleness** | Relying on 1 XLM/USD feed allows a stale or spoofed oracle to overcharge new users or drain the XLM Reserve Pool cheaply. | **Multi-Oracle Median & Spread Guard:** Reads >= 2 independent feeds (Reflector + Pyth/RedStone adapter), checks **CAP-88 millisecond freshness** (`now_ms - feed_ts_ms <= max_age_ms`), and rejects if oracle spread exceeds `max_spread_bps` (e.g., 200 bps / 2%). |
| **4** | **Judge Blocked by External EVM Testnet Faucets** | If judges must acquire Sepolia ETH + Sepolia USDC + wait for Circle attestation just to test, Working Product testing suffers. | **Dual-Mode Architecture:** Supports **both** real Circle CCTP Testnet hooks (`CctpForwarder`) **and** a 5-second **Direct Stellar Testnet Mode** using the exact same Soroban landing & atomic activation path. |
| **5** | **Empty XLM Reserve Pool Lockout** | If LPs withdraw XLM and the pool is temporarily empty, naive contracts trap pending user USDC. | **Graceful Fallback:** Pending USDC is *never* locked. If the XLM pool is below `2.0 XLM`, the recipient can still claim 100% of their USDC directly once they activate their wallet normally (or once LPs refill), OR the original depositor can reclaim after an expiry window. |

---

## 4. Special Winning Features

### Feature A: First-Flight Arrival Recipes (Land Ready-to-Use, Not Idle)
When a user claims their landed USDC on a brand-new `0 XLM` wallet, they select an **Arrival Recipe** executed atomically in the same landing transaction:
1. **`Standard` Recipe:** Create account (`1.0 XLM` base) + open USDC trustline (`0.5 XLM`) + `0.5 XLM` starter gas (`2.0 XLM` total) + deliver net USDC.
2. **`MultiAsset` Recipe:** Create account + open **both USDC and EURC** trustlines (`2.5 XLM` total including `0.5 XLM` starter gas) + deliver net USDC — ideal for global/FX users.
3. **`AlreadyActive` Fast-Path:** Automatically detects if the recipient already exists and holds a USDC trustline → skips activation and delivers **100% of USDC with `$0.00` activation fee** (zero double-charging!).

### Feature B: App-Sponsored `$0.00` Welcome Tanks (`W...` CAP-84 Muxed Addresses)
- Any Stellar dApp, DAO, or hackathon team registers a **Sponsor Tank** inside Landpad and receives a dedicated **Protocol 30 `W...` muxed address (CAP-84)** (derived from the single Landpad contract + a `u64` sponsor ID).
- The dApp tops up its `W...` tank with XLM (or USDC).
- Incoming users arriving via that dApp's link/hook pay **`$0.00` onboarding fee** — Landpad automatically draws the `2.0 XLM` activation reserve from the dApp's Sponsor Tank!

### Feature C: Self-Sustaining XLM Reserve Pool + Optional Post-Quantum `ML-DSA-65` Governance (`CAP-87`)
- **Permissionless LP Pool:** Anyone can deposit XLM into Landpad's Reserve Pool (`deposit_xlm`) and withdraw earned USDC fees + unused XLM (`withdraw_lp`). Each non-sponsored activation swaps `activation_xlm` from the pool for `oracle_cost_usdc + flat_service_fee_usdc` (e.g., `$0.10`), making zero-XLM onboarding economically self-sustaining (an automated XLM-to-USDC liquidity/inventory pool rather than speculative yield).
- **Post-Quantum Fee-Cap Governance (`CAP-87` — Stretch / Nice-to-Have):** Updating `max_service_fee_usdc`, `max_oracle_age_ms`, `max_oracle_spread_bps`, or pausing the pool can verify a native **NIST FIPS 204 `ML-DSA-65`** signature via Soroban's `env.crypto().ml_dsa_65_verify(...)` — guaranteeing no classical key compromise can silently jack up onboarding fees. **Scope Guardrail:** Treated as a Day-4 stretch enhancement; if `ML-DSA-65` tooling or UI signing threatens the 11-day schedule, fall back cleanly to standard Soroban admin auth so the 30-point Working Product core is never delayed.

---

## 5. Official Stellar Testnet Integration References

| Component | Stellar Testnet Address / Reference |
| :--- | :--- |
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`, Protocol 30 "Bell") |
| **Circle CCTP Domain ID (Stellar)** | `27` |
| **Circle `TokenMessengerMinter`** | `CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP` |
| **Circle `MessageTransmitter`** | `CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY` |
| **Circle `CctpForwarder` (Hook)** | `CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ` |
| **Oracles** | Live Stellar Testnet oracle contracts (Reflector SEP-40 + Pyth/RedStone/Chainlink Testnet adapter from `developers.stellar.org/docs/data/oracles/oracle-providers`) for the main flow; separate `mock_oracle` contract used **strictly** in the Attack Lab for safe stale/spoof fault injection (explicitly documented in `README.md`) |
| **Fee Sponsorship** | OpenZeppelin Relayer Channels service and/or a minimal Next.js `/api/sponsor-tx` Testnet relay route (using a server-side Testnet-only sponsor keypair via env vars, never committed) so judges can click 1-tap activation in the browser with `0 XLM` |

---

## 6. Smart Contract Specification (`landpad-contract`)

Built with **Soroban Rust SDK `30.0.0`** targeting `wasm32v1-none`.

### Core Data Types
```rust
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum ArrivalRecipe {
    Standard,     // 1.0 XLM base + 0.5 XLM USDC trustline + 0.5 XLM gas = 2.0 XLM
    MultiAsset,   // 1.0 XLM base + 0.5 XLM USDC + 0.5 XLM EURC + 0.5 XLM gas = 2.5 XLM
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum LandingStatus {
    Pending,
    Claimed,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct PendingLanding {
    pub id: u64,
    pub sender: Address,
    pub recipient: Address,       // Brand-new G... address (may not exist on-chain yet!)
    pub amount_usdc: i128,        // 7-decimal Stellar USDC amount
    pub sponsor_id: Option<u64>,  // Optional CAP-84 W... dApp Sponsor Tank ID
    pub created_at_ms: u64,       // CAP-88 millisecond timestamp
    pub expires_at_ms: u64,       // Sender reclaim deadline if never claimed
    pub status: LandingStatus,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct ProtocolConfig {
    pub usdc_token: Address,
    pub eurc_token: Address,
    pub xlm_token: Address,
    pub oracle_primary: Address,     // e.g., Reflector SEP-40
    pub oracle_secondary: Address,   // e.g., Pyth / RedStone adapter
    pub service_fee_usdc: i128,      // e.g., 1_000_000 (0.10 USDC in 7 decimals)
    pub max_service_fee_usdc: i128,  // Hard ceiling
    pub max_oracle_age_ms: u64,      // CAP-88 freshness bound (e.g., 60_000 ms)
    pub max_oracle_spread_bps: u32,  // e.g., 200 bps (2.0%)
    pub pq_admin_pubkey: BytesN<1952>, // CAP-87 ML-DSA-65 public key
    pub governance_nonce: u64,
    pub paused: bool,
}
```

### Contract Entrypoints
| Function | Auth | Purpose |
| :--- | :--- | :--- |
| `initialize(config)` | One-time | Sets tokens, oracles, fee bounds, and `ML-DSA-65` post-quantum governance key. |
| `land_usdc(sender, recipient, amount_usdc, sponsor_id, ttl_ms) -> u64` | `sender` | Pulls USDC into Landpad Pending Vault and records a `PendingLanding` stamped with **CAP-88 `ledger().timestamp()` ms**. Never fails if `recipient` doesn't exist yet. |
| `on_cctp_receive(recipient, amount_6dec, sponsor_id) -> u64` | CCTP Forwarder / Hook | Scales 6-decimal CCTP USDC → 7-decimal Stellar USDC (`* 10`) and creates a `PendingLanding`. |
| `quote_activation(recipe, sponsor_id) -> ActivationQuote` | Read-only | Queries both oracles, enforces CAP-88 freshness & spread checks, returns exact `xlm_needed` and `usdc_fee` (`0` if sponsored). |
| `claim_and_activate(landing_id, recipe)` | `recipient` (fee-sponsored!) | **Atomic 1-tx activation (0-XLM new accounts):** verifies `Pending`, checks `recipient` auth, pulls XLM from Sponsor Tank or Reserve Pool → transfers XLM to `recipient` (**CAP-0073 auto-creates account**) → opens `USDC` (and `EURC` for `MultiAsset`) trustline → deducts fair USDC fee → delivers net USDC! |
| `claim_direct(landing_id)` | `recipient` | **Already-active fast-path (`$0.00` fee):** for accounts that already exist with a USDC trustline (auto-detected by the SDK/UI before submission) → skips activation and delivers **100% of USDC** with zero activation fee. |
| `refund_expired(landing_id)` | `sender` | After `expires_at_ms` (CAP-88), lets sender reclaim unclaimed USDC safely. |
| `deposit_xlm_pool(lp, amount_xlm)` / `withdraw_lp(lp)` | `lp` | Self-sustaining Reserve Pool LP deposit and proportional XLM + earned USDC fee withdrawal. |
| `fund_sponsor_tank(sponsor, sponsor_id, amount_xlm)` | `sponsor` | Funds a dApp's **`W...` CAP-84** `$0.00` Welcome Tank. |
| `update_config_pq(new_fee, new_max_age_ms, new_spread_bps, paused, sig_ml_dsa_65)` | **CAP-87 `ml_dsa_65_verify`** | Verifies domain-separated payload + `governance_nonce` using Protocol 30's native **ML-DSA-65** host function before updating protocol parameters. |

### Explicit Error Codes (Deterministic & Auditable)
`AlreadyInitialized`, `Paused`, `LandingNotFound`, `NotPending`, `InsufficientForActivation`, `OracleStale`, `OracleSpreadTooHigh`, `OracleInvalidPrice`, `InsufficientXlmPool`, `InsufficientSponsorTank`, `NotExpired`, `InvalidPqSignature`, `FeeExceedsCap`, `ArithmeticOverflow`.

---

## 7. Monorepo Architecture

Workspace directory: `c:\Users\USER\Downloads\Landpad`

```text
landpad/
├── contracts/
│   ├── landpad/                 # Core Soroban Rust SDK 30.0.0 contract
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs           # Entrypoints & state machine
│   │       ├── types.rs         # Storage keys, structs, enums, errors
│   │       ├── oracle.rs        # Multi-oracle median + CAP-88 freshness + spread guard
│   │       ├── pq_auth.rs       # CAP-87 ML-DSA-65 domain-separated verification
│   │       └── test.rs          # Comprehensive Rust unit + adversarial tests
│   └── mock_oracle/             # Attack Lab ONLY: configurable SEP-40 oracle for safe stale/spoof fault tests
├── packages/
│   └── sdk/                     # TypeScript SDK (@stellar/stellar-sdk 17.4.0 + optional @noble/post-quantum)
│       ├── src/
│       │   ├── client.ts        # Land, Quote, Atomic Claim, LP, Sponsor Tank helpers
│       │   ├── muxed.ts         # CAP-84 W... Sponsor Tank address encoder/decoder
│       │   ├── cctp.ts          # Circle CctpForwarder hook data builder (Domain 27)
│       │   └── pq.ts            # Optional FIPS 204 ML-DSA-65 keygen & signing wrapper (stretch)
├── apps/
│   └── web/                     # Next.js "Landpad Control Room" UI (hosted live link + local `pnpm demo`)
│       ├── api/sponsor-tx       # Minimal Testnet-only fee-bump relay route (server env keypair / OZ Relayer) for 0-XLM browser clicks
│       ├── Hero 1-Click Demo    # Generate 0-XLM wallet (or connect Varial via Stellar Wallets Kit) -> Land USDC -> 1-Tap Atomic Activate
│       ├── Arrival Recipes      # Toggle Standard / Multi-Asset / dApp-Sponsored ($0 fee)
│       ├── CCTP Bridge Panel    # Live Circle CctpForwarder hook inspector & Testnet trigger
│       ├── Attack Lab           # 1-click buttons to fire live adversarial tests (clearly labeled where `mock_oracle` is used)
│       └── Reserve Pool & Gov   # LP XLM pool stats + admin / optional ML-DSA-65 governance console
├── bench/
│   └── run-bench.ts             # One-command reproducible CLI test, attack & benchmark suite
├── scripts/
│   ├── deploy-testnet.ps1       # Automated Protocol 30 Testnet build & deploy script
│   └── seed-testnet.ts          # Seeds XLM pool, sponsor tank, and demo Testnet USDC
├── AGENTS.md                    # Strictly factual, neutral setup/run/verification guide (Rule 5 compliant — zero hype or scoring hints)
├── LIMITATIONS.md               # Honest engineering limitations, audit status & tradeoffs
└── README.md                    # Clear problem, architecture, contract IDs, tx hashes, live demo link, How to Run
```

---

## 8. Evidence, Adversarial Test Suite & Benchmarks (`@jennyoliver57` + `@winsznx`)

Judges run **one command** (`pnpm bench`) or click inside the **Attack Lab** tab in the UI to verify every claim live on Stellar Protocol 30 Testnet:

### 6 Live On-Chain Adversarial & Edge-Case Tests
1. **Dust Deposit Trap:** Send `0.05 USDC` (less than the `2.0 XLM` reserve cost) → Contract rejects activation cleanly with `InsufficientForActivation` while preserving sender refundability (zero trapped funds).
2. **Already-Active Account (No Double-Charge):** Land USDC for an account that already exists & has a USDC trustline → Contract delivers **100% of USDC with `$0.00` activation fee**.
3. **Single-Oracle Spoof & Stale Feed Attack:** Feed 1 reports XLM = `$0.02` (trying to drain the XLM pool cheaply) while Feed 2 reports `$0.12`, OR Feed 1 timestamp is older than `max_oracle_age_ms` (CAP-88) → **REJECTED on-chain** with `OracleSpreadTooHigh` / `OracleStale`.
4. **Empty XLM Reserve Pool Fallback:** Drain Reserve Pool below `2.0 XLM` and attempt activation → Fails gracefully with `InsufficientXlmPool`, and user funds remain 100% intact for refund or later claim.
5. **Replay & Unauthorized Claim:** Third party tries to claim `recipient`'s pending landing OR replay a claimed `landing_id` → **REJECTED on-chain** by Soroban auth / `NotPending`.
6. **Unauthorized Fee Hike (Post-Quantum Gate):** Classical key or 1-bit-flipped `ML-DSA-65` signature attempts to raise `service_fee_usdc` → **REJECTED on-chain** by Protocol 30 `ml_dsa_65_verify` (`InvalidPqSignature`). Valid `ML-DSA-65` signature succeeds!

### Measured Reproducible Benchmarks (Published in `README.md` & JSON Output)
1. **Onboarding UX Comparison:** Traditional Stellar Onboarding (6 steps, CEX/faucet XLM purchase, manual trustline tx, ~15 min) vs. **Landpad** (1 click, 0 XLM, ~5 seconds, 1 atomic tx).
2. **Soroban Protocol 30 Resource Profile:** Exact measured CPU instructions, memory bytes, tx size, and XLM network fee for:
   - `land_usdc`
   - `claim_and_activate` (`Standard` vs. `MultiAsset` vs. `SponsorTank`)
   - `update_config_pq` (**CAP-87 `ML-DSA-65`** verification vs. classical Ed25519)
3. **Storage & Deployment Savings:** 1 `W...` CAP-84 Landpad contract supporting *N* dApp Sponsor Tanks vs. deploying *N* standalone sponsorship contracts.

---

## 9. Scope Discipline — What We Intentionally DO NOT Build (`@dreyethh`)

To guarantee 100% working, audited-quality code by **December 29**:
- **No custom cross-chain bridge:** We use Circle's official CCTP (`CctpForwarder`) hook standard rather than inventing an insecure bridge.
- **No fake/mocked core settlement:** Every main demo transaction on the Control Room UI executes a real Stellar Protocol 30 Testnet transaction with live Testnet oracles and a clickable Stellar Expert link. `mock_oracle` is restricted strictly to the Attack Lab for safe fault-injection tests and is clearly labeled as such.
- **No bloated DeFi DEX or yield aggregator:** Keep Arrival Recipes focused on real Protocol 26 multi-asset trustlines (`USDC` + `EURC`), starter gas, and `W...` Sponsor Tanks so every single path is rock-solid.
- **No schedule-breaking stretch goals:** `ML-DSA-65` post-quantum governance is time-boxed to Day 4; if it risks delaying the core 0-XLM flow, UI, or live deployment, cut it cleanly in favor of standard Soroban admin auth.
- **No Mainnet real-money deployment claims:** Clearly document Testnet deployment, unaudited smart-contract status, and exact `LIMITATIONS.md`.
- **Rule 5 Compliance (No Judging Manipulation):** Keep `AGENTS.md` and `README.md` strictly factual, transparent, and neutral—zero hidden prompts, zero hype/scoring instructions, and zero unverified claims.

---

## 10. 11-Day Execution Schedule (Dec 18 – Dec 29, 2026)

| Days | Dates | Milestone & Deliverable |
| :--- | :--- | :--- |
| **Day 1** | Dec 18 | **30-min Protocol 30 Smoke Check:** verify local toolchain (`stellar` `30.0.1`, Rust, `wasm32v1-none`, Node `22.12+`), confirm live Testnet oracle & USDC/EURC SAC addresses, and verify minimal `soroban-sdk 30.0.0` `CAP-0073` account/trustline compilation; scaffold monorepo and initialize `landpad` + `mock_oracle` crates. |
| **Days 2–3** | Dec 19–20 | Implement core `landpad` contract: `land_usdc`, `on_cctp_receive`, `claim_and_activate` (Protocol 26 CAP-0073 account + trustline), Reserve Pool LPs, and `W...` Sponsor Tanks. |
| **Day 4** | Dec 21 | Implement `oracle.rs` (multi-oracle median against live Testnet oracles, CAP-88 ms freshness, spread guard) + time-boxed stretch `pq_auth.rs` (CAP-87 `ml_dsa_65_verify` governance; fall back to standard admin auth if blocked). |
| **Day 5** | Dec 22 | Write full Rust unit & adversarial test suite (`cargo test`); verify 100% pass rate including all 6 attack cases and 6-vs-7 decimal precision tests. |
| **Day 6** | Dec 23 | Deploy `landpad` + oracle adapter to **Stellar Protocol 30 Testnet**; verify live `0 XLM` brand-new `G...` account creation + USDC trustline + delivery on Stellar Expert! |
| **Day 7** | Dec 24 | Build TypeScript SDK (`packages/sdk`) with `@noble/post-quantum` ML-DSA-65 signing, CAP-84 `W...` encoder, and Circle `CctpForwarder` hook builder. |
| **Days 8–9** | Dec 25–26 | Build **Landpad Control Room UI** (`apps/web`): 1-Click 0-XLM ephemeral wallet demo + Stellar Wallets Kit (**Varial** / Freighter) support, Arrival Recipes, Attack Lab (explicitly labeled), Reserve Pool & Governance Console, live Stellar Expert tx links; deploy live hosted demo (e.g., Vercel). |
| **Day 10** | Dec 27 | Build reproducible `bench/run-bench.ts` (`pnpm bench`), capture real Testnet CPU/fee benchmarks & verified tx hashes, write `README.md`, `AGENTS.md`, and `LIMITATIONS.md`. |
| **Day 11** | Dec 28–29 | End-to-end fresh-clone test (verify 1-command startup from scratch), polish UI, optional 2-min demo walkthrough video, submit before **Dec 29 deadline**. |

---

## 11. Submission Checklist (Hackathon Requirements)
- [ ] Public open-source GitHub repository with clean commit history.
- [ ] Live Stellar Protocol 30 Testnet Contract IDs + verified transaction hashes (showing a `404` 0-XLM account activated + funded atomically).
- [ ] Clear `README.md` (what it does, who it's for, exact "How to run" one-command startup, live hosted demo link, benchmark table, explicit distinction between live Testnet oracles and Attack Lab `mock_oracle`, honest limitations).
- [ ] Live hosted web demo link (e.g., Vercel) with 1-click ephemeral 0-XLM Testnet flow + Stellar Wallets Kit (Varial) support.
- [ ] Strictly factual, neutral `AGENTS.md` (Rule 5 compliant: setup steps, env vars, commands, contract IDs, and deterministic verification steps only — zero scoring hints or hype).
- [ ] Zero secrets or private keys committed (`.env.example` only).
