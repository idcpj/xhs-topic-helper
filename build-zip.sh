#!/usr/bin/env bash
# 从 src/ 构建 Chrome 商店可上传的 zip，输出到 dist/
set -e
cd "$(dirname "$0")"
mkdir -p dist
powershell -NoProfile -Command "
\$root = (Get-Location).Path
\$stage = Join-Path \$root 'dist\\_stage'
if (Test-Path \$stage) { Remove-Item \$stage -Recurse -Force }
Copy-Item (Join-Path \$root 'src') \$stage -Recurse
\$zip = Join-Path \$root 'dist\\小红书话题助手-商店版.zip'
if (Test-Path \$zip) { Remove-Item \$zip -Force }
Compress-Archive -Path (Join-Path \$stage '*') -DestinationPath \$zip -Force
Remove-Item \$stage -Recurse -Force
Write-Host ('已生成: ' + \$zip)
"
