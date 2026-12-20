# Landpad — System Architecture (`architecture.md`)

**Protocol Baseline:** Stellar Protocol 30 ("Bell") Testnet  
**SDKs:** Soroban Rust SDK `30.0.0` (`wasm32v1-none`) · `@stellar/stellar-sdk` `17.4.0` · Stellar CLI `30.0.1` · Node `22.12+`

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Inbound["1. Inbound USDC (Zero Recipient Sig Needed)"]
        EVM["EVM / MetaMask\n(Circle CCTP Domain 27)"] -->|"CctpForwarder Hook\n(6 decimals)"| LPContract
        Direct["Stellar Sender / Exchange\n(7 decimals)"] -->|"land_usdc()"| LPContract
    end

    subgraph OnChain["2. Landpad Core Contract (Soroban Protocol 30)"]
        LPContract["Landpad Contract\nPending Vault + State Machine"]
        Oracles["Multi-Oracle Guard\n(Live Testnet Oracles\n+ CAP-88 ms + Spread)"]
        Pool["XLM Reserve Pool\n(Permissionless LPs)"]
        Tanks["CAP-84 W... Sponsor Tanks\n($0.00 dApp Welcome)"]
        LPContract --- Oracles
        LPContract --- Pool
        LPContract --- Tanks
    end

    subgraph Activation["3. 1-Tap Atomic Claim (0 XLM Recipient)"]
        User["Brand-New 0-XLM Wallet\n(Ephemeral or Varial)"] -->|"Signs 1 Auth Entry"| Relay["Fee-Bump Relay\n(/api/sponsor-tx or OZ Relayer)"]
        Relay -->|"claim_and_activate()"| LPContract
        LPContract -->|"CAP-0073: 2.0/2.5 XLM\nCreate Account + trust()\n+ Net USDC"| User
    end
```

---

## 2. Atomic Claim Sequence (Why 2-Phase Solves `CAP-0073`)

In Protocol 26 (`CAP-0073`), sending `>= 1.0 XLM` to an uninitialized `G...` address creates the account without recipient authorization, **but** calling `usdc_sac.trust(&recipient)` requires `recipient.require_auth()` to prevent trustline spam.

```mermaid
sequenceDiagram
    participant S as Sender / CCTP Forwarder
    participant C as Landpad Contract
    participant O as Live Oracles (x2)
    participant R as Recipient (0 XLM G...)
    participant F as Fee-Bump Relay (/api/sponsor-tx)

    Note over R: Account returns 404 on Horizon (0 XLM, no trustline)
    S->>C: land_usdc(sender, R, 100 USDC, sponsor_id, ttl_ms)
    C->>C: Store PendingLanding (status=Pending, created_at_ms=CAP-88)
    Note over C: Never reverts even though R does not exist!

    R->>F: Sign 1 Soroban auth entry for claim_and_activate(id, Standard)
    F->>C: Submit sponsored tx (sponsor pays ~0.0001 XLM network fee only)
    C->>C: Verify !paused & status == Pending
    alt Sponsor Tank Specified
        C->>C: Deduct 2.0 XLM from W... Sponsor Tank (fee = $0.00)
    else Reserve Pool (Self-Sustaining)
        C->>O: Fetch Reflector (14 dec, s) + RedStone (8 dec, ms) XLM/USD
        C->>C: Verify freshness & spread <= max_spread_bps
        C->>C: Compute median price & fair USDC cost + service_fee_usdc
        C->>C: Verify amount_usdc >= total_usdc_fee & pool_xlm >= 2.0 XLM
        C->>C: Deduct 2.0 XLM from Reserve Pool, credit USDC to Pool
    end
    C->>C: Mark PendingLanding status = Claimed (Checks-Effects-Interactions)
    C->>R: xlm_sac.transfer(contract, R, 2.0 XLM)  [CAP-0073 creates AccountEntry FIRST]
    C->>R: R.require_auth()                       [Verifies Ed25519 sig against live AccountEntry; traps & rolls back XLM if invalid]
    C->>R: usdc_sac.trust(R)                      [CAP-0073 opens USDC trustline]
    C->>R: usdc_sac.transfer(contract, R, net_usdc)
