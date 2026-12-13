<#
.SYNOPSIS
  Lance les tests backend de TenderAI contre la base dédiée tenderai_test.

.DESCRIPTION
  Les tests tournent dans un conteneur Linux jetable, construit à partir de l'image
  de l'API (python-magic exige libmagic, qui n'est pas disponible tel quel sous
  Windows).
  - Crée la base tenderai_test (et l'extension pgvector) si elle n'existe pas.
  - Reprend l'environnement du compose et ne remplace QUE le nom de la base
    (tenderai_test) et la base Redis (1). Les secrets restent dans le conteneur :
    rien n'est lu ni affiché côté PowerShell.
  Le garde-fou de tests/conftest.py refuse de toute façon toute autre base.

  Prérequis : la stack est démarrée (dans backend/infra : docker compose up -d).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File backend\services\api-gateway\scripts\run-tests.ps1
  powershell -ExecutionPolicy Bypass -File backend\services\api-gateway\scripts\run-tests.ps1 -q tests/unit
#>
$ErrorActionPreference = 'Stop'

$serviceDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$infraDir = Join-Path $serviceDir '..\..\infra'

# 1. Base de test : créée une seule fois, avec l'extension vector utilisée par les modèles.
$exists = docker exec tenderai-postgres psql -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'tenderai_test'"
if ($LASTEXITCODE -ne 0) { throw "Conteneur tenderai-postgres injoignable : démarrez la stack (docker compose up -d)." }
if ("$exists".Trim() -ne '1') {
    docker exec tenderai-postgres psql -U postgres -c "CREATE DATABASE tenderai_test" | Out-Null
    Write-Host "Base tenderai_test créée."
}
docker exec tenderai-postgres psql -U postgres -d tenderai_test -c "CREATE EXTENSION IF NOT EXISTS vector" | Out-Null

# 2. Pytest dans un conteneur jetable (supprimé à la fin, --rm).
$pytestArgs = ($args | ForEach-Object { "'" + ($_ -replace "'", "'\''") + "'" }) -join ' '
$inner = @(
    'set -e',
    # Uniquement des guillemets simples ici : Windows PowerShell 5.1 supprime les
    # guillemets doubles des arguments passés aux programmes natifs (docker).
    'export DATABASE_URL=${DATABASE_URL%/*}/tenderai_test',
    'export REDIS_URL=${REDIS_URL%/*}/1',
    'export APP_ENV=test',
    'export ED25519_KEY_PATH=/tmp/tenderai-test-keys',
    'pip install --quiet --disable-pip-version-check ''pytest>=8,<9'' ''pytest-asyncio>=0.23,<0.24''',
    "python -m pytest -p no:cacheprovider $pytestArgs"
) -join ' && '

Push-Location $infraDir
try {
    docker compose run --rm --no-deps api-gateway sh -c $inner
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $code
