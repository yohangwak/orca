#!/bin/zsh
# GUI-session runner: executes ~/scroll-repro/go/<name>.sh, writes <name>.out/.rc
export PATH="/opt/homebrew/bin:$HOME/.nvm/versions/node/v24.18.0/bin:$PATH"
D="$HOME/scroll-repro/go"; mkdir -p "$D"
until [[ -f "$D/STOP" ]]; do
  for f in "$D"/*.sh(N); do
    n=${f:t:r}
    /bin/zsh "$f" > "$D/$n.out" 2>&1; echo $? > "$D/$n.rc"
    mv "$f" "$D/$n.done"
  done
  sleep 1
done
