<#
  Деплой Cloudflare Worker с проверкой Telegram initData.

  1. Положите в .env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID,
     TELEGRAM_BOT_TOKEN (уже есть), KTEM_API (адрес воркера после первого деплоя).
  2. Запустите: powershell -ExecutionPolicy Bypass -File .\deploy-worker.ps1
  3. Адрес из вывода воркера впишите в .env как KTEM_API и выполните deploy.ps1.

  Токен бота уходит в секреты через stdin — в логи и в git не попадает.
#>
param([switch]$DryRun)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$envFile = Join-Path $root '.env'

function Read-EnvFile([string]$path) {
  $map = @{}
  if (-not (Test-Path -LiteralPath $path)) { return $map }
  foreach ($raw in Get-Content -LiteralPath $path -Encoding UTF8) {
    $line = $raw.Trim()
    if ($line -eq '' -or $line.StartsWith('#')) { continue }
    $i = $line.IndexOf('=')
    if ($i -lt 1) { continue }
    $map[$line.Substring(0, $i).Trim()] = $line.Substring($i + 1).Trim()
  }
  return $map
}

$cfg = Read-EnvFile $envFile
$cfToken = $cfg['CLOUDFLARE_API_TOKEN']
$cfAcc   = $cfg['CLOUDFLARE_ACCOUNT_ID']
$bot     = $cfg['TELEGRAM_BOT_TOKEN']

if (-not $cfToken) {
  Write-Host "В .env нет CLOUDFLARE_API_TOKEN." -ForegroundColor Yellow
  Write-Host "Cloudflare → My Profile → API Tokens → Create Token → шаблон «Edit Cloudflare Workers».`n"
  Write-Host "Ручной вариант без токена:"
  Write-Host "  cd worker"
  Write-Host "  npx wrangler login"
  Write-Host "  npx wrangler secret put BOT_TOKEN"
  Write-Host "  npx wrangler deploy"
  exit 1
}

$env:CLOUDFLARE_API_TOKEN = $cfToken
if ($cfAcc) { $env:CLOUDFLARE_ACCOUNT_ID = $cfAcc }

Push-Location (Join-Path $root 'worker')

Write-Host "[1/3] Проверка тестов…" -ForegroundColor Cyan
& node.exe test/validate.test.mjs
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'тесты воркера не прошли' }

Write-Host "`n[2/3] Секрет BOT_TOKEN…" -ForegroundColor Cyan
if ($DryRun) {
  Write-Host "DryRun: секрет и деплой пропущены."
} else {
  if (-not $bot) { Pop-Location; throw 'в .env нет TELEGRAM_BOT_TOKEN' }
  $bot | & npx.cmd -y wrangler@latest secret put BOT_TOKEN
  if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'не удалось записать секрет' }

  Write-Host "`n[3/3] Деплой…" -ForegroundColor Cyan
  & npx.cmd -y wrangler@latest deploy
  if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'wrangler deploy завершился с ошибкой' }

  Write-Host "`nГотово. Скопируйте адрес воркера (…workers.dev) в .env как KTEM_API" -ForegroundColor Green
  Write-Host "и запустите .\deploy.ps1 — сборка подставит его в приложение."
}

Pop-Location


