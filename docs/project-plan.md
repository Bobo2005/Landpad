# Landpad — Master Project Plan (`project-plan.md`)

**Hackathon:** Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)  
**Build Window:** December 18 – December 29, 2026 (11 Days)  
**Target:** 1st Place Overall (\$3,000)  
**Baseline:** Stellar Protocol 30 ("Bell") Testnet · Stellar CLI `30.0.1` · Soroban Rust SDK `30.0.0` · `@stellar/stellar-sdk` `17.4.0` · Node `22.12+`

---

## 1. Execution Strategy & Critical Path

**Guiding Principle:** *"A sharp, working 'mild' project beats an unfinished moonshot."*  
**Working Product (30 pts)** is the tie-breaker. Therefore, our critical path gets a **real, verified 0-XLM atomic activation live on Stellar Protocol 30 Testnet by Day 6**, leaving Days 7–11 for the TypeScript SDK, Control Room UI, Attack Lab, benchmarks, hosted Vercel deployment, and polish.

```mermaid
flowchart LR
    P1["Day 1\nSmoke Check &\nMonorepo Scaffold"] --> P2["Days 2–4\nCore Contract,\nOracles & Stretch PQ"]
    P2 --> P3["Day 5\nFull Rust & 6\nAdversarial Tests"]
    P3 --> P4["Day 6\nLive Protocol 30\nTestnet Verification"]
    P4 --> P5["Day 7\nTypeScript SDK\n+ CAP-84/CCTP"]
    P5 --> P6["Days 8–9\nControl Room UI,\n/api/sponsor-tx & Vercel"]
    P6 --> P7["Days 10–11\npnpm bench, Docs,\nFresh-Clone QA & Submit"]
```

---

## 2. Detailed Day-by-Day Schedule

| Day | Date | Milestone | Concrete Exit Criteria (Must Be Verified) |
| :---: | :---: | :--- | :--- |
| **1** | Dec 18–19 | **30-Min Protocol 30 Smoke Check + Scaffold** | Verify `stellar 30.0.1`, Rust `wasm32v1-none`, Node `22.12+`, `pnpm`; confirm live Testnet USDC/EURC SAC & Reflector/secondary oracle IDs; verify minimal `CAP-0073` compile; scaffold monorepo (`contracts/`, `packages/sdk/`, `apps/web/`, `bench/`, `scripts/`). |
| **2** | Dec 19 | **Core Contract State Machine & Vault** | Implement `types.rs`, `initialize`, `land_usdc`, `on_cctp_receive` (checked 6→7 decimal scaling), `refund_expired`, `claim_direct`, and storage TTL management. |
| **3** | Dec 20 | **Atomic `CAP-0073` Activation + Pool + `W...` Tanks** | Implement `claim_and_activate` (`Standard` 2.0 XLM & `MultiAsset` 2.5 XLM), `deposit_xlm_pool`, `withdraw_lp`, and `fund_sponsor_tank`. |
| **4** | Dec 21 | **Multi-Oracle Guard (`CAP-88`) + Time-Boxed `ML-DSA-65`** | Implement `oracle.rs` (dual-feed median, ms freshness, spread guard, `quote_activation`). Time-box `pq_auth.rs` (`CAP-87` `ml_dsa_65_verify`) to 4 hours max; if blocked, cleanly retain standard Soroban admin auth with hard `max_service_fee_usdc` cap. |
| **5** | Dec 22 | **Complete Rust Unit & 6-Attack Suite** | `cargo test` passes 100%: happy paths (`Standard`, `MultiAsset`, `SponsorTank`, `claim_direct`, LP deposit/withdraw, `refund_expired`), 6-vs-7 decimal precision, and all 6 adversarial scenarios. |
| **6** | Dec 23 | **Live Protocol 30 Testnet Deployment & Proof** | Deploy `landpad` (live-oracle instance) + Attack Lab `mock_oracle` + Attack Lab `landpad` instance to Testnet via `scripts/deploy-testnet.ps1`; seed XLM pool, Sponsor Tank, and Testnet USDC; record verified Stellar Expert tx hash proving a `404` 0-XLM account becomes active + USDC-funded in 1 atomic tx. |
| **7** | Dec 24 | **TypeScript SDK (`packages/sdk`)** | Build `@landpad/sdk` on `@stellar/stellar-sdk 17.4.0`: `client.ts` (including Horizon auto-detection for `claim_direct` vs `claim_and_activate`), `muxed.ts` (`CAP-84` `W...`), `cctp.ts` (Circle Domain 27 hook builder), optional `pq.ts`. |
| **8** | Dec 25 | **Control Room Backend Relay & Core Hero UI** | Scaffold Next.js `apps/web`; implement secure allowlisted `/api/sponsor-tx` & `/api/demo-land` routes; ship Hero 1-Click Demo (ephemeral 0-XLM wallet + **Stellar Wallets Kit / Varial** + Arrival Recipes + live Stellar Expert links). |
| **9** | Dec 26 | **Attack Lab UI, CCTP Inspector & Vercel Deploy** | Add Attack Lab tab (all 6 live Testnet tests, clearly labeled where `mock_oracle` is used), CCTP Bridge Panel, Reserve Pool & Governance tab; deploy live hosted demo on Vercel and verify in incognito browser. |
| **10** | Dec 27 | **Benchmarks & Documentation** | Implement `bench/run-bench.ts` (`pnpm bench`) capturing live Testnet CPU instructions, memory, tx size, and fees; write `README.md`, strictly neutral Rule 5–compliant `AGENTS.md`, `LIMITATIONS.md`, and `.env.example`. |
| **11** | Dec 28–29 | **Fresh-Clone QA, Polish & Submission** | Clone repo into a clean temp folder, verify `cargo test`, `pnpm demo`, `pnpm bench`, and zero committed secrets; record optional 2-min walkthrough video; submit on DoraHacks ahead of the Dec 29 deadline. |

