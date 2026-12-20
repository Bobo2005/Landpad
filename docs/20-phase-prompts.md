# Landpad — 20-Phase Execution Prompt Playbook (`20-phase-prompts.md`)

> **How to use this file:** Run **one phase prompt at a time** in order (Phase 1 → Phase 20). Do not skip ahead until the current phase's **Exit Gate** passes cleanly. Every prompt enforces zero guesswork, live verification, and automatic updates to `docs/memory.md` and `docs/TODO.md`.

---

## Phase 1 — Toolchain & Protocol 30 Smoke Check
```text
Read docs/SKILL.md, docs/memory.md, and docs/TODO.md first.
Execute Phase 1: Toolchain & Protocol 30 Smoke Check in c:\Users\USER\Downloads\Landpad.

1. Verify installed versions: stellar CLI (target 30.0.1), rustc/cargo, rustup target wasm32v1-none, node (22.12+), and pnpm. Report exact versions and install/upgrade anything missing.
2. Verify live Stellar Protocol 30 Testnet connectivity (soroban-testnet.stellar.org and horizon-testnet.stellar.org).
3. Look up and verify the live Stellar Testnet addresses and asset flags for:
   - Native XLM SAC
   - Circle Testnet USDC SAC & issuer
   - Testnet EURC SAC & issuer (verify whether allowlist/auth_required is set; if blocked, note a clean Testnet test EURC fallback)
   - Two live Testnet oracle contracts from https://developers.stellar.org/docs/data/oracles/oracle-providers (Reflector SEP-40 + secondary provider such as Pyth/RedStone/Chainlink), and confirm their live XLM/USD response format and timestamp units.
4. Record every verified address, flag, and version in docs/memory.md, and check off Phase 1 items in docs/TODO.md.

Exit Gate: All toolchain versions and live Testnet addresses are verified and recorded in docs/memory.md with zero guesswork.
```

---

## Phase 2 — Monorepo Scaffold & Protocol 30 API Verification
```text
Read docs/SKILL.md, docs/memory.md, and docs/architecture.md.
Execute Phase 2: Monorepo Scaffold & Soroban SDK 30.0.0 API Verification in c:\Users\USER\Downloads\Landpad.

1. Create the monorepo structure:
   - Root Cargo.toml workspace (members: contracts/landpad, contracts/mock_oracle) pinned to soroban-sdk = "30.0.0".
   - Root package.json + pnpm-workspace.yaml (packages/sdk, apps/web, bench) pinned to @stellar/stellar-sdk = "17.4.0".
   - .gitignore (strictly ignoring .env, .env.local, target/, node_modules/, .next/) and .env.example (no real secrets).
   - Empty scaffolded crates for contracts/landpad and contracts/mock_oracle, plus packages/sdk, apps/web, bench/, and scripts/.
2. Write a minimal compilation smoke test inside contracts/landpad verifying the exact soroban-sdk 30.0.0 signatures for:
   - CAP-0073 SAC trustline creation (usdc_sac.trust(&recipient) or exact SDK 30.0.0 method)
   - CAP-88 millisecond timestamp (env.ledger().timestamp_ms() or exact SDK 30.0.0 method)
   - CAP-84 muxed contract address support
   - CAP-87 ml_dsa_65_verify host function availability
3. Run cargo check and stellar contract build to confirm clean wasm32v1-none compilation.
4. Update docs/memory.md with the exact verified SDK 30.0.0 method names and check off Phase 2 in docs/TODO.md.

Exit Gate: cargo check and stellar contract build succeed cleanly on soroban-sdk 30.0.0 targeting wasm32v1-none.
```

---

