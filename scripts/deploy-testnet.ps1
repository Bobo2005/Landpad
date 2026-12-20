# Landpad — Automated Stellar Protocol 30 ("Bell") Testnet Deployment Script
# Reads user-provided ADMIN_SECRET_KEY / SPONSOR_SECRET_KEY / DEMO_SENDER_SECRET_KEY from .env
# NEVER generates keys or overwrites user secrets — only updates the 4 deployed Contract ID lines.

$ErrorActionPreference = "Stop"
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"

$Network = "testnet"
$EnvPath = ".env"
if (-not (Test-Path $EnvPath)) {
    throw ".env not found. Copy .env.example to .env and add your own Testnet secret keys first."
}

# Parse .env into hashtable without echoing secrets
$EnvMap = @{}
foreach ($line in Get-Content $EnvPath) {
    $t = $line.Trim()
    if ([string]::IsNullOrWhiteSpace($t) -or $t.StartsWith("#")) { continue }
    $idx = $t.IndexOf("=")
    if ($idx -gt 0) {
        $k = $t.Substring(0, $idx).Trim()
        $v = $t.Substring($idx + 1).Trim()
        $EnvMap[$k] = $v
    }
}

$AdminSecret = $EnvMap["ADMIN_SECRET_KEY"]
$SponsorSecret = $EnvMap["SPONSOR_SECRET_KEY"]
$SenderSecret = $EnvMap["DEMO_SENDER_SECRET_KEY"]
if ([string]::IsNullOrWhiteSpace($AdminSecret) -or -not $AdminSecret.StartsWith("S")) {
    throw "ADMIN_SECRET_KEY is missing or invalid in .env"
}

$XlmSac = $EnvMap["NEXT_PUBLIC_XLM_SAC_ID"]
$UsdcSac = $EnvMap["NEXT_PUBLIC_USDC_SAC_ID"]
$EurcSac = $EnvMap["NEXT_PUBLIC_EURC_SAC_ID"]
$ReflectorOracle = $EnvMap["NEXT_PUBLIC_REFLECTOR_ORACLE_ID"]
$RedStoneOracle = $EnvMap["NEXT_PUBLIC_REDSTONE_ORACLE_ID"]
$CctpForwarder = $EnvMap["NEXT_PUBLIC_CCTP_FORWARDER_ID"]

# Derive public G... addresses locally from .env secrets (never logs secrets)
$PubJson = & node -e "const { Keypair } = require('@stellar/stellar-sdk'); const fs = require('fs'); const env = {}; for (const l of fs.readFileSync('.env','utf8').split(/\r?\n/)) { const t=l.trim(); if(!t||t.startsWith('#')) continue; const i=t.indexOf('='); if(i>0) env[t.slice(0,i).trim()]=t.slice(i+1).trim(); } console.log(JSON.stringify({ admin: Keypair.fromSecret(env.ADMIN_SECRET_KEY).publicKey(), sponsor: Keypair.fromSecret(env.SPONSOR_SECRET_KEY).publicKey(), sender: Keypair.fromSecret(env.DEMO_SENDER_SECRET_KEY).publicKey() }));"
if ($LASTEXITCODE -ne 0) { throw "Failed to derive public keys from .env secrets" }
$Pubs = $PubJson | ConvertFrom-Json
$AdminAddr = $Pubs.admin
$SponsorAddr = $Pubs.sponsor
$SenderAddr = $Pubs.sender

Write-Host "=== 1. Using User-Provided Testnet Wallets from .env ==="
Write-Host "Admin:   $AdminAddr"
Write-Host "Sponsor: $SponsorAddr"
Write-Host "Sender:  $SenderAddr"

# Ensure Admin account is funded on Testnet (no-op if already funded)
$env:STELLAR_ACCOUNT = $AdminSecret

Write-Host "`n=== 2. Building Soroban WASM Contracts (wasm32v1-none) ==="
& stellar contract build
if ($LASTEXITCODE -ne 0) { throw "stellar contract build failed" }

$LandpadWasm = "target\wasm32v1-none\release\landpad.wasm"
$MockOracleWasm = "target\wasm32v1-none\release\mock_oracle.wasm"

Write-Host "`n=== 3. Deploying Main Landpad Contract (LIVE Reflector + RedStone Oracles) ==="
$MainLandpadId = (& stellar contract deploy --wasm $LandpadWasm --network $Network).Trim()
if ($LASTEXITCODE -ne 0) { throw "Failed to deploy Main Landpad contract" }
Write-Host "Main Landpad Contract ID: $MainLandpadId"

$MainConfigObj = @{
    admin = $AdminAddr
    usdc_token = $UsdcSac
    eurc_token = $EurcSac
    xlm_token = $XlmSac
    oracle_primary = $ReflectorOracle
    oracle_secondary = $RedStoneOracle
    secondary_is_redstone = $true
    cctp_forwarder = $CctpForwarder
    service_fee_usdc = "1000000"
    max_service_fee_usdc = "5000000"
    max_oracle_age_secs = 86400
    max_oracle_spread_bps = 200
    pq_admin_pubkey = $null
    governance_nonce = 0
    paused = $false
}
$MainConfigPath = "$env:TEMP\landpad-main-config.json"
$MainConfigObj | ConvertTo-Json -Compress | Set-Content -Path $MainConfigPath -Encoding ASCII

