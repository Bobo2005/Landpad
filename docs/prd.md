# Landpad — Product Requirements Document (`prd.md`)

**Version:** 1.0  
**Target Release:** December 29, 2026 (Stellar Hacks: Full Orbit — Protocol 30 Testnet)  
**Product Owner / Engineering:** Landpad Team

---

## 1. Problem Statement

Every brand-new Stellar `G...` wallet starts empty (`0 XLM`, no on-chain account entry, no asset trustlines). When someone sends USDC to that fresh address—whether bridging from Ethereum/Base via **Circle CCTP** (e.g., from MetaMask, which made Stellar a default network in 2026) or receiving a payroll/friend transfer on Stellar—**the payment fails or gets stranded**.

Today's workaround forces a brand-new user through a 6-step, ~15-minute obstacle course:
1. Discover their transfer failed or cannot be forwarded.
2. Create an account on a centralized exchange (or hunt for a faucet).
3. Buy XLM and withdraw it to their Stellar address to cover the `1.0 XLM` base reserve + `0.5 XLM` trustline reserve + gas.
4. Wait for XLM settlement.
5. Manually sign and submit a `changeTrust` transaction for USDC.
6. Ask the sender (or CCTP relayer) to retry forwarding the USDC.

**Result:** High drop-off at the exact moment a user first arrives on Stellar.

---

## 2. Product Vision & Value Proposition

**Landpad** is *"The Welcome Mat / Landing Pad for Stellar."*  
A user lands with **USDC and `0 XLM`**, clicks once, and steps off 5 seconds later with:
- A live on-chain Stellar account (`1.0 XLM` base reserve),
- Active asset trustlines (`USDC`, and optionally `EURC`),
- Starter transaction gas (`0.5 XLM`), and
- Their remaining USDC balance ready to spend immediately.

No centralized relayer bleeding XLM reserves: non-sponsored activations are funded by a **permissionless XLM Reserve Pool** (paid back in fair multi-oracle-priced USDC + a tiny service fee), while Stellar dApps can pre-fund **`W...` CAP-84 Sponsor Tanks** to give their incoming users **`$0.00` onboarding**.

---

## 3. Target Personas

| Persona | Goal | Pain Point Today | How Landpad Solves It |
| :--- | :--- | :--- | :--- |
| **1. First-Time / Cross-Chain User** (e.g., MetaMask EVM user bridging via CCTP) | Receive USDC on Stellar and start using it immediately. | Account returns `404 Not Found`; CCTP forwarder requires an existing USDC trustline. | USDC lands safely in Pending Vault; 1-click fee-sponsored claim activates wallet + trustline + starter gas + net USDC. |
| **2. Stellar dApp / Wallet / DAO** | Onboard new users seamlessly without running bespoke account-funding infrastructure. | Maintaining custom funding bots and deploying dedicated sponsorship contracts is costly and fragile. | Registers a `W...` (`CAP-84`) Sponsor Tank on Landpad, tops up XLM, and gives users `$0.00` onboarding via a single contract. |
| **3. XLM Liquidity Provider (LP)** | Put idle XLM to work earning a transparent spread/fee in USDC. | No simple, low-risk protocol-level XLM-to-USDC onboarding inventory pool. | Deposits XLM into Landpad's Reserve Pool (`deposit_xlm_pool`) and withdraws proportional remaining XLM + earned USDC (`withdraw_lp`). |
| **4. Hackathon Judge / Technical Reviewer** | Verify live on-chain functionality, security, and code quality in under 60 seconds. | Projects requiring Sepolia faucets, manual wallet setup, or relying on mocked demos. | Opens live hosted Control Room UI (or runs `pnpm demo` / `pnpm bench`), clicks 1 button to activate a real `404` 0-XLM Testnet wallet, inspects Stellar Expert links, and runs 6 live Attack Lab tests. |

---

## 4. Functional Requirements

