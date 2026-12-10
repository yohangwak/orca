#!/bin/zsh
# backtest.sh <tag> <rowY> : (on host list) tap row at y, wait, tap back, burst screenshots
U=ADCC7E6C-C2AB-4115-B296-1C86E1FB80F3
cv() { awk -v u=$1 -v v=$2 'BEGIN{printf "%d,%d", 599.5+u*0.680+0.5, 437+v*0.677+0.5}'; }
R=$(cv 150 $2); B=$(cv 31 90)
n=bt$RANDOM
cat > ~/scroll-repro/go/$n.sh <<EOS
pid=\$(pgrep -x DeviceHub | head -1)
osascript -e "tell application \"System Events\" to set frontmost of (first application process whose unix id is \$pid) to true"
sleep 0.5
xcrun simctl io $U screenshot ~/scroll-repro/$1-a.png >/dev/null 2>&1
cliclick -w 100 m:$R dd:$R du:$R
sleep ${3:-5}
xcrun simctl io $U screenshot ~/scroll-repro/$1-b.png >/dev/null 2>&1
cliclick -w 100 m:$B dd:$B du:$B
for t in 1 2 3 4 5 6; do sleep 0.5; xcrun simctl io $U screenshot ~/scroll-repro/$1-c\$t.png >/dev/null 2>&1; done
EOS
until [ -f ~/scroll-repro/go/$n.rc ]; do sleep 0.5; done
cd ~/scroll-repro; for f in $1-*.png; do sips -Z 600 $f --out s-$f >/dev/null; done