## Phase 3 — Core Data Types, Storage Keys & Error Codes (`types.rs`)
```text
Read docs/architecture.md and docs/memory.md.
Execute Phase 3: Implement contracts/landpad/src/types.rs.

1. Implement all Soroban #[contracttype] structs and enums:
   - ArrivalRecipe (Standard, MultiAsset)
   - LandingStatus (Pending, Claimed, Refunded)
   - PendingLanding (id, sender, recipient, amount_usdc, sponsor_id, created_at_ms, expires_at_ms, status)
   - ActivationQuote (xlm_needed, xlm_price_usd_7, xlm_cost_usdc, service_fee_usdc, total_fee_usdc, sponsored)
   - ProtocolConfig (admin, usdc_token, eurc_token, xlm_token, oracle_primary, oracle_secondary, cctp_forwarder, service_fee_usdc, max_service_fee_usdc, max_oracle_age_ms, max_oracle_spread_bps, governance_nonce, paused, optional pq_admin_pubkey)
   - PoolStats (total_pool_xlm, total_pool_usdc, total_lp_shares)
   - DataKey (Config, NextLandingId, TotalPoolXlm, TotalPoolUsdc, TotalLpShares, Landing(u64), LpShares(Address), SponsorTankXlm(u64))
2. Implement deterministic #[contracterror] enum LandpadError with all 14 explicit error codes from plan.md/architecture.md.
3. Add checked arithmetic and constant helpers (STANDARD_XLM = 20_000_000, MULTI_ASSET_XLM = 25_000_000, SCALE_7 = 10_000_000, scale_cctp_to_stellar(amount_6)).
4. Verify cargo check passes with zero warnings and update docs/TODO.md.

Exit Gate: types.rs compiles cleanly with zero compiler warnings.
```

---

## Phase 4 — Pending Vault, Dual-Mode Landing & Safe Refunds (`lib.rs` Part 1)
```text
Read docs/architecture.md, docs/SKILL.md, and contracts/landpad/src/types.rs.
Execute Phase 4: Implement initialization, Pending Vault, dual-mode landing, direct claim, and expiry refund in contracts/landpad/src/lib.rs.

Implement and document:
1. initialize(env, config) — one-time init guard (AlreadyInitialized), validates service_fee_usdc <= max_service_fee_usdc and non-zero parameters.
2. land_usdc(env, sender, recipient, amount_usdc, sponsor_id, ttl_ms) -> Result<u64, LandpadError> — enforces !paused, sender.require_auth(), amount_usdc > 0, transfers USDC into contract vault, stamps created_at_ms and expires_at_ms using CAP-88 ms timestamp, stores PendingLanding in persistent storage with TTL bump. Must NEVER fail if recipient does not exist on-chain yet.
3. on_cctp_receive(env, recipient, amount_6dec, sponsor_id) -> Result<u64, LandpadError> — authorizes configured cctp_forwarder, scales 6-decimal USDC -> 7-decimal via checked scale_cctp_to_stellar, stores PendingLanding.
4. claim_direct(env, landing_id) -> Result<i128, LandpadError> — verifies Pending, recipient.require_auth(), flips status to Claimed BEFORE transfer, transfers 100% of amount_usdc ($0.00 activation fee) to recipient.
5. refund_expired(env, landing_id) -> Result<i128, LandpadError> — verifies Pending, sender.require_auth(), verifies now_ms > expires_at_ms (else NotExpired), flips status to Refunded, returns 100% of amount_usdc to sender.
6. Read-only getters: get_landing, get_config, get_pool_stats, get_sponsor_tank.

Exit Gate: cargo check passes cleanly and all state transitions prevent replay and reentrancy.
```

---