```

---

## 3. Smart Contract Module Design (`contracts/landpad`)

| Module | Responsibility |
| :--- | :--- |
| `src/lib.rs` | Contract entrypoints (`initialize`, `land_usdc`, `on_cctp_receive`, `quote_activation`, `claim_and_activate`, `claim_direct`, `refund_expired`, `deposit_xlm_pool`, `withdraw_lp`, `fund_sponsor_tank`, `update_config` / `update_config_pq`, read-only getters). |
| `src/types.rs` | `DataKey` storage enum, `ArrivalRecipe`, `LandingStatus`, `PendingLanding`, `ActivationQuote`, `ProtocolConfig`, `LpPosition`, `PoolStats`, and deterministic `LandpadError` (`#[contracterror]`). |
| `src/oracle.rs` | SEP-40 / secondary oracle client wrappers, timestamp normalization to milliseconds (`CAP-88`), staleness validation, spread calculation in basis points (`bps`), median price computation, and checked XLM-to-USDC conversion. |
| `src/pq_auth.rs` | Time-boxed Day-4 stretch module for `CAP-87` `ml_dsa_65_verify` domain-separated governance verification with monotonic `governance_nonce` replay protection. |
| `src/test.rs` | Full unit, decimal-scaling, LP accounting, and all 6 adversarial/edge-case tests. |

### Separate Attack Lab Contract (`contracts/mock_oracle`)
- Deployed independently on Stellar Testnet **solely** for the Attack Lab UI and `pnpm bench` fault-injection tests.
- Allows setting arbitrary XLM/USD prices and timestamps (e.g., stale timestamp or `$0.02` spoofed price) to prove live on-chain that Landpad rejects `OracleStale` and `OracleSpreadTooHigh`.
- Never used in the main Hero Demo contract instance (or clearly toggled in an isolated Attack Lab contract instance so the main demo remains 100% live-oracle backed).

---

## 4. Storage Layout & State Machine

### Storage Keys (`DataKey`)
- **Instance Storage** (small global config, extended TTL on writes):
  - `Config` → `ProtocolConfig`
  - `NextLandingId` → `u64`
  - `TotalPoolXlm` → `i128`
  - `TotalPoolUsdc` → `i128`
  - `TotalLpShares` → `i128`
- **Persistent Storage** (per-entity records, TTL bumped on access):
  - `Landing(u64)` → `PendingLanding`
  - `LpShares(Address)` → `i128`
  - `SponsorTankXlm(u64)` → `i128`

### Landing State Machine
```text
[Created via land_usdc / on_cctp_receive]
                │
                ▼
            Pending
         /     |      \
        /      |       \
claim_and_   claim_    refund_expired
activate()  direct()   (now_ms > expires_at_ms)
    │          │            │
    ▼          ▼            ▼
 Claimed    Claimed      Refunded
 (terminal) (terminal)   (terminal)
```
Every terminal transition sets `status` before external token transfers or strictly checks `status == LandingStatus::Pending` first to eliminate replay and reentrancy risks.

---

## 5. Mathematical & Precision Specifications

### 5.1 CCTP 6-to-7 Decimal Scaling
```text
amount_stellar_7 = amount_cctp_6.checked_mul(10)
```
- Reject if `amount_cctp_6 <= 0` or overflow occurs (`ArithmeticOverflow`).

### 5.2 Multi-Oracle Median & Spread Guard
Given two oracle prices $p_1, p_2 > 0$ (normalized to `10^7` fixed-point USD per 1 XLM) and timestamps $t_1, t_2$ (normalized to milliseconds):
1. **Freshness (`CAP-88`):** Require `now_ms >= t_i` and `now_ms - t_i <= max_oracle_age_ms` for both feeds; else `OracleStale`.
2. **Spread:** Let $p_{\max} = \max(p_1, p_2)$ and $p_{\min} = \min(p_1, p_2)$.
   $$\text{spread\_bps} = \frac{(p_{\max} - p_{\min}) \times 10\,000}{p_{\min}}$$
   Require `spread_bps <= max_oracle_spread_bps`; else `OracleSpreadTooHigh`.
3. **Median Price:** $p_{\text{med}} = (p_1 + p_2) / 2$.
4. **Activation USDC Cost:** For `xlm_needed` (in stroops, `20_000_000` for `Standard`, `25_000_000` for `MultiAsset`):
   $$\text{xlm\_cost\_usdc} = \left\lceil \frac{\text{xlm\_needed} \times p_{\text{med}}}{10^7} \right\rceil$$
   $$\text{total\_fee\_usdc} = \text{xlm\_cost\_usdc} + \text{service\_fee\_usdc}$$
   (Rounding up protects the XLM Reserve Pool from 1-stroop dust extraction.)

