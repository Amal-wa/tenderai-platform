<#
.SYNOPSIS
  Crée ou complète backend/infra/.env pour la stack Docker de développement TenderAI.

.DESCRIPTION
  - Copie .env.example vers .env si .env n'existe pas encore.
  - Génère chaque variable obligatoire restée vide, avec un générateur aléatoire
    cryptographique (System.Security.Cryptography.RandomNumberGenerator).
  - N'écrase JAMAIS une valeur déjà présente.
  - N'affiche aucun secret : seulement le nom des variables générées ou conservées.
  - La paire Ed25519 est générée avec openssl (fourni avec Git for Windows).

.EXAMPLE
  cd backend\infra
  powershell -ExecutionPolicy Bypass -File .\init-env.ps1
#>
$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$envPath = Join-Path $here '.env'
$examplePath = Join-Path $here '.env.example'

if (-not (Test-Path $envPath)) {
    Copy-Item $examplePath $envPath
    Write-Host ".env créé à partir de .env.example"
}

$script:lines = @(Get-Content $envPath)

function Get-EnvValue([string]$name) {
    foreach ($line in $script:lines) {
        if ($line -match "^$name=(.*)$") { return $Matches[1].Trim() }
    }
    return $null
}

function Test-Missing([string]$name) {
    $value = Get-EnvValue $name
    return ($null -eq $value) -or ($value -eq '') -or ($value -eq '""')
}

function Set-EnvValue([string]$name, [string]$value) {
    $found = $false
    for ($i = 0; $i -lt $script:lines.Count; $i++) {
        if ($script:lines[$i] -match "^$name=") {
            $script:lines[$i] = "$name=$value"
            $found = $true
        }
    }
    if (-not $found) { $script:lines += "$name=$value" }
}

function New-RandomBytes([int]$count) {
    $bytes = New-Object byte[] $count
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ,$bytes
}

function New-HexSecret([int]$byteCount) {
    return ((New-RandomBytes $byteCount) | ForEach-Object { $_.ToString('x2') }) -join ''
}

function New-FernetKey {
    # Clé Fernet : 32 octets aléatoires en base64 url-safe (avec remplissage).
    return [Convert]::ToBase64String((New-RandomBytes 32)).Replace('+', '-').Replace('/', '_')
}

function Find-OpenSsl {
    $cmd = Get-Command openssl -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($candidate in @(
        "$env:ProgramFiles\Git\usr\bin\openssl.exe",
        "$env:ProgramFiles\Git\mingw64\bin\openssl.exe"
    )) {
        if (Test-Path $candidate) { return $candidate }
    }
    throw "openssl introuvable : installez Git for Windows, ou ajoutez openssl au PATH."
}

$generated = @()
$kept = @()

$hexSecrets = @{
    'POSTGRES_PASSWORD'   = 24
    'REDIS_PASSWORD'      = 24
    'MINIO_ROOT_PASSWORD' = 24
    'VAULT_TOKEN'         = 24
    'SCHEDULER_SECRET'    = 32
    'SMTP_PASSWORD'       = 24
}
foreach ($name in $hexSecrets.Keys) {
    if (Test-Missing $name) {
        Set-EnvValue $name (New-HexSecret $hexSecrets[$name])
        $generated += $name
    } else { $kept += $name }
}

if (Test-Missing 'MINIO_ROOT_USER') {
    Set-EnvValue 'MINIO_ROOT_USER' 'tenderai-admin'
    $generated += 'MINIO_ROOT_USER'
} else { $kept += 'MINIO_ROOT_USER' }

if (Test-Missing 'SECRET_ENCRYPTION_KEY') {
    Set-EnvValue 'SECRET_ENCRYPTION_KEY' (New-FernetKey)
    $generated += 'SECRET_ENCRYPTION_KEY'
} else { $kept += 'SECRET_ENCRYPTION_KEY' }

if ((Test-Missing 'ED25519_PRIVATE_KEY') -or (Test-Missing 'ED25519_PUBLIC_KEY')) {
    $openssl = Find-OpenSsl
    $privatePem = & $openssl genpkey -algorithm ed25519
    $publicPem = $privatePem | & $openssl pkey -pubout
    Set-EnvValue 'ED25519_PRIVATE_KEY' ('"' + ($privatePem -join '\n') + '"')
    Set-EnvValue 'ED25519_PUBLIC_KEY' ('"' + ($publicPem -join '\n') + '"')
    Remove-Variable privatePem, publicPem
    $generated += 'ED25519_PRIVATE_KEY', 'ED25519_PUBLIC_KEY'
} else { $kept += 'ED25519_PRIVATE_KEY', 'ED25519_PUBLIC_KEY' }

# Valeurs par défaut NON secrètes de .env.example (ex. SMTP_HOST=mailpit) :
# recopiées seulement si la variable manque dans .env, jamais écrasées.
$defaults = @()
foreach ($line in Get-Content $examplePath) {
    if ($line -match '^([A-Z0-9_]+)=(.+)$') {
        $name = $Matches[1]
        if (Test-Missing $name) {
            Set-EnvValue $name $Matches[2].Trim()
            $defaults += $name
        }
    }
}

Set-Content -Path $envPath -Value $script:lines -Encoding ascii

if ($generated.Count -gt 0) { Write-Host ("Générées : " + ($generated -join ', ')) }
if ($defaults.Count -gt 0) { Write-Host ("Ajoutées depuis .env.example : " + ($defaults -join ', ')) }
if ($kept.Count -gt 0) { Write-Host ("Conservées : " + ($kept -join ', ')) }
Write-Host "backend/infra/.env est prêt. Aucune valeur n'a été affichée."