## Phase 5 — Multi-Oracle Price Guard (`oracle.rs`) & Attack Lab `mock_oracle`
```text
Read docs/architecture.md and docs/memory.md (verified live Testnet oracle interfaces).
Execute Phase 5: Implement contracts/landpad/src/oracle.rs and contracts/mock_oracle/src/lib.rs.

1. In contracts/landpad/src/oracle.rs:
   - Query oracle_primary and oracle_secondary using the verified SEP-40 / Testnet oracle interface.
   - Normalize timestamps to milliseconds (handle seconds vs ms explicitly).
   - Enforce CAP-88 freshness: reject with OracleStale if now_ms < ts_ms or now_ms - ts_ms > max_oracle_age_ms.
   - Reject with OracleInvalidPrice if either price <= 0.
   - Compute spread in basis points: ((p_max - p_min) * 10_000) / p_min; reject with OracleSpreadTooHigh if > max_oracle_spread_bps.
   - Compute median price and round-up XLM-to-USDC activation cost using checked i128 math.
   - Expose quote_activation(env, recipe, sponsor_id) -> Result<ActivationQuote, LandpadError> on LandpadContract (returns total_fee_usdc = 0 when sponsored).
2. In contracts/mock_oracle/src/lib.rs (explicitly commented as ATTACK LAB ONLY):
   - Implement matching SEP-40 price query interface plus admin set_price(price, timestamp_ms) so Attack Lab tests can deterministically trigger OracleStale and OracleSpreadTooHigh on Testnet.

Exit Gate: Both contracts compile cleanly with cargo check and stellar contract build.
```

---

## Phase 6 — Atomic `CAP-0073` Activation, Reserve Pool LPs, `W...` Sponsor Tanks & Time-Boxed `ML-DSA-65`
```text
Read docs/architecture.md, docs/SKILL.md, and docs/memory.md.
Execute Phase 6: Complete contracts/landpad/src/lib.rs and (time-boxed) contracts/landpad/src/pq_auth.rs.

1. Implement claim_and_activate(env, landing_id, recipe) -> Result<i128, LandpadError>:
   - Verify !paused, status == Pending, and recipient.require_auth().
   - Determine required XLM: 2.0 XLM (Standard) or 2.5 XLM (MultiAsset).
   - If sponsor_id is Some(id): deduct required XLM from SponsorTankXlm(id) (else InsufficientSponsorTank), total_fee_usdc = 0.
   - Else (Reserve Pool): call quote_activation, verify amount_usdc >= total_fee_usdc (else InsufficientForActivation — DO NOT mutate PendingLanding), verify TotalPoolXlm >= required_xlm (else InsufficientXlmPool — DO NOT mutate PendingLanding), decrement TotalPoolXlm and increment TotalPoolUsdc by total_fee_usdc.
   - Mark status = Claimed BEFORE external transfers.
   - Atomically execute:
     a) xlm_sac.transfer(&contract, &recipient, &required_xlm) [CAP-0073 auto-creates G... account]
     b) usdc_sac.trust(&recipient) [CAP-0073 opens USDC trustline]
     c) If MultiAsset: eurc_sac.trust(&recipient) [CAP-0073 opens EURC trustline]
     d) usdc_sac.transfer(&contract, &recipient, &net_usdc)
2. Implement deposit_xlm_pool(lp, amount_xlm), withdraw_lp(lp), and fund_sponsor_tank(sponsor, sponsor_id, amount_xlm) with checked i128 LP share accounting.
3. Governance (Time-Boxed Stretch): Implement pq_auth.rs using Protocol 30 CAP-87 env.crypto().ml_dsa_65_verify with domain separation + monotonic governance_nonce + FeeExceedsCap enforcement. If SDK 30.0.0 ML-DSA verification hits any blocker within 2 attempts, cleanly fall back to standard Soroban admin.require_auth() with hard max_service_fee_usdc cap and document the decision in docs/memory.md.

Exit Gate: cargo check and stellar contract build succeed with zero warnings.
```

---

