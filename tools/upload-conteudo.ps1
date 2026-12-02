# ============================================================
# MYLENA - subir / verificar conteudo no Supabase Storage
#
# Uso (upload):
#   .\upload-conteudo.ps1 -SupabaseUrl "https://xxxx.supabase.co" -ServiceKey "eyJ..." -Source "C:\caminho\hot2\1" -ProductId "completo"
#
# So verificar o que ja esta no bucket:
#   .\upload-conteudo.ps1 -SupabaseUrl "..." -ServiceKey "..." -Source "..." -ProductId "completo" -Verify
#
# Opcoes:
#   -Bucket privado        (padrao)
#   -DryRun                (so lista o que faria)
#   -Force                 (sobrescreve arquivos existentes)
# ============================================================

[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $SupabaseUrl,
  [Parameter(Mandatory = $true)] [string] $ServiceKey,
  [Parameter(Mandatory = $true)] [string] $Source,
  [string] $ProductId = "completo",
  [string] $Bucket = "privado",
  [switch] $Verify,
  [switch] $DryRun,
  [switch] $Force
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

if (-not (Test-Path -LiteralPath $Source)) { throw "Pasta nao encontrada: $Source" }
$SupabaseUrl = $SupabaseUrl.TrimEnd('/')

function Write-Step($m) { Write-Host "`n>> $m" -ForegroundColor Magenta }
function Write-Ok($m)   { Write-Host "  ok $m" -ForegroundColor Green }
function Write-Err($m)  { Write-Host "  xx $m" -ForegroundColor Red }

# ---------- inventario local ----------
Write-Step "Lendo arquivos locais"
$files = Get-ChildItem -LiteralPath $Source -File -Recurse | Where-Object {
  $_.Extension -match '^\.(mp4|webm|mov|m4v|jpg|jpeg|png|webp|gif|avif)$'
}
if (-not $files) { throw "Nenhum arquivo de midia encontrado em $Source" }

$totalMB = [math]::Round((($files | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Ok ("{0} arquivos, {1} MB" -f $files.Count, $totalMB)

# ---------- http ----------
Add-Type -AssemblyName System.Net.Http
$Http = New-Object System.Net.Http.HttpClient
$Http.Timeout = [TimeSpan]::FromMinutes(30)
$Http.DefaultRequestHeaders.Add("Authorization", "Bearer $ServiceKey")
$Http.DefaultRequestHeaders.Add("apikey", $ServiceKey)

$StorageBase = "$SupabaseUrl/storage/v1"

function Get-RemoteNames {
  $names = New-Object System.Collections.Generic.HashSet[string]
  $offset = 0
  while ($true) {
    $body = @{
      prefix = "$ProductId/"
      limit  = 1000
      offset = $offset
      sortBy = @{ column = "name"; order = "asc" }
    } | ConvertTo-Json -Depth 4

    $content = New-Object System.Net.Http.StringContent($body, [System.Text.Encoding]::UTF8, "application/json")
    $resp = $Http.PostAsync("$StorageBase/object/list/$Bucket", $content).GetAwaiter().GetResult()
    $txt = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if (-not $resp.IsSuccessStatusCode) { throw "Listagem falhou: $($resp.StatusCode) $txt" }

    $arr = @($txt | ConvertFrom-Json)
    if ($arr.Count -eq 0) { break }
    foreach ($o in $arr) { if ($o.name) { [void]$names.Add([string]$o.name) } }
    if ($arr.Count -lt 1000) { break }
    $offset += 1000
  }
  return $names
}

# ---------- modo verificacao ----------
if ($Verify) {
  Write-Step "Verificando bucket $Bucket/$ProductId"
  $remote = Get-RemoteNames
  Write-Ok ("{0} arquivos no bucket" -f $remote.Count)

  $missing = @()
  $present = 0
  $localNames = @($files | ForEach-Object { $_.Name })

  foreach ($n in $localNames) {
    if ($remote.Contains($n)) { $present++ } else { $missing += $n }
  }

  Write-Host ""
  Write-Host "  arquivos locais : $($files.Count)" -ForegroundColor Cyan
  Write-Host "  no bucket       : $present" -ForegroundColor Cyan
  Write-Host "  faltando        : $($missing.Count)" -ForegroundColor Cyan

  if ($missing.Count -gt 0) {
    Write-Host ""
    Write-Host "  arquivos que faltam:" -ForegroundColor Yellow
    $missing | Select-Object -First 20 | ForEach-Object { Write-Host "   - $_" -ForegroundColor Yellow }
    if ($missing.Count -gt 20) { Write-Host "   ... e mais $($missing.Count - 20)" -ForegroundColor Yellow }
  }

  $extras = @($remote | Where-Object { $localNames -notcontains $_ })
  if ($extras.Count -gt 0) {
    Write-Host ""
    Write-Host "  no bucket mas nao na pasta local: $($extras.Count)" -ForegroundColor DarkYellow
  }
  return
}

# ---------- upload ----------
if ($DryRun) {
  Write-Step "DRY RUN - nada sera enviado"
  foreach ($f in $files) {
    Write-Host ("   {0}  ({1} MB)" -f $f.Name, [math]::Round($f.Length/1MB,1))
  }
  return
}

Write-Step "Enviando para $Bucket/$ProductId"
$ok = 0
$skip = 0
$fail = 0
$failed = @()

foreach ($f in $files) {
  $objectPath = "$ProductId/$($f.Name)"
  $url = "$StorageBase/object/$Bucket/" + [uri]::EscapeDataString($objectPath).Replace('%2F', '/')

  $attempts = 0
  $success = $false
  $lastErr = $null

  while ($attempts -lt 3 -and -not $success) {
    $attempts++
    try {
      $stream = [System.IO.File]::OpenRead($f.FullName)
      try {
        $content = New-Object System.Net.Http.StreamContent($stream)

        $mime = "application/octet-stream"
        switch ($f.Extension.ToLower()) {
          ".mp4"  { $mime = "video/mp4" }
          ".webm" { $mime = "video/webm" }
          ".mov"  { $mime = "video/quicktime" }
          ".m4v"  { $mime = "video/x-m4v" }
          ".png"  { $mime = "image/png" }
          ".gif"  { $mime = "image/gif" }
          ".webp" { $mime = "image/webp" }
          ".avif" { $mime = "image/avif" }
          default { $mime = "image/jpeg" }
        }
        $content.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse($mime)

        $upValue = "false"
        if ($Force) { $upValue = "true" }

        $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, $url)
        $req.Content = $content
        [void]$req.Headers.TryAddWithoutValidation("x-upsert", $upValue)
        [void]$req.Headers.TryAddWithoutValidation("cache-control", "max-age=3600")

        $resp = $Http.SendAsync($req).GetAwaiter().GetResult()
        $body = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()

        if ($resp.IsSuccessStatusCode) {
          $success = $true
        }
        elseif ($body -match 'already exists|Duplicate') {
          $success = $true
          $skip++
        }
        else {
          $lastErr = "$($resp.StatusCode) $body"
          Start-Sleep -Milliseconds (400 * $attempts)
        }
      }
      finally { $stream.Dispose() }
    }
    catch {
      $lastErr = $_.Exception.Message
      Start-Sleep -Milliseconds (400 * $attempts)
    }
  }

  if ($success) {
    if ($skip -eq 0) { $ok++ }
  } else {
    $fail++
    $failed += "$($f.Name): $lastErr"
    Write-Err $f.Name
  }

  $done = $ok + $skip + $fail
  if (($done % 5 -eq 0) -or ($done -eq $files.Count)) {
    Write-Host ("  [{0}/{1}] enviados={2} ja_existiam={3} falhas={4}" -f $done, $files.Count, $ok, $skip, $fail) -ForegroundColor DarkGray
  }
}

$Http.Dispose()

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " RESUMO" -ForegroundColor Cyan
Write-Host " enviados     : $ok" -ForegroundColor Green
Write-Host " ja existiam  : $skip" -ForegroundColor DarkGreen
if ($fail -gt 0) {
  Write-Host " falhas       : $fail" -ForegroundColor Red
} else {
  Write-Host " falhas       : 0" -ForegroundColor Green
}
Write-Host " destino      : $Bucket/$ProductId/" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

if ($failed.Count -gt 0) {
  Write-Host ""
  Write-Host " Primeiras falhas:" -ForegroundColor Yellow
  $failed | Select-Object -First 10 | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow }
  exit 1
}