### 5.3 Reserve Pool LP Share Accounting
- **Initial Deposit:** `shares_minted = amount_xlm`.
- **Subsequent Deposit:** Compute pool value or mint shares proportionally to existing `TotalLpShares` vs. `TotalPoolXlm` (when `TotalPoolXlm > 0`, `shares = amount_xlm * TotalLpShares / TotalPoolXlm`; if pool XLM was fully converted to USDC, distribute existing USDC or track epoch—keep clean & tested in `test.rs`).
- **Withdrawal (`withdraw_lp`):**
  - `xlm_out = lp_shares * TotalPoolXlm / TotalLpShares`
  - `usdc_out = lp_shares * TotalPoolUsdc / TotalLpShares`
  - Burn `lp_shares`, decrement `TotalLpShares`, `TotalPoolXlm`, `TotalPoolUsdc`, and transfer both `xlm_out` and `usdc_out` to `lp`.

---

## 6. TypeScript SDK (`packages/sdk`) & Web Architecture (`apps/web`)

### SDK Modules (`@landpad/sdk`)
- `client.ts`: Typed wrappers for `landUsdc`, `quoteActivation`, `claimAndActivate`, `claimDirect`, `refundExpired`, `depositXlmPool`, `withdrawLp`, `fundSponsorTank`, plus Horizon/RPC helper `isAccountActiveWithUsdc(address)` for automatic `claim_direct` vs `claim_and_activate` routing.
- `muxed.ts`: Protocol 30 `CAP-84` `W...` muxed contract address encoder/decoder mapping `(contractId, sponsorId: bigint) <-> W...`.
- `cctp.ts`: Circle `CctpForwarder` (Domain `27`) hook data builder & inspector.
- `pq.ts`: Optional FIPS 204 `ML-DSA-65` keygen and domain-separated signer (using `@noble/post-quantum` if Day-4 stretch is enabled).

### Web Control Room (`apps/web` — Next.js App Router)
- **API Route `/api/sponsor-tx` (Server-Side Only):**
  - Accepts a signed inner Soroban transaction (or auth entry) from the browser.
  - **Strict Security Allowlist:** Decodes the XDR, verifies the operation invokes ONLY the deployed Testnet `landpad` contract (`claim_and_activate` or `claim_direct`), verifies Testnet network passphrase, enforces basic rate limiting, wraps it in a `FeeBumpTransaction` signed by `SPONSOR_SECRET_KEY` (or forwards to OpenZeppelin Relayer Channels), submits to Soroban RPC, and returns the live tx hash.
- **API Route `/api/demo-land` (Server-Side Only):**
  - For the 1-click judge demo: uses a funded Testnet demo sender account (`DEMO_SENDER_SECRET_KEY`) to execute a real `land_usdc` tx to the judge's freshly generated `0 XLM` `G...` address so judges don't need to acquire Testnet USDC manually.
- **Frontend Views:**
  1. **Hero 1-Click Demo:** Ephemeral 0-XLM wallet generator + optional **Stellar Wallets Kit** (**Varial** / Freighter) connect + live Horizon `404` status check → Land USDC → 1-Tap Atomic Activate → Live Before/After balances + Stellar Expert links.
  2. **Arrival Recipes:** Toggle `Standard` (`2.0 XLM`), `MultiAsset` (`2.5 XLM`, USDC + EURC), and `SponsorTank` (`$0.00` fee via `W...`).
  3. **CCTP Bridge Panel:** Real Circle Domain 27 `CctpForwarder` hook builder & Testnet contract links.
  4. **Attack Lab:** 1-click live Testnet execution of all 6 adversarial/edge-case tests (clearly badged where `mock_oracle` is used).
  5. **Reserve Pool & Governance:** Live LP pool balances, `W...` Sponsor Tank inspector, and admin/PQ governance status.

---

## 7. Security Model & Threat Mitigations

| Threat | Mitigation |
| :--- | :--- |
| **Unauthorized Claim / Replay** | `recipient.require_auth()` enforced on-chain; `status` checked == `Pending` and flipped to `Claimed`. |
| **Oracle Manipulation / Stale Price** | Dual-feed median + `CAP-88` ms freshness bound + `max_oracle_spread_bps` cap. |
| **Dust / Negative / Overflow Math** | Strict `> 0` checks, `InsufficientForActivation` guard, and checked `i128` arithmetic everywhere. |
| **Relayer Drainage on Hosted Demo** | `/api/sponsor-tx` inspects XDR and rejects any transaction not targeting `landpad` Testnet `claim_*` entrypoints; rate-limited; Testnet-only keypair. |
| **Empty Pool / Empty Tank Lockout** | Deterministic revert without mutating `PendingLanding`; funds always recoverable via `claim_direct` or `refund_expired`. |
| **Silent Admin Fee Hike** | Hard `max_service_fee_usdc` ceiling + monotonic nonce (and optional `CAP-87` `ML-DSA-65` signature verification). |
