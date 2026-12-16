# Lanca uma versao: testes, grava versao/manifesto no module.json, faz commit,
# cria a tag vX.Y.Z e envia. A GitHub Action (.github/workflows/release.yml)
# empacota e publica a release instalavel.
#
# Uso: .\tools\release.ps1 0.1.0     (dentro de G:\modulos foundry\alem-do-veu)
# Antes: escreva a secao "## [0.1.0] - AAAA-MM-DD" no CHANGELOG.md.
param([Parameter(Mandatory = $true)][string]$Version)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Push-Location $Root
try {
  if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Versao invalida: use X.Y.Z" }
  if (-not (Select-String -Path CHANGELOG.md -Pattern "## \[$([regex]::Escape($Version))\]" -Quiet)) {
    throw "Falta a secao '## [$Version]' no CHANGELOG.md"
  }
  if (git tag --list "v$Version") { throw "A tag v$Version ja existe" }
  if (git status --porcelain) { throw "Ha mudancas nao commitadas; faca o commit antes de lancar." }

  node --test tools/test.mjs | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Testes falharam; lancamento cancelado." }

  node tools/release-prep.mjs $Version
  Remove-Item release-notes.md -ErrorAction SilentlyContinue
  git add module.json
  if (git diff --cached --name-only) { git commit -q -m "Versao $Version" }
  git tag -a "v$Version" -m "Versao $Version"
  foreach ($ref in "main", "v$Version") {
    cmd /c "git push origin $ref 2>&1"
    if ($LASTEXITCODE -ne 0) { throw "git push origin $ref falhou." }
  }
  Write-Host "Tag v$Version enviada. Acompanhe a release em: https://github.com/Lorian2/al-m-do-v-u/actions"
}
finally { Pop-Location }
