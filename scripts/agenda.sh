#!/usr/bin/env bash
# Ramo `agenda` (um único commit, substituído a cada gravação). Uso: agenda.sh baixa|salva <pasta>. Precisa de GH_TOKEN e GITHUB_REPOSITORY.
set -euo pipefail
acao="$1"; dir="$2"
url="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
case "$acao" in
  baixa)
    for i in 1 2 3; do
      rm -rf "$dir"
      git clone -q --depth 1 --branch agenda "$url" "$dir" 2>/dev/null && exit 0
      sleep 3
    done
    mkdir -p "$dir" ;; # primeira vez: começa vazio
  salva)
    cd "$dir"
    rm -rf .git
    git init -q -b agenda
    git config user.name "agenda"
    git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
    git add agenda.json
    git commit -q -m "Agenda $(date -u +'%Y-%m-%d %H:%M') UTC"
    git push -q --force "$url" agenda
    # diz ao site qual commit ler (sem isso o GitHub pode servir a versão anterior por até 5 min)
    curl -s -m 10 -o /dev/null -d "{\"agenda\":\"$(git rev-parse HEAD)\"}" https://ntfy.sh/trade-analyser-status-k7q2xw || true ;;
esac
