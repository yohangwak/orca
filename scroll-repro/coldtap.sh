#!/bin/zsh
# coldtap.sh <tag> <delayBeforeTap> : cold launch, tap first host row, burst screenshots
U=ADCC7E6C-C2AB-4115-B296-1C86E1FB80F3
n=ct$RANDOM
cat > ~/scroll-repro/go/$n.sh <<EOS
xcrun simctl terminate $U com.stably.orca.mobile 2>/dev/null
sleep 1
pid=\$(pgrep -x DeviceHub | head -1)
osascript -e "tell application \"System Events\" to set frontmost of (first application process whose unix id is \$pid) to true"
xcrun simctl launch $U com.stably.orca.mobile >/dev/null
sleep $2
xcrun simctl io $U screenshot ~/scroll-repro/$1-pre.png >/dev/null 2>&1
osascript -e "tell application \"System Events\" to tell (first process whose bundle identifier is \"com.apple.dt.Devices\") to return count of windows"
cliclick -w 100 m:736,589 dd:736,589 du:736,589
for t in 1 2 3 4 5 6 7 8; do xcrun simctl io $U screenshot ~/scroll-repro/$1-\$t.png >/dev/null 2>&1; sleep 0.4; done
EOS
until [ -f ~/scroll-repro/go/$n.rc ]; do sleep 0.5; done
cd ~/scroll-repro; for f in $1-*.png; do sips -Z 600 $f --out s-$f >/dev/null; done; ls s-$1-*
