# ============================================================
# MYLENA - setup automatico
# Uso:
#   .\setup.ps1 -SupabaseUrl "https://xxxx.supabase.co" -AnonKey "eyJ..." -AppUrl "https://mylena.com"
# Opcional:
#   -ProjectRef "xxxx" -Deploy      (faz link + secrets + deploy das functions)
# ============================================================

[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $SupabaseUrl,
  [Parameter(Mandatory = $true)] [string] $AnonKey,
  [string] $AppUrl = "http://localhost:7777/Site",
  [string] $ProjectRef = "",
  [switch] $Deploy
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Step($msg) { Write-Host "`n>> $msg" -ForegroundColor Magenta }
function Write-Ok($msg)   { Write-Host "   ok  $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "   !!  $msg" -ForegroundColor Yellow }

# ---------- valida ----------
if ($SupabaseUrl -notmatch '^https://[a-z0-9]+\.supabase\.co/?$') {
  Write-Warn "SupabaseUrl fora do padrao (https://xxxx.supabase.co). Seguindo mesmo assim."
}
if ($AppUrl.EndsWith('/')) { $AppUrl = $AppUrl.TrimEnd('/') }
$SupabaseUrl = $SupabaseUrl.TrimEnd('/')

# ---------- 1. js/config.js ----------
Write-Step "Escrevendo js/config.js"
$configPath = Join-Path $root "js/config.js"
$stamp = Get-Date -Format 'yyyy-MM-dd HH:mm'
$config = @"
/* ============================================================
   MYLENA - configuracao do Supabase
   Gerado por setup.ps1 em $stamp
   ============================================================ */
window.MYLENA_CONFIG = {
  SUPABASE_URL: '$SupabaseUrl',
  SUPABASE_ANON_KEY: '$AnonKey',
  FUNCTIONS_BASE: ''
};
"@
[System.IO.File]::WriteAllText($configPath, $config, $utf8)
Write-Ok $configPath

# ---------- 2. .env ----------
Write-Step "Ajustando .env"
$envPath = Join-Path $root ".env"
$envText = if (Test-Path $envPath) { [System.IO.File]::ReadAllText($envPath) } else { "" }

if ($envText -match '(?m)^APP_URL=') {
  $envText = [regex]::Replace($envText, '(?m)^APP_URL=.*$', "APP_URL=$AppUrl")
} else {
  $envText += "`nAPP_URL=$AppUrl`n"
}
[System.IO.File]::WriteAllText($envPath, $envText, $utf8)
Write-Ok "APP_URL=$AppUrl"

# ---------- 3. cache-bust ----------
Write-Step "Atualizando cache-bust"
$indexPath = Join-Path $root "index.html"
if (Test-Path $indexPath) {
  $html = [System.IO.File]::ReadAllText($indexPath)
  $html = [regex]::Replace($html, 'js/config\.js(\?v=\d+)?', 'js/config.js?v=2')
  [System.IO.File]::WriteAllText($indexPath, $html, $utf8)
  Write-Ok "index.html"
}

# ---------- 4. deploy (opcional) ----------
if ($Deploy) {
  Write-Step "Verificando Supabase CLI"
  if (-not (Get-Command supabase -ErrorAction SilentlyContinue)) {
    throw "Supabase CLI nao encontrado. Instale: npm i -g supabase"
  }

  if (-not $ProjectRef) {
    if ($SupabaseUrl -match '^https://([a-z0-9]+)\.supabase\.co$') { $ProjectRef = $Matches[1] }
    else { throw "Nao consegui extrair o ProjectRef. Passe -ProjectRef." }
  }

  Push-Location $root
  try {
    Write-Step "supabase link"
    supabase link --project-ref $ProjectRef

    Write-Step "supabase secrets set"
    supabase secrets set --env-file .env

    Write-Step "deploy functions"
    supabase functions deploy nexus-checkout
    supabase functions deploy nexus-status
    supabase functions deploy nexus-webhook --no-verify-jwt

    Write-Ok "deploy concluido"
  }
  finally { Pop-Location }
} else {
  Write-Host "`nDeploy pulado. Rode com -Deploy -ProjectRef <ref> quando quiser publicar." -ForegroundColor Cyan
}

# ---------- resumo ----------
Write-Host @"

============================================================
 SETUP CONCLUIDO
============================================================
 Supabase : $SupabaseUrl
 Site     : $AppUrl

 Falta so:
 1. Rodar sql/schema.sql e sql/migration_nexus.sql no SQL Editor
 2. Conferir o webhook no painel NexusPag:
    $SupabaseUrl/functions/v1/nexus-webhook
 3. Testar o site:  python -m http.server 7777
    abrir http://127.0.0.1:7777/Site/
============================================================

"@ -ForegroundColor Cyan