## Phase 7 — Comprehensive Rust Unit Tests (`test.rs` Happy Paths & Precision)
```text
Read docs/prd.md and docs/architecture.md.
Execute Phase 7: Write comprehensive happy-path and math unit tests in contracts/landpad/src/test.rs.

Cover and assert exact balances and state for:
1. Standard recipe activation (0-XLM account -> 2.0 XLM transferred, USDC trustline opened, oracle-priced fee + service fee deducted, net USDC delivered).
2. MultiAsset recipe activation (2.5 XLM transferred, both USDC and EURC trustlines opened, net USDC delivered).
3. SponsorTank ($0.00 fee) activation using W... sponsor_id tank.
4. claim_direct fast-path (already-active account receives 100% USDC, $0.00 fee).
5. on_cctp_receive 6-decimal -> 7-decimal scaling (exact 10x conversion, zero dust loss, overflow rejection).
6. LP Reserve Pool multi-LP deposit, activation swap, and proportional XLM + earned USDC withdrawal.
7. refund_expired before expiry (fails NotExpired) and after expires_at_ms (succeeds, returns 100% USDC).

Run cargo test and fix any issues until 100% pass. Update docs/TODO.md.

Exit Gate: cargo test passes 100% on all happy-path and precision tests.
```

---

## Phase 8 — All 6 Rust Adversarial & Edge-Case Tests
```text
Read docs/prd.md (Attack Lab) and plan.md Section 8.
Execute Phase 8: Add all 6 adversarial & edge-case tests to contracts/landpad/src/test.rs.

Implement and verify exact typed LandpadError reverts for:
1. Dust Deposit Trap: 0.05 USDC landing -> claim_and_activate fails InsufficientForActivation; PendingLanding remains Pending and sender successfully reclaims via refund_expired.
2. Already-Active Account No Double-Charge: claim_direct delivers 100% USDC with $0.00 fee.
3. Single-Oracle Spoof & Stale Feed Attack:
   - Feed 1 = $0.02, Feed 2 = $0.12 -> fails OracleSpreadTooHigh.
   - Feed 1 timestamp older than max_oracle_age_ms -> fails OracleStale.
4. Empty XLM Reserve Pool Fallback: Pool < 2.0 XLM -> claim_and_activate fails InsufficientXlmPool; funds remain Pending and recoverable via claim_direct or refund_expired.
5. Replay & Unauthorized Claim:
   - Third party attempting to claim recipient's landing -> rejected by Soroban auth.
   - Replaying an already-claimed landing_id -> fails NotPending.
6. Unauthorized Fee Hike / Governance Gate:
   - Attempting service_fee_usdc > max_service_fee_usdc -> fails FeeExceedsCap.
   - Unauthorized caller or corrupted 1-bit-flipped ML-DSA-65 signature (if PQ enabled) -> fails InvalidPqSignature / auth error; valid admin/PQ update succeeds.

Run cargo test and stellar contract build. Update docs/TODO.md.

Exit Gate: Every unit and adversarial test passes 100% with zero warnings and clean WASM build.
```

---

## Phase 9 — Automated Protocol 30 Testnet Deploy & Seed Scripts
```text
Read docs/memory.md and docs/handoff.md.
Execute Phase 9: Build scripts/deploy-testnet.ps1 and scripts/seed-testnet.ts.

1. Write scripts/deploy-testnet.ps1 (Windows PowerShell 5.1 compatible — use `;` and check $LASTEXITCODE, never `&&`):
   - Builds contracts/landpad and contracts/mock_oracle via stellar contract build.
   - Deploys to Stellar Protocol 30 Testnet:
     a) Main Landpad contract initialized with LIVE Stellar Testnet oracles (verified in Phase 1).
     b) Two Attack Lab mock_oracle contracts + an isolated Attack Lab Landpad contract wired to those mock oracles.
   - Outputs all deployed Contract IDs to a local gitignored .env file and prints them clearly.
2. Write scripts/seed-testnet.ts:
   - Funds deployer/sponsor/demo-sender Testnet accounts via Friendbot if needed.
   - Seeds the Main Landpad XLM Reserve Pool (e.g., 50 XLM) and Sponsor Tank #1 (e.g., 20 XLM).
   - Ensures Demo Sender holds Testnet USDC so 1-click demos work immediately.
3. Run both scripts on live Stellar Protocol 30 Testnet and record all deployed Contract IDs in docs/memory.md.

Exit Gate: Both Main (live-oracle) and Attack Lab (mock-oracle) Landpad contracts are live and seeded on Stellar Protocol 30 Testnet.
```

