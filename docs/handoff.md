# Landpad — Developer & Agent Handoff Guide (`handoff.md`)

> **Purpose:** Enables any developer or AI coding agent to pick up **Landpad** mid-build with zero context loss, zero duplicated work, and zero rule violations.

---

## 1. Mandatory Reading Order Before Touching Code

Read these files in this exact order before making any edit:
1. `docs/SKILL.md` — Toolchain baseline, 2026 Stellar Protocol 30 resources, non-negotiable engineering rules, and Rule 5 compliance.
2. `docs/memory.md` — Locked ADRs, verified Testnet Contract IDs, live tx hashes, and current phase snapshot.
3. `docs/architecture.md` — Contract state machine, math formulas, storage keys, SDK & `/api/sponsor-tx` design.
4. `docs/TODO.md` — Exact checked/unchecked task status.
5. `docs/20-phase-prompts.md` — Copy-paste sequential execution prompts for the next unchecked phase.

---

## 2. Current Handoff Snapshot

- **Workspace Root:** `c:\Users\USER\Downloads\Landpad`
- **Target Network:** Stellar Protocol 30 ("Bell") **Testnet** (`Test SDF Network ; September 2015`)
- **Current Phase:** **Phase 17 Complete** (`npm run bench` live Testnet benchmarks + 6/6 live adversarial checks verified and saved to `bench/results.json`). Ready to begin **Phase 18: Documentation Suite (`README.md`, `AGENTS.md`, `LIMITATIONS.md`)**.
- **Code Written So Far:**
  - `contracts/landpad` (18 exported functions, 27,148 bytes optimized, 13/13 Rust unit + adversarial tests passing) + `contracts/mock_oracle` (Attack Lab ONLY).
  - `scripts/deploy-testnet.ps1` (reads user `.env` secrets, never generates/overwrites secrets), `scripts/seed-testnet.ts`, `scripts/verify-live-testnet.ts` (all 4 live atomic Testnet flows verified).
  - `packages/sdk` (`@landpad/sdk`: `types.ts`, `muxed.ts` CAP-84 `W...`, `cctp.ts` Domain 27, `client.ts` `LandpadClient` — strict TS build passing).
- **Remaining Open Check:** None — all Phase 1 & Phase 2 protocol/SDK checks resolved.

---

## 3. Environment & Toolchain Setup (Windows / PowerShell 5.1)

- **Shell Note:** On Windows PowerShell 5.1, chain commands with `;` (not `&&`) and inspect `$LASTEXITCODE`.
- **Verified Local Tools (Dec 19, 2026):**
  - `stellar` CLI `30.0.1` (`C:\Users\USER\.cargo\bin\stellar.exe`)
  - `rustc` / `cargo` `1.100.1` (`stable-x86_64-pc-windows-gnu`, `rustup 1.29.4`, target `wasm32v1-none` installed)
  - `node` `v24.21.0` (`npm 12.2.2`)
  - `pnpm` `12.30.1`
  - `git` `2.52.0.windows.1`
- **Environment Variables (`.env.example` template — NEVER commit real `.env`):**
  ```env
  NEXT_PUBLIC_STELLAR_NETWORK=TESTNET
  NEXT_PUBLIC_STELLAR_RPC_URL=https://soroban-testnet.stellar.org
  NEXT_PUBLIC_STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
  NEXT_PUBLIC_LANDPAD_CONTRACT_ID=CDQFELD3GYTEI3723BEIKQAVBE6HCBU24D3UFZFJJRXFZ5M3DNL25ZXC
  NEXT_PUBLIC_LANDPAD_ATTACK_LAB_CONTRACT_ID=CCZY3QCTXXXPMTWHIX52CF6ENBFQJJZ5QFN5LGWW4ZIMDC56SPVTAZX4
  NEXT_PUBLIC_REFLECTOR_ORACLE_ID=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63
  NEXT_PUBLIC_REDSTONE_ORACLE_ID=CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3
  NEXT_PUBLIC_MOCK_ORACLE_PRIMARY_ID=CAF5HMZD6YRYQ6TV5ZBIB4E7EXSPASEKJQ5ALIKFQ4AQDGDKMPRHCTG6
  NEXT_PUBLIC_MOCK_ORACLE_SECONDARY_ID=CD4G2E2W2WNNTEZIGOCY4T6NX6D5JAHPV6PS736K5XLG4ZEIWYNEQ5PW
  NEXT_PUBLIC_USDC_SAC_ID=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
  NEXT_PUBLIC_EURC_SAC_ID=CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ
  NEXT_PUBLIC_XLM_SAC_ID=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
  # Server-side Testnet-only keys (user-provided, NEVER committed or prefixed with NEXT_PUBLIC_)
  ADMIN_SECRET_KEY=
  SPONSOR_SECRET_KEY=
  DEMO_SENDER_SECRET_KEY=
  ```

---

## 4. Standard Commands (Once Scaffolded)

| Command | What It Does |
| :--- | :--- |
| `cargo test` | Runs all Rust unit, decimal-scaling, LP math, and 6 adversarial tests. |
| `stellar contract build` | Compiles `landpad` and `mock_oracle` contracts to `wasm32v1-none`. |
| `pwsh ./scripts/deploy-testnet.ps1` | Builds and deploys live-oracle `landpad` + Attack Lab `mock_oracle` contracts to Stellar Protocol 30 Testnet. |
| `node scripts/seed-testnet.ts` | Seeds Reserve Pool XLM, Sponsor Tank #1 (`W...`), verifies live dual-oracle quote, and opens Demo Sender USDC trustline. |
| `node scripts/verify-live-testnet.ts` | Executes all 4 live Protocol 30 Testnet atomic flows (`Standard`, `MultiAsset`, `SponsorTank $0.00`, `claim_direct`). |
| `pnpm demo` | Launches the Landpad Control Room web UI (`apps/web`). |
| `pnpm bench` | Runs live Testnet verification, all 6 attack tests, and Soroban CPU/memory/fee benchmarks. |

---

## 5. Handoff Protocol (Rules for Ending Every Session)

Before handing off or pausing work at the end of any phase:
1. **Leave the repo green:** Never hand off with broken `cargo test` or TypeScript build errors unless explicitly logged under "Known Blockers" below.
2. **Update `docs/memory.md`:** Record every newly deployed Contract ID, verified Stellar Expert tx hash, and any API quirk discovered.
3. **Update `docs/TODO.md`:** Check off ONLY items verified by actual terminal/Testnet output.
4. **Secret Hygiene Check:** Confirm no `S...` Stellar secret keys or `.env` files are staged or committed.
5. **Rule 5 Check:** Confirm `AGENTS.md` remains 100% factual, technical, and neutral.

---

## 6. Known Blockers / Active Notes

- *None — Phase 2 complete, ready to start Phase 3.*
