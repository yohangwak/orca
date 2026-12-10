#!/bin/zsh
set -eu
export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:/opt/homebrew/bin:$PATH"
export ORCA_BACKGROUND_LAUNCH=1 ROLLDOWN_WORKER_THREADS=3 RAYON_NUM_THREADS=3 GOMAXPROCS=3 UV_THREADPOOL_SIZE=3
W="$HOME/Repos/open-source/orca/.claude/worktrees/scroll-main"
cd "$W"
git stash list >/dev/null
{ VITE_EXPOSE_STORE=true npx electron-vite build --mode e2e && echo EV_OK && pnpm run build:mobile-web && echo MW_OK; } > "$HOME/scroll-repro/desktop-build.log" 2>&1