---

## Phase 10 — Live Testnet Proof: `404` 0-XLM Account → Active + USDC in 1 Atomic Tx
```text
Read docs/memory.md.
Execute Phase 10: Prove the core value proposition LIVE on Stellar Protocol 30 Testnet before building the UI.

1. Run a reproducible Testnet verification script that:
   - Generates a brand-new random Stellar G... keypair.
   - Queries Horizon Testnet and confirms HTTP 404 Not Found (account does not exist, 0 XLM).
   - Executes land_usdc on the live Main Landpad contract for that brand-new G... address.
   - Builds a fee-sponsored claim_and_activate(landing_id, Standard) transaction signed by the brand-new 0-XLM keypair (auth entry) and fee-bumped by the Testnet sponsor keypair.
   - Submits to Soroban Testnet RPC and waits for SUCCESS.
   - Queries Horizon Testnet again and confirms: account exists, USDC trustline is active, ~0.5 XLM starter gas is present, and net USDC arrived in 1 single atomic transaction.
2. Repeat for MultiAsset, SponsorTank ($0.00 fee), and claim_direct (already-active account).
3. Record every verified Stellar Expert Testnet transaction hash in docs/memory.md and check off Phase 10 in docs/TODO.md.

Exit Gate: Verified live Stellar Expert tx hashes proving a 404 (0 XLM) account became active + USDC-funded in 1 atomic tx on Protocol 30 Testnet.
```

---

## Phase 11 — TypeScript SDK Core (`packages/sdk`)
```text
Read docs/architecture.md and docs/memory.md.
Execute Phase 11: Implement packages/sdk using @stellar/stellar-sdk 17.4.0.

1. Create packages/sdk/src/client.ts:
   - Typed LandpadClient class with methods: landUsdc, quoteActivation, claimAndActivate, claimDirect, refundExpired, depositXlmPool, withdrawLp, fundSponsorTank, getLanding, getPoolStats, getSponsorTank, getConfig.
   - Add helper isAccountActiveWithUsdc(address, usdcIssuer) that checks Horizon/RPC so callers automatically route already-active accounts to claimDirect ($0.00 fee).
   - Add helper buildSponsoredClaimTx(...) that prepares the Soroban auth entry for a 0-XLM recipient keypair cleanly.
2. Create packages/sdk/src/muxed.ts:
   - Protocol 30 CAP-84 W... muxed contract address encoder/decoder for (contractId, sponsorId: bigint).
3. Create packages/sdk/src/cctp.ts:
   - Circle CctpForwarder (Domain 27) hook payload builder/inspector + verified Circle Testnet contract constants.
4. Create packages/sdk/src/pq.ts (if ML-DSA-65 stretch was enabled in Phase 6; otherwise omit cleanly).

Exit Gate: pnpm --filter @landpad/sdk build passes with strict TypeScript and zero errors.
```

---

## Phase 12 — TypeScript SDK Unit & Integration Tests
```text
Read packages/sdk/src/ and docs/TODO.md.
Execute Phase 12: Add automated tests for @landpad/sdk.

1. Write unit tests verifying:
   - CAP-84 W... muxed address round-trip encode/decode across multiple sponsor IDs.
   - Circle CCTP Domain 27 hook payload encoding & 6-to-7 decimal formatting helpers.
   - Horizon account/trustline auto-detection routing logic.
   - Optional ML-DSA-65 signing wrapper (if enabled).
2. Run pnpm --filter @landpad/sdk test and confirm 100% pass.
3. Update docs/TODO.md.

Exit Gate: SDK builds and passes all unit tests cleanly.
```

