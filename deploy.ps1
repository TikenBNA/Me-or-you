<#
  Публикация «К тебе или ко мне» одной командой.

  Что делает:
    1. собирает веб-версию (dist/ и docs/);
    2. коммитит проект и пушит в ваш репозиторий (токен или deploy key из .env);
    3. по возможности включает GitHub Pages из папки docs/;
    4. ставит боту кнопку меню с адресом приложения.

  Запуск:  powershell -ExecutionPolicy Bypass -File .\deploy.ps1
  Проверка без изменений:  ... -File .\deploy.ps1 -DryRun
#>
param([switch]$DryRun)

# git пишет прогресс в stderr — с 'Stop' PowerShell считает это ошибкой
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

function Read-EnvFile([string]$path) {
  $map = @{}
  if (-not (Test-Path -LiteralPath $path)) { return $map }
  foreach ($raw in Get-Content -LiteralPath $path -Encoding UTF8) {
    $line = $raw.Trim()
    if ($line -eq '' -or $line.StartsWith('#')) { continue }
    $i = $line.IndexOf('=')
    if ($i -lt 1) { continue }
    $k = $line.Substring(0, $i).Trim()
    $v = $line.Substring($i + 1).Trim()
    if ($v.Length -ge 2 -and (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'")))) {
      $v = $v.Substring(1, $v.Length - 2)
    }
    $map[$k] = $v
  }
  return $map
}

function Mask([string]$v) {
  if ([string]::IsNullOrEmpty($v)) { return '—' }
  if ($v.Length -le 8) { return '***' }
  return $v.Substring(0, 4) + '…' + $v.Substring($v.Length - 2)
}

$envFile = Join-Path $root '.env'
if (-not (Test-Path -LiteralPath $envFile)) {
  Write-Host "Нет файла .env. Скопируйте .env.example в .env и заполните." -ForegroundColor Yellow
  exit 1
}

$cfg = Read-EnvFile $envFile
$user    = $cfg['GITHUB_USER']
$repo    = $cfg['GITHUB_REPO']
$branch  = if ($cfg['GITHUB_BRANCH']) { $cfg['GITHUB_BRANCH'] } else { 'main' }
$token   = $cfg['GITHUB_TOKEN']
$deploy  = $cfg['GITHUB_DEPLOY_KEY']
$pages   = $cfg['GITHUB_PAGES']
$tgToken = $cfg['TELEGRAM_BOT_TOKEN']
$tgName  = $cfg['TELEGRAM_BOT_USERNAME']
$public  = $cfg['PUBLIC_URL']

# адрес API для сборки (если воркер уже развёрнут)
if ($cfg['KTEM_API']) { $env:KTEM_API = $cfg['KTEM_API'] }

Write-Host "GitHub: $user/$repo ($branch)" -ForegroundColor Cyan
Write-Host "Токен: $(Mask $token)   Deploy key: $(if($deploy){'есть'}else{'нет'})   Telegram: $(Mask $tgToken)"

if (-not $user -or -not $repo) {
  Write-Host "Заполните GITHUB_USER и GITHUB_REPO в .env" -ForegroundColor Yellow
  exit 1
}
if (-not $token -and -not $deploy) {
  Write-Host "Нужен либо GITHUB_TOKEN, либо GITHUB_DEPLOY_KEY" -ForegroundColor Yellow
  exit 1
}

# --- 1. сборка -------------------------------------------------------------
Write-Host "`n[1/4] Сборка…" -ForegroundColor Cyan
$py = 'python'
foreach ($candidate in @(
  (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe')
)) {
  if (Test-Path -LiteralPath $candidate) { $py = $candidate; break }
}
Write-Host "Python: $py"
& $py (Join-Path $root 'build_web.py')
if ($LASTEXITCODE -ne 0) { throw 'build_web.py завершился с ошибкой' }
& $py (Join-Path $root 'build_tg.py') | Out-Null

if (Test-Path (Join-Path $root 'docs')) { Remove-Item (Join-Path $root 'docs') -Recurse -Force }
# в Telegram открывается сборка с SDK; в обычном браузере она работает как сайт
Copy-Item (Join-Path $root 'dist-tg') (Join-Path $root 'docs') -Recurse
Write-Host "docs/ готова (GitHub Pages)."

# --- 2. коммит -------------------------------------------------------------
Write-Host "`n[2/4] Git…" -ForegroundColor Cyan
if (-not (Test-Path (Join-Path $root '.git'))) {
  git init -q
  git checkout -q -b $branch
  if ($LASTEXITCODE -ne 0) { throw "не удалось создать ветку $branch" }
}
# локальная подпись, чтобы работали и коммит, и merge
git config user.name "$user"
git config user.email "$user@users.noreply.github.com"
$hasChanges = (git status --porcelain)
if ([string]::IsNullOrWhiteSpace($hasChanges)) {
  Write-Host "Изменений нет, коммит пропущен."
} else {
  git add -A
  git commit -q -m "К тебе или ко мне: макет и сборка"
  if ($LASTEXITCODE -ne 0) { throw 'git commit не удался' }
  Write-Host "Закоммичено."
}

# --- 3. push ---------------------------------------------------------------
Write-Host "`n[3/4] Push…" -ForegroundColor Cyan
if ($DryRun) {
  Write-Host "DryRun: push пропущен." -ForegroundColor Yellow
} else {
  $https = "https://github.com/$user/$repo.git"
  if ($token) {
    $b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$token"))
    $auth = @('-c', "http.extraheader=AUTHORIZATION: basic $b64")
    # если в репозитории уже есть коммиты (например README) — подтягиваем и сливаем,
    # конфликты решаем в пользу нашей версии, чтобы не перезаписать чужое молча
    git @auth fetch $https $branch 2>$null
    if ($LASTEXITCODE -eq 0) {
      git merge --allow-unrelated-histories --no-edit -X ours FETCH_HEAD 2>$null
      if ($LASTEXITCODE -ne 0) {
        Write-Host "История не слилась, откатываю merge." -ForegroundColor Yellow
        git merge --abort 2>$null
      }
    }
    git @auth push $https "HEAD:$branch"
    if ($LASTEXITCODE -ne 0) { throw "push не удался. Проверьте, что репозиторий $user/$repo пустой и токену дано Contents: Read and write." }
  } else {
    $keyPath = $deploy
    if (-not (Test-Path -LiteralPath $keyPath)) { throw "Не найден deploy key: $keyPath" }
    $env:GIT_SSH_COMMAND = "ssh -i `"$keyPath`" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
    git remote remove origin 2>$null
    git remote add origin "git@github.com:$user/$repo.git"
    git push -u origin $branch
    if ($LASTEXITCODE -ne 0) { throw "push не удался. Проверьте, что публичный ключ добавлен в Deploy keys с правом записи." }
  }
  Write-Host "Запушено в $https"
}

# --- 4. Pages + Telegram ---------------------------------------------------
if (-not $public) {
  $public = "https://$user.github.io/$repo/"
  if ($repo -ieq "$user.github.io") { $public = "https://$user.github.io/" }
}

Write-Host "`n[4/4] Публикация…" -ForegroundColor Cyan
if ($DryRun) {
  Write-Host "DryRun: Pages и Telegram пропущены. Адрес будет: $public"
} else {
  if ($pages -eq '1' -and $token) {
    $headers = @{ Authorization = "Bearer $token"; Accept = 'application/vnd.github+json' }
    $body = @{ source = @{ branch = $branch; path = '/docs' } } | ConvertTo-Json -Depth 5
    try {
      Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$user/$repo/pages" -Headers $headers -Body $body -ContentType 'application/json' | Out-Null
      Write-Host "GitHub Pages включены из /docs." -ForegroundColor Green
    } catch {
      Write-Host "Pages не включились автоматически ($($_.Exception.Message))." -ForegroundColor Yellow
      Write-Host "Включите руками: Settings → Pages → Deploy from a branch → $branch / docs." -ForegroundColor Yellow
    }
    try {
      $pi = Invoke-RestMethod -Uri "https://api.github.com/repos/$user/$repo/pages" -Headers $headers
      if ($pi.html_url) { $public = $pi.html_url.TrimEnd('/') + '/' }
    } catch {}
  }

  if ($tgToken -and $tgName) {
    $menu = @{ type = 'web_app'; text = 'Открыть'; web_app = @{ url = $public } } | ConvertTo-Json -Compress
    try {
      Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$tgToken/setChatMenuButton" -Body @{ menu_button = $menu } | Out-Null
      Write-Host "Кнопка меню бота указывает на $public" -ForegroundColor Green
    } catch {
      Write-Host "Telegram: не удалось поставить кнопку — $($_.Exception.Message)" -ForegroundColor Yellow
    }
  } else {
    Write-Host "Telegram пропущен: нет токена или имени бота." -ForegroundColor Yellow
  }
}

Write-Host "`nГотово." -ForegroundColor Green
Write-Host "Репозиторий: https://github.com/$user/$repo"
Write-Host "Приложение:  $public"
if ($tgName) { Write-Host "Telegram:    https://t.me/$tgName" }






