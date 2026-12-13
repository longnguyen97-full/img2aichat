param(
  [ValidateSet('none', 'patch', 'minor', 'major')]
  [string]$Bump = 'none',
  [switch]$Push,
  [switch]$SkipEnglishCheck
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

$ManifestPath = Join-Path $RepoRoot 'manifest.json'
$PopupHtmlPath = Join-Path $RepoRoot 'popup\popup.html'

$manifest = Get-Content $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$parts = $manifest.version.Split('.')
if ($parts.Count -ne 3) {
  throw "Invalid semver in manifest.json: $($manifest.version)"
}

$major = [int]$parts[0]
$minor = [int]$parts[1]
$patch = [int]$parts[2]

switch ($Bump) {
  'patch' { $patch += 1 }
  'minor' { $minor += 1; $patch = 0 }
  'major' { $major += 1; $minor = 0; $patch = 0 }
}

$newVersion = "$major.$minor.$patch"

if ($Bump -ne 'none') {
  $manifestRaw = Get-Content $ManifestPath -Raw -Encoding UTF8
  $manifestRaw = [regex]::Replace(
    $manifestRaw,
    '"version"\s*:\s*"[^"]+"',
    "`"version`": `"$newVersion`"",
    1
  )
  [System.IO.File]::WriteAllText($ManifestPath, $manifestRaw, [System.Text.UTF8Encoding]::new($false))

  if (Test-Path $PopupHtmlPath) {
    $popupRaw = Get-Content $PopupHtmlPath -Raw -Encoding UTF8
    $shortVer = "v$major.$minor"
    $popupUpdated = [regex]::Replace(
      $popupRaw,
      '<span class="version">v[^<]+</span>',
      "<span class=`"version`">$shortVer</span>",
      1
    )
    [System.IO.File]::WriteAllText($PopupHtmlPath, $popupUpdated, [System.Text.UTF8Encoding]::new($false))
  }

  Write-Host "Bumped version -> $newVersion" -ForegroundColor Cyan
}

$preflightArgs = @('scripts/preflight.mjs')
if ($SkipEnglishCheck) {
  $preflightArgs += '--skip-english'
}

& node @preflightArgs
if ($LASTEXITCODE -ne 0) {
  throw 'Preflight check failed. Release aborted.'
}

$DistDir = Join-Path $RepoRoot 'dist'
New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
Get-ChildItem -Path $DistDir -Filter 'img2aichat-v*.zip' -ErrorAction SilentlyContinue | Remove-Item -Force

$ZipPath = Join-Path $DistDir "img2aichat-v$newVersion.zip"
Compress-Archive -Path manifest.json, popup, background, editor, content, shared, assets -DestinationPath $ZipPath -CompressionLevel Optimal

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
try {
  $entryNames = @($zip.Entries | ForEach-Object { $_.FullName })
} finally {
  $zip.Dispose()
}

if (-not ($entryNames -contains 'manifest.json')) {
  throw 'manifest.json is not at zip root!'
}

$zipBytes = (Get-Item $ZipPath).Length
Write-Host "Built $ZipPath ($zipBytes bytes, $($entryNames.Count) files)" -ForegroundColor Green

if ($Push) {
  git add manifest.json popup/popup.html
  if ($LASTEXITCODE -ne 0) { throw 'git add failed' }

  $staged = git diff --cached --name-only
  if ($staged) {
    git commit -m "release: v$newVersion"
    if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
  }

  $existingTag = git tag -l "v$newVersion"
  if (-not $existingTag) {
    git tag "v$newVersion"
    if ($LASTEXITCODE -ne 0) { throw 'git tag failed' }
  }

  git push origin main --follow-tags
  if ($LASTEXITCODE -ne 0) { throw 'git push failed' }
  Write-Host "Pushed v$newVersion to origin/main" -ForegroundColor Green
}
