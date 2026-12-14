# deploy.ps1 — build and sync all assets to root for GitHub Pages
# Run from D:\OneDrive\All Apps\Certificates\

Set-Location "$PSScriptRoot\vite-app"
Write-Host "Building..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "Build failed." -ForegroundColor Red; exit 1 }

$dist = "$PSScriptRoot\dist\assets"
$root = "$PSScriptRoot\assets"

Write-Host "Syncing assets..." -ForegroundColor Cyan
Get-ChildItem $dist | ForEach-Object {
    $dest = Join-Path $root $_.Name
    Copy-Item $_.FullName $dest -Force
}

# Remove stale assets no longer in dist/
$distFiles = Get-ChildItem $dist | Select-Object -ExpandProperty Name
Get-ChildItem $root | Where-Object { $distFiles -notcontains $_.Name } | ForEach-Object {
    git rm --quiet "assets/$($_.Name)" 2>$null
    Remove-Item $_.FullName -Force
}

# Get new main JS hash
$newJs = (Get-ChildItem "$dist\index-*.js" | Select-Object -First 1).Name

# Copy full dist/index.html to root so HTML structure changes are deployed
Copy-Item "$PSScriptRoot\dist\index.html" "$PSScriptRoot\index.html" -Force

# List this build's files in sw.js, so the app saves all of them for use with no signal.
# The page line makes sw.js change when only the page does, so the saved copy is renewed.
$sw = "$PSScriptRoot\sw.js"
$text = [IO.File]::ReadAllText($sw)
if ($text -notmatch '(?s)// build-files:start.*// build-files:end') { Write-Host "sw.js has lost its build-files markers." -ForegroundColor Red; exit 1 }
$nl = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
$page = (Get-FileHash "$PSScriptRoot\index.html").Hash.Substring(0, 12)
$lines = @("  // page $page") + @($distFiles | Sort-Object | ForEach-Object { "  'assets/$_'," })
$text = $text -replace '(?s)(// build-files:start\r?\n).*?(?=[ \t]*// build-files:end)', ('${1}' + ($lines -join $nl) + $nl)
[IO.File]::WriteAllText($sw, $text)

Write-Host "Done. New JS: $newJs" -ForegroundColor Green

Set-Location $PSScriptRoot
git add dist/assets/ assets/ dist/index.html index.html sw.js version.json
Write-Host "Assets staged. Commit and push when ready (sw.js + version.json still need manual bump)." -ForegroundColor Yellow