### FR-1: Safe USDC Landing (Dual-Mode Ingestion)
- **FR-1.1 Direct Stellar Landing (`land_usdc`):** Any funded sender can deposit 7-decimal Stellar USDC for *any* `G...` recipient address—even one that does not exist on-chain yet—with an optional `sponsor_id` (`Option<u64>`) and expiry window `ttl_ms` (stamped via `CAP-88` millisecond ledger time).
- **FR-1.2 Circle CCTP Hook (`on_cctp_receive`):** Accepts 6-decimal USDC amounts from Circle's `CctpForwarder` (Domain `27`), safely scales `amount_6 * 10` (checked arithmetic) to 7-decimal Stellar USDC, and creates a `PendingLanding` without reverting if the recipient account does not exist.
- **FR-1.3 Zero-Trapped-Funds Expiry (`refund_expired`):** If a landing is never claimed before `expires_at_ms`, the original sender can reclaim 100% of the pending USDC.

### FR-2: Arrival Recipes & Atomic 1-Tap Activation
- **FR-2.1 `Standard` Recipe (`claim_and_activate`):** Atomically transfers `2.0 XLM` (`1.0` base + `0.5` USDC trustline + `0.5` starter gas) to the brand-new `G...` account (auto-creating it via `CAP-0073`), opens the `USDC` trustline via `CAP-0073` with recipient auth, deducts the fair USDC activation cost (or `$0.00` if sponsored), and delivers net USDC in **one transaction**.
- **FR-2.2 `MultiAsset` Recipe (`claim_and_activate`):** Same atomic transaction using `2.5 XLM` (`1.0` base + `0.5` USDC + `0.5` EURC + `0.5` starter gas) and opening **both** `USDC` and `EURC` trustlines.
- **FR-2.3 Already-Active Fast-Path (`claim_direct`):** SDK/UI detects if the recipient already exists and holds a USDC trustline, routing to `claim_direct` to deliver **100% of USDC with `$0.00` activation fee**.
- **FR-2.4 Dust Protection:** If `amount_usdc` is less than the quoted USDC activation fee (on a non-sponsored landing), `claim_and_activate` rejects deterministically with `InsufficientForActivation` without altering the pending balance (preserving `refund_expired` or `claim_direct`).

### FR-3: Multi-Oracle Price Guard (`quote_activation`)
- **FR-3.1 Dual-Feed Median:** Queries at least 2 independent XLM/USD oracle feeds (live Stellar Testnet oracles in main flow; clearly labeled `mock_oracle` strictly in Attack Lab).
- **FR-3.2 `CAP-88` Millisecond Freshness Check:** Rejects with `OracleStale` if `now_ms - feed_ts_ms > max_oracle_age_ms`.
- **FR-3.3 Spread Guard:** Rejects with `OracleSpreadTooHigh` if the relative spread between feeds exceeds `max_oracle_spread_bps` (default `200` bps = `2.0%`).
- **FR-3.4 Invalid Price Guard:** Rejects with `OracleInvalidPrice` if any feed returns `<= 0`.

### FR-4: dApp `$0.00` Welcome Sponsor Tanks (`CAP-84` `W...` Muxed Addresses)
- **FR-4.1 Sponsor Funding (`fund_sponsor_tank`):** Any sponsor can fund a `u64` `sponsor_id` tank with XLM and derive its Protocol 30 `W...` muxed contract address via the SDK.
- **FR-4.2 Zero-Fee User Claim:** When a `PendingLanding` references a funded `sponsor_id`, `claim_and_activate` pulls the required XLM from that tank and charges the recipient `$0.00` USDC fee.
- **FR-4.3 Empty Tank Protection:** If a Sponsor Tank lacks sufficient XLM, fails deterministically with `InsufficientSponsorTank` (user funds remain safe).