---

## Phase 13 — Control Room Web App Scaffold & Secure Testnet Relay APIs (`apps/web`)
```text
Read docs/architecture.md, docs/prd.md, and docs/handoff.md.
Execute Phase 13: Scaffold Next.js App Router app in apps/web and build the secure Testnet-only API routes.

1. Initialize Next.js (TypeScript + Tailwind CSS) in apps/web and wire root `pnpm demo` to start it cleanly.
2. Implement apps/web/src/app/api/sponsor-tx/route.ts:
   - Reads SPONSOR_SECRET_KEY from server-side env (never exposed to browser).
   - Decodes incoming transaction XDR and STRICTLY ALLOWLISTS only Testnet Soroban invocations targeting the deployed LANDPAD contract's claim_and_activate or claim_direct functions (rejects everything else with HTTP 403).
   - Applies lightweight per-IP rate limiting.
   - Wraps in a FeeBumpTransaction signed by SPONSOR_SECRET_KEY, submits to Soroban Testnet RPC, and returns { hash, explorerUrl, result }.
3. Implement apps/web/src/app/api/demo-land/route.ts:
   - Uses server-side DEMO_SENDER_SECRET_KEY to execute a real Testnet land_usdc transaction for any freshly generated 0-XLM G... address requested by the Hero Demo (bounded max amount per call + rate limit).
4. Verify both API routes locally with a real Testnet smoke call.

Exit Gate: Next.js builds cleanly, `pnpm demo` starts cleanly, and `/api/sponsor-tx` rejects unauthorized XDRs while successfully fee-bumping valid Landpad Testnet claims.
```

---

## Phase 14 — Hero 1-Click 0-XLM Demo & Arrival Recipes UI
```text
Read docs/prd.md (FR-7.1, FR-7.2) and docs/architecture.md.
Execute Phase 14: Build the Hero 1-Click Demo and Arrival Recipes experience in apps/web.

1. Design a crisp, high-trust fintech Control Room UI (dark mode, clear visual hierarchy, live status badges, zero clutter).
2. Build the 60-Second Hero 1-Click Demo:
   - Step 1: Click "Generate Brand-New 0-XLM Wallet" (generates ephemeral G... keypair in browser and immediately shows live Horizon `404 Not Found — 0 XLM` badge) OR connect an existing wallet via Stellar Wallets Kit (supporting Varial / formerly Freighter).
   - Step 2: Choose Arrival Recipe: Standard (2.0 XLM), MultiAsset (2.5 XLM, USDC + EURC), or dApp-Sponsored ($0.00 fee via W... Sponsor Tank #1). Show live quote from quote_activation (using live Testnet oracles).
   - Step 3: Click "Land USDC" -> calls /api/demo-land -> shows Pending Vault receipt + clickable Stellar Expert link.
   - Step 4: Click "1-Tap Atomic Activate (0 XLM)" -> recipient signs 1 auth entry in browser -> /api/sponsor-tx fee-bumps & submits -> live before/after wallet panel updates from `404` to Active Account + USDC/EURC trustline + 0.5 XLM gas + Net USDC + clickable Stellar Expert tx link.
3. Verify the full 4-step flow end-to-end on live Testnet in the browser.

Exit Gate: A judge with zero wallet extensions can complete a real 0-XLM Testnet activation in under 60 seconds with live Stellar Expert links.
```

---

