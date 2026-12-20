# Landpad — Master Task Checklist (`TODO.md`)

> Track execution across all 20 phases. Check off items only after verifying with actual build/test/Testnet output.

---

## Phase 1–2: Smoke Check & Monorepo Foundation
- [x] Verify installed toolchain: `stellar --version` (`30.0.1`), `rustc --version`, `rustup target list --installed` (`wasm32v1-none`), `node -v` (`22.12+`), `pnpm -v`.
- [x] Verify live Stellar Protocol 30 Testnet endpoints (`soroban-testnet.stellar.org`, `horizon-testnet.stellar.org`).
- [x] Verify live Testnet asset SAC IDs & flags: Native XLM, Circle Testnet USDC, and Testnet EURC.
- [x] Verify 2 live Testnet oracle contract addresses (Reflector SEP-40 + secondary feed from official Stellar oracle providers docs) and confirm their live response format & timestamps.
- [x] Run minimal `soroban-sdk 30.0.0` smoke compile confirming `CAP-0073` SAC `trust()`, `CAP-88` ms timestamp, `CAP-84` muxed address, and (stretch) `CAP-87` `ml_dsa_65_verify` signatures.
- [x] Record all verified addresses in `docs/memory.md`.
- [x] Initialize root `package.json`, `pnpm-workspace.yaml`, `Cargo.toml` workspace, `.gitignore`, and `.env.example` in `c:\Users\USER\Downloads\Landpad`.
- [x] Scaffold `contracts/landpad`, `contracts/mock_oracle`, `packages/sdk`, `apps/web`, `bench/`, and `scripts/`.

## Phase 3–6: Core Soroban Smart Contracts (`contracts/landpad` & `contracts/mock_oracle`)
- [x] Implement `contracts/landpad/src/types.rs`: `DataKey`, `ArrivalRecipe`, `LandingStatus`, `PendingLanding`, `ActivationQuote`, `ProtocolConfig`, `PoolStats`, and all 14 `LandpadError` variants.
- [x] Implement `initialize(config)` with one-time guard and hard fee-ceiling validation.
- [x] Implement `land_usdc(sender, recipient, amount_usdc, sponsor_id, ttl_ms) -> u64` with `CAP-88` millisecond timestamping.
- [x] Implement `on_cctp_receive(recipient, amount_6dec, sponsor_id) -> u64` with checked `scale_cctp_to_stellar()` (`* 10`) helper and minimum validation.
- [x] Implement `refund_expired(landing_id)` enforcing `now_ms > expires_at_ms` and sender auth.
- [x] Implement `claim_direct(landing_id)` delivering 100% of USDC (`$0.00` fee) to already-active recipients.
- [x] Implement `claim_and_activate(landing_id, recipe)` executing atomic `CAP-0073` account creation (`2.0 XLM` `Standard` / `2.5 XLM` `MultiAsset`), `usdc_sac.trust(&recipient)` (and `eurc_sac.trust(&recipient)`), fee deduction (or `$0.00` via Sponsor Tank), and net USDC transfer.
- [x] Implement `deposit_xlm_pool(lp, amount_xlm)` and `withdraw_lp(lp)` with checked LP share math.
- [x] Implement `fund_sponsor_tank(sponsor, sponsor_id, amount_xlm)` and read-only getters (`get_landing`, `get_pool_stats`, `get_sponsor_tank`, `get_config`).
- [x] Implement `contracts/landpad/src/oracle.rs`: dual-feed oracle reader, ms timestamp normalization, `CAP-88` freshness guard, spread guard (`max_oracle_spread_bps`), median price, and `quote_activation(recipe, sponsor_id)`.
- [x] Implement time-boxed Day-4 stretch `contracts/landpad/src/pq_auth.rs` (`CAP-87` `ml_dsa_65_verify` + `governance_nonce`) OR clean fallback to standard Soroban admin auth with hard `max_service_fee_usdc` cap.
- [x] Implement `contracts/mock_oracle` (Attack Lab ONLY) with admin-configurable price and timestamp for safe stale/spoof fault injection.

## Phase 7–8: Rust Unit & Adversarial Tests
- [x] Write unit tests for `Standard`, `MultiAsset`, `SponsorTank`, `claim_direct`, `refund_expired`, LP deposit/withdraw, and `scale_cctp_to_stellar` overflow/precision checks.
- [x] Write all 6 adversarial/edge-case tests in `contracts/landpad/src/test.rs`:
  1. Dust deposit trap (`InsufficientForActivation` + sender still able to refund).
  2. Already-active account (`claim_direct`, `$0.00` fee, 100% USDC delivered).
  3. Single-oracle spoof (`OracleSpreadTooHigh`) & stale feed (`OracleStale`).
  4. Empty XLM Reserve Pool fallback (`InsufficientXlmPool`, funds never locked).
  5. Unauthorized claim & replay attack (Soroban auth rejection / `NotPending`).
  6. Unauthorized fee hike / invalid PQ signature (`InvalidPqSignature` / `FeeExceedsCap`).