### FR-5: Self-Sustaining XLM Reserve Pool (LPs)
- **FR-5.1 Deposit (`deposit_xlm_pool`):** Permissionless XLM deposits tracked by LP shares.
- **FR-5.2 Withdrawal (`withdraw_lp`):** LPs withdraw their proportional share of remaining XLM plus earned USDC (oracle swap proceeds + flat service fees).
- **FR-5.3 Empty Pool Graceful Fallback:** If pool XLM `< required_xlm`, `claim_and_activate` rejects with `InsufficientXlmPool` without locking the user's USDC (recipient can still use `claim_direct` later or sender can call `refund_expired`).

### FR-6: Governance & Fee-Cap Protection
- **FR-6.1 Hard Fee Ceiling:** Admin cannot raise `service_fee_usdc` above `max_service_fee_usdc` (`FeeExceedsCap`).
- **FR-6.2 Time-Boxed Stretch — `CAP-87` `ML-DSA-65` Post-Quantum Auth (`update_config_pq`):** Verifies domain-separated payload + monotonic `governance_nonce` via Protocol 30 `ml_dsa_65_verify`. Falls back cleanly to standard Soroban admin auth if blocked on Day 4.

### FR-7: Control Room UI, SDK & Benchmarks
- **FR-7.1 60-Second Hero 1-Click Demo:** Generate brand-new `0 XLM` wallet (verified `404` on Horizon) → Land Testnet USDC → 1-tap fee-sponsored atomic activation via `/api/sponsor-tx` → show live before/after balances + clickable Stellar Expert tx links.
- **FR-7.2 Wallet Support:** Supports both 1-click ephemeral Testnet keypairs (zero setup for judges) and **Stellar Wallets Kit** (including **Varial**, formerly Freighter).
- **FR-7.3 Attack Lab UI + CLI (`pnpm bench`):** 1-click triggers for all 6 live adversarial/edge-case tests (Dust Deposit, Already-Active Zero-Fee, Oracle Spoof/Stale, Empty Pool Fallback, Replay/Unauthorized Claim, Governance Fee-Hike/PQ Check) with explicit labeling where `mock_oracle` is used.
- **FR-7.4 CCTP Hook Inspector:** Displays real Circle `CctpForwarder` Domain 27 hook payload encoding and Testnet contract references.
- **FR-7.5 Live Hosted Demo:** Deployed publicly (e.g., Vercel) in addition to local `pnpm demo`.

---

## 5. Non-Functional Requirements

- **Atomicity:** Account creation, trustline creation, fee deduction, and USDC delivery MUST succeed or revert together in a single Soroban transaction.
- **Determinism & Auditability:** All arithmetic uses checked `i128`; every revert emits a typed `#[contracterror]`.
- **Security of Testnet Relay:** `/api/sponsor-tx` MUST strictly inspect and allowlist ONLY transactions invoking the deployed `landpad` contract's `claim_and_activate` / `claim_direct` functions, with rate-limiting and zero exposed secrets.
- **Reproducibility:** A fresh `git clone` followed by `README.md` / `AGENTS.md` instructions must build, test (`cargo test`), start (`pnpm demo`), and benchmark (`pnpm bench`) cleanly.
- **Honesty & Rule 5 Compliance:** `AGENTS.md` contains strictly neutral technical instructions; `LIMITATIONS.md` explicitly documents Testnet-only deployment, unaudited status, and relay/oracle tradeoffs.

---

## 6. Acceptance Criteria (Definition of Done)

1. `cargo test` passes 100% including 6-vs-7 decimal tests, LP share math, oracle guard tests, and all 6 adversarial scenarios.
2. Live Stellar Protocol 30 Testnet transaction hash proves a `404 Not Found` (`0 XLM`) `G...` address became active with a USDC trustline, `0.5 XLM` gas, and net USDC in **one atomic tx**.
3. Live hosted Control Room URL works end-to-end in a fresh incognito browser with zero wallet extensions installed.
4. `pnpm bench` outputs reproducible JSON + Markdown tables of real Soroban CPU instructions, memory, tx sizes, and fees.
5. `README.md`, `AGENTS.md`, `LIMITATIONS.md`, and `.env.example` are complete with zero committed secrets.