Write-Host "Initializing Main Landpad contract..."
& stellar contract invoke --id $MainLandpadId --network $Network -- initialize --config-file-path $MainConfigPath
if ($LASTEXITCODE -ne 0) { throw "Failed to initialize Main Landpad contract" }

Write-Host "`n=== 4. Deploying Attack Lab mock_oracle Contracts (ATTACK LAB ONLY) ==="
$MockOracle1Id = (& stellar contract deploy --wasm $MockOracleWasm --network $Network).Trim()
if ($LASTEXITCODE -ne 0) { throw "Failed to deploy Mock Oracle 1" }
$MockOracle2Id = (& stellar contract deploy --wasm $MockOracleWasm --network $Network).Trim()
if ($LASTEXITCODE -ne 0) { throw "Failed to deploy Mock Oracle 2" }
Write-Host "Mock Oracle 1 (Attack Lab): $MockOracle1Id"
Write-Host "Mock Oracle 2 (Attack Lab): $MockOracle2Id"

$NowSec = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
& stellar contract invoke --id $MockOracle1Id --network $Network -- initialize --admin $AdminAddr --decimals 14 --initial_price 12000000000000 --initial_timestamp $NowSec
if ($LASTEXITCODE -ne 0) { throw "Failed to initialize Mock Oracle 1" }
& stellar contract invoke --id $MockOracle2Id --network $Network -- initialize --admin $AdminAddr --decimals 14 --initial_price 12000000000000 --initial_timestamp $NowSec
if ($LASTEXITCODE -ne 0) { throw "Failed to initialize Mock Oracle 2" }

Write-Host "`n=== 5. Deploying Isolated Attack Lab Landpad Contract ==="
$AttackLabLandpadId = (& stellar contract deploy --wasm $LandpadWasm --network $Network).Trim()
if ($LASTEXITCODE -ne 0) { throw "Failed to deploy Attack Lab Landpad contract" }
Write-Host "Attack Lab Landpad Contract ID: $AttackLabLandpadId"

$AttackConfigObj = @{
    admin = $AdminAddr
    usdc_token = $UsdcSac
    eurc_token = $EurcSac
    xlm_token = $XlmSac
    oracle_primary = $MockOracle1Id
    oracle_secondary = $MockOracle2Id
    secondary_is_redstone = $false
    cctp_forwarder = $CctpForwarder
    service_fee_usdc = "1000000"
    max_service_fee_usdc = "5000000"
    max_oracle_age_secs = 60
    max_oracle_spread_bps = 200
    pq_admin_pubkey = $null
    governance_nonce = 0
    paused = $false
}
$AttackConfigPath = "$env:TEMP\landpad-attack-config.json"
$AttackConfigObj | ConvertTo-Json -Compress | Set-Content -Path $AttackConfigPath -Encoding ASCII

& stellar contract invoke --id $AttackLabLandpadId --network $Network -- initialize --config-file-path $AttackConfigPath
if ($LASTEXITCODE -ne 0) { throw "Failed to initialize Attack Lab Landpad contract" }

# Clear env var after use
Remove-Item Env:\STELLAR_ACCOUNT -ErrorAction SilentlyContinue

Write-Host "`n=== 6. Updating ONLY the 4 Deployed Contract IDs in .env (Secrets Untouched) ==="
$Updates = @{
    "NEXT_PUBLIC_LANDPAD_CONTRACT_ID" = $MainLandpadId
    "NEXT_PUBLIC_LANDPAD_ATTACK_LAB_CONTRACT_ID" = $AttackLabLandpadId
    "NEXT_PUBLIC_MOCK_ORACLE_PRIMARY_ID" = $MockOracle1Id
    "NEXT_PUBLIC_MOCK_ORACLE_SECONDARY_ID" = $MockOracle2Id
}
$Lines = Get-Content $EnvPath
$NewLines = foreach ($line in $Lines) {
    $replaced = $false
    foreach ($key in $Updates.Keys) {
        if ($line -match "^\s*$key=") {
            "$key=$($Updates[$key])"
            $replaced = $true
            break
        }
    }
    if (-not $replaced) { $line }
}
Set-Content -Path $EnvPath -Value $NewLines -Encoding UTF8

Write-Host "`n✅ Deployment Complete under YOUR Admin Wallet ($AdminAddr):"
Write-Host "  MAIN LANDPAD:       $MainLandpadId"
Write-Host "  ATTACK LAB LANDPAD: $AttackLabLandpadId"
Write-Host "  MOCK ORACLE 1:      $MockOracle1Id"
Write-Host "  MOCK ORACLE 2:      $MockOracle2Id"
Write-Host "  DEMO SENDER ADDR:   $SenderAddr"