- [x] Verify `cargo test` passes 100% with zero warnings.
- [x] Verify `stellar contract build` outputs optimized `wasm32v1-none` WASM binaries.

## Phase 9–10: Live Protocol 30 Testnet Deployment & Verification
- [x] Write `scripts/deploy-testnet.ps1` to build and deploy:
  - Main `landpad` contract (wired to **live Testnet oracles**).
  - Attack Lab `mock_oracle` (x2) + isolated Attack Lab `landpad` instance.
- [x] Write `scripts/seed-testnet.ts` to fund demo accounts via Friendbot, seed the XLM Reserve Pool, fund Sponsor Tank #1 (`W...`), and provision Testnet demo USDC.
- [x] Execute a live Testnet end-to-end proof: generate a brand-new `G...` wallet (confirm `404` on Horizon) → `land_usdc` → fee-sponsored `claim_and_activate` → confirm account exists, USDC trustline open, `0.5 XLM` gas + net USDC received in 1 tx.
- [x] Record all deployed Contract IDs and verified Stellar Expert tx hashes in `docs/memory.md`.

## Phase 11–12: TypeScript SDK (`packages/sdk`)
- [x] Implement `packages/sdk/src/client.ts` on `@stellar/stellar-sdk 17.4.0` (all contract methods + `isAccountActiveWithUsdc()` Horizon auto-detector).
- [x] Implement `packages/sdk/src/muxed.ts` (`CAP-84` `W...` Sponsor Tank address encoder/decoder).
- [x] Implement `packages/sdk/src/cctp.ts` (Circle `CctpForwarder` Domain 27 hook payload builder & decoder).
- [ ] Implement `packages/sdk/src/pq.ts` (if `ML-DSA-65` stretch is active).
- [x] Add SDK unit tests and confirm `pnpm --filter @landpad/sdk build` + `test` pass.

## Phase 13–16: Landpad Control Room UI (`apps/web`) & Hosted Deployment
- [x] Scaffold Next.js App Router app in `apps/web` with clean, modern dark/fintech styling.
- [x] Implement `/api/sponsor-tx` (strict XDR allowlist for Testnet `landpad` `claim_*` calls only + rate limiting + Testnet sponsor keypair from env).
- [x] Implement `/api/demo-land` (Testnet demo sender route to fund a judge's ephemeral `0 XLM` wallet via `land_usdc` in 1 click).
- [x] Build **Hero 1-Click Demo**: Generate 0-XLM wallet (live `404` badge) OR connect **Varial** via **Stellar Wallets Kit** → Land USDC → 1-Tap Atomic Activate → Live before/after balances + clickable Stellar Expert links.
- [x] Build **Arrival Recipes** selector (`Standard`, `MultiAsset`, `SponsorTank $0.00`).
- [x] Build **CCTP Bridge Panel** (live Domain 27 hook inspector + official Circle Testnet contract links).
- [x] Build **Attack Lab** tab (1-click execution of all 6 live Testnet tests with clear `mock_oracle` badge on oracle fault tests).
- [x] Build **Reserve Pool & Governance** tab (live LP stats, `W...` Sponsor Tank display, admin/PQ console).
- [x] Wire root `pnpm demo` script and verify locally.
- [x] Deploy hosted live demo (Vercel) with Testnet server env vars and verify end-to-end in an incognito browser (`https://uselandpad.vercel.app`).

## Phase 17–20: Benchmarks, Docs, Fresh-Clone QA & Submission
- [x] Implement `bench/run-bench.ts` (`pnpm bench`) measuring real Testnet CPU instructions, memory, tx sizes, and fees + running all 6 live adversarial checks and outputting JSON + Markdown table.
- [ ] Write `README.md` (problem, architecture, live demo link, Contract IDs, verified tx hashes, benchmark table, explicit live-oracle vs Attack Lab `mock_oracle` disclosure, 1-command "How to run").
- [ ] Write strictly factual, Rule 5–compliant `AGENTS.md` (setup, env vars, commands, contract IDs, deterministic verification steps — zero hype or scoring hints).
- [ ] Write honest `LIMITATIONS.md` (Testnet-only, unaudited contracts, relayer centralization tradeoff, oracle heartbeat assumptions).
- [ ] Audit repo for secrets (`git status`, grep for `S[A-Z2-7]{55}`), verify `.env.example` only.
- [ ] Perform fresh-clone QA test from scratch (`cargo test`, `pnpm demo`, `pnpm bench`).
- [ ] Record optional 2-min demo walkthrough video and submit BUIDL on DoraHacks before December 29, 2026.