## Phase 15 — Attack Lab UI, CCTP Bridge Panel & Reserve Pool / Governance UI
```text
Read docs/prd.md (FR-7.3, FR-7.4) and docs/architecture.md.
Execute Phase 15: Build the remaining Control Room tabs in apps/web.

1. Attack Lab Tab:
   - 1-click buttons to trigger all 6 live on-chain adversarial & edge-case tests on Stellar Protocol 30 Testnet, displaying exact Soroban error codes and clickable transaction/simulation details.
   - Display a clear, honest info badge explaining that Oracle Spoof / Stale Feed tests run against the isolated Attack Lab contract using `mock_oracle` for safe fault injection, while the Hero Demo uses live Stellar Testnet oracles.
2. CCTP Bridge Panel:
   - Live Circle CctpForwarder (Domain 27) hook payload encoder/inspector showing 6-decimal EVM USDC -> 7-decimal Stellar USDC conversion and clickable links to Circle's official Stellar Testnet CCTP contracts.
3. Reserve Pool & Governance Tab:
   - Live on-chain XLM Reserve Pool stats (Total XLM, Total Earned USDC, LP Shares) accurately labeled as an XLM-to-USDC liquidity/inventory pool.
   - W... CAP-84 Sponsor Tank address inspector + balance display.
   - Admin fee-cap / governance status panel (showing ML-DSA-65 PQ status if enabled, or standard admin fee-cap status if fallback was used).

Exit Gate: All 4 Control Room tabs render cleanly, execute real Testnet calls, and `pnpm --filter web build` succeeds with zero TypeScript/lint errors.
```

---

## Phase 16 — Live Hosted Deployment (Vercel) & Incognito QA
```text
Read docs/handoff.md and docs/project-plan.md.
Execute Phase 16: Prepare and verify the live hosted Control Room deployment.

1. Ensure apps/web production build (`pnpm --filter web build`) passes cleanly with zero warnings or missing env crashes.
2. Prepare clear Vercel deployment configuration (root directory apps/web or monorepo build command, exact env var list from .env.example).
3. Once deployed to the live URL, test the hosted URL in a fresh incognito browser with zero wallet extensions:
   - Run the Hero 1-Click 0-XLM Demo end-to-end.
   - Verify Stellar Expert tx links open to real confirmed Protocol 30 Testnet transactions.
   - Run Attack Lab tests and verify honest error codes and badges.
4. Record the live hosted URL in docs/memory.md and check off Phase 16 in docs/TODO.md.

Exit Gate: Public hosted demo URL works end-to-end in an incognito browser on live Stellar Protocol 30 Testnet.
```

---

## Phase 17 — Reproducible Benchmark & Verification CLI (`bench/run-bench.ts`)
```text
Read plan.md Section 8 and docs/prd.md.
Execute Phase 17: Build bench/run-bench.ts and wire root `pnpm bench`.

1. Implement bench/run-bench.ts so running `pnpm bench` executes live against Stellar Protocol 30 Testnet and outputs both:
   - bench/results.json (machine-readable)
   - A clean Markdown summary table printed to stdout.
2. Measure and report REAL on-chain data (zero fabricated numbers):
   - Soroban CPU instructions, memory bytes, transaction size, and XLM network fee for: land_usdc, claim_and_activate (Standard, MultiAsset, SponsorTank), claim_direct, and governance update.
   - Traditional 6-step onboarding vs. Landpad 1-click atomic flow comparison.
   - Storage/deployment footprint of 1 CAP-84 W... Landpad contract vs. N standalone sponsor contracts.
   - Pass/Fail status + tx hashes for all 6 live adversarial/edge-case checks.
3. Run `pnpm bench` live on Testnet and verify 100% pass. Update docs/memory.md and docs/TODO.md.

Exit Gate: `pnpm bench` runs cleanly in one command and produces verified, reproducible Testnet benchmark data.
```

---

