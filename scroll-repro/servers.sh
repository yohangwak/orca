#!/bin/zsh
# usage: servers.sh <activeIndex>
set -eu
export PATH="$HOME/.nvm/versions/node/v24.18.0/bin:/opt/homebrew/bin:$PATH"
W="$HOME/Repos/open-source/orca/.claude/worktrees/scroll-main"
L="$HOME/scroll-repro"
[[ -f $L/mock.pid ]] && kill $(cat $L/mock.pid) 2>/dev/null || true
sleep 1
cd "$W/mobile"
PORT=6769 MOCK_SERVER_KEY_FILE="$L/mock-key.json" MOCK_REPO_COUNT=4 MOCK_WORKTREE_COUNT=20 MOCK_ACTIVE_INDEX=$1 \
  nohup ./node_modules/.bin/tsx scripts/mock-server.ts > "$L/mock.log" 2>&1 &
echo $! > "$L/mock.pid"
if ! lsof -iTCP:8081 -sTCP:LISTEN >/dev/null 2>&1; then
  cd "$W"
  nohup pnpm -C mobile start --dev-client --localhost --port 8081 --max-workers 2 > "$L/metro.log" 2>&1 &
  echo $! > "$L/metro.pid"
fi
sleep 4
grep "Scenario\|listening" "$L/mock.log"