---

## 3. Risk Register & Contingency Plans

| Risk | Likelihood | Impact | Mitigation / Fallback |
| :--- | :---: | :---: | :--- |
| **`soroban-sdk 30.0.0` API differs slightly from assumptions (`trust()`, `timestamp_ms()`, `ml_dsa_65_verify`)** | Medium | High | Catch on Day 1 during the 30-min Smoke Check using official Stellar Raven MCP / `developers.stellar.org/llms.txt` / local crate docs before writing full contract. |
| **Secondary live Testnet oracle temporarily stale or offline** | Medium | High | Test Reflector + Pyth/RedStone/Chainlink on Day 1; choose the 2 most reliable live Testnet feeds and configure a realistic `max_oracle_age_ms` window matching Testnet heartbeat cadence. |
| **`ML-DSA-65` (`CAP-87`) browser signing or keygen slows Day 4/7** | Medium | Medium | Strictly time-boxed to 4 hours on Day 4. Fallback: standard Soroban admin `require_auth()` + hard `max_service_fee_usdc` cap. Core innovation remains 100% intact. |
| **Hosted `/api/sponsor-tx` drained by bots or spam** | Low | Medium | Testnet-only keypair; strict XDR inspection allowlisting ONLY `landpad` contract `claim_*` calls; per-IP rate limiting; auto-top-up via Friendbot script if needed. |
| **Testnet USDC / EURC issuer flags (allowlist/clawback)** | Medium | Medium | Verify asset flags on Day 1. For Testnet USDC, use Circle's official Testnet USDC; for EURC, verify Circle Testnet EURC or deploy a clean Testnet test EURC SAC if official EURC is allowlisted. |
| **Rule 5 Disqualification from overly promotional `AGENTS.md`** | Low | Critical | Keep `AGENTS.md` 100% dry, neutral, and purely operational (commands, env vars, contract IDs, verification steps). |

---

## 4. Judging Rubric Optimization Matrix

| Rubric Category | Weight | Concrete Evidence Delivered |
| :--- | :---: | :--- |
| **Working Product** *(Tie-breaker)* | **30%** | Hosted Vercel live link + 1-command `pnpm demo` + `pnpm bench` + verified Protocol 30 Testnet Contract IDs + clickable Stellar Expert tx hashes proving `404` (0 XLM) → active + USDC in 1 tx. |
| **Innovation** | **25%** | First self-sustaining Protocol 26 (`CAP-0073`) + Protocol 30 (`CAP-84 W...`, `CAP-88 ms`) + Circle CCTP + Multi-Oracle zero-XLM onboarding & Arrival Recipe protocol on Stellar; avoids every saturated cliché. |
| **Market Fit** | **25%** | Solves Stellar's universal Day-1 onboarding wall for MetaMask EVM users, CCTP bridges, payroll payouts, and dApps sponsoring new users via `W...` Welcome Tanks. |
| **Code Quality** | **20%** | Clean Rust `30.0.0` workspace, typed `@stellar/stellar-sdk 17.4.0` SDK, checked arithmetic, typed error enum, full unit + 6 adversarial tests, reproducible benchmarks, honest `LIMITATIONS.md`, zero secrets. |

---

## 5. Verification & Release Checklist (Before Dec 29 Submission)

- [ ] Public open-source GitHub repository with clean commit history and MIT/Apache-2.0 license.
- [ ] Live Stellar Protocol 30 Testnet Contract IDs + verified Stellar Expert tx hashes in `README.md` and `AGENTS.md`.
- [ ] Live hosted Control Room URL verified in an incognito browser with zero wallet extensions.
- [ ] `cargo test`, `stellar contract build`, `pnpm demo`, and `pnpm bench` all pass from a fresh clone.
- [ ] `README.md` clearly distinguishes live Testnet oracles (main flow) from `mock_oracle` (Attack Lab only).
- [ ] `AGENTS.md` reviewed for strict Rule 5 neutrality.
- [ ] `LIMITATIONS.md` honestly documents Testnet-only status, unaudited contracts, and tradeoffs.
- [ ] Zero private keys or `.env` files in git history (`.env.example` only).
- [ ] DoraHacks BUIDL submitted before the official countdown expires.