## Phase 18 — Documentation Suite (`README.md`, `AGENTS.md`, `LIMITATIONS.md`)
```text
Read docs/SKILL.md (Section 6 — Rule 5 Compliance), docs/memory.md, and bench/results.json.
Execute Phase 18: Write the final submission documentation at the repository root.

1. README.md:
   - Clear summary: what Landpad does, who it is for, and the 2026 Stellar Protocol 26 + Protocol 30 capabilities used.
   - Live hosted demo link + deployed Stellar Protocol 30 Testnet Contract IDs + verified Stellar Expert tx hashes (proving a 404 0-XLM account activated + funded atomically).
   - Architecture diagram + real benchmark tables copied directly from bench/results.json.
   - Explicit, honest section distinguishing live Stellar Testnet oracles (main flow) from `mock_oracle` (Attack Lab only).
   - Exact "How to Run" section with prerequisites, .env.example setup, and one-command startup (`pnpm demo`, `pnpm bench`, `cargo test`).
2. AGENTS.md (STRICT RULE 5 COMPLIANCE):
   - 100% dry, factual, neutral technical guide ONLY: prerequisites, install command, env vars, deployed Testnet contract IDs, and deterministic commands to build, test, run, and verify on-chain state.
   - ZERO promotional claims, ZERO scoring hints, ZERO hidden instructions.
3. LIMITATIONS.md:
   - Honest disclosure: Testnet-only deployment, unaudited smart contracts, fee-bump relayer dependency for the 0-XLM claim tx, LP XLM-to-USDC inventory exposure, and oracle heartbeat assumptions.

Exit Gate: All three root docs are complete, accurate, internally consistent, and strictly Rule 5 compliant.
```

---

## Phase 19 — Security Hygiene & Fresh-Clone QA Audit
```text
Read docs/project-plan.md Section 5 and docs/TODO.md.
Execute Phase 19: Perform a ruthless pre-submission audit.

1. Secret & Credential Scan:
   - Search the entire repository and git history for any Stellar secret keys (regex `S[A-Z2-7]{55}`), API keys, or committed `.env` files. Confirm zero leaks.
2. Fresh-Clone Verification:
   - Clone the repository into a clean temporary directory outside the workspace.
   - Follow README.md / AGENTS.md verbatim: install deps, run `cargo test`, `stellar contract build`, `pnpm --filter @landpad/sdk test`, `pnpm --filter web build`, and verify `pnpm demo` starts cleanly.
3. Link & Evidence Audit:
   - Confirm every Contract ID and Stellar Expert transaction hash in README.md and AGENTS.md resolves to a real confirmed transaction on Stellar Testnet.
   - Confirm LICENSE file (MIT or Apache-2.0) is present at repo root.
4. Fix any discrepancy found and check off Phase 19 in docs/TODO.md.

Exit Gate: Clean fresh-clone build/test pass, zero secrets in git, 100% verified live Testnet links.
```

---

## Phase 20 — Final Polish, Demo Walkthrough & DoraHacks Submission
```text
Read docs/project-plan.md Section 5 and docs/TODO.md.
Execute Phase 20: Final Polish & DoraHacks Submission Preparation.

1. Review git status and commit history to ensure clean, readable commits with zero stray scratch or temporary files.
2. Draft the DoraHacks BUIDL submission text (concise problem statement, 2026 Stellar Protocol 26/30 tech summary, live hosted URL, GitHub repo URL, Contract IDs, verified Stellar Expert tx hashes, and 60-second judge verification guide).
3. Draft an optional crisp 90–120 second demo video script walking through:
   - 0:00–0:20: The 0-XLM / missing trustline problem.
   - 0:20–1:00: Live 1-click Hero Demo (`404` 0-XLM wallet -> Land USDC -> 1-tap atomic activation -> live Stellar Expert tx).
   - 1:00–1:30: `W...` Sponsor Tank ($0.00 fee), CCTP Domain 27 hook, and Attack Lab live rejection proofs.
   - 1:30–1:50: `pnpm bench` real Protocol 30 resource numbers & honest limitations.
4. Perform final check of all items in docs/TODO.md and docs/handoff.md before submitting on DoraHacks ahead of the December 29, 2026 deadline.

Exit Gate: Repository is public, live demo is verified, and DoraHacks BUIDL is submitted before the official countdown.
```
