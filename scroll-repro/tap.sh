#!/bin/zsh
# tap.sh <x> <y>  (coords in 414x900 sim screenshot) -> queue GUI click, wait, then screenshot $3
X=$(awk -v u=$1 'BEGIN{printf "%d", 599.5+u*0.680+0.5}')
Y=$(awk -v v=$2 'BEGIN{printf "%d", 437+v*0.677+0.5}')
n=t$RANDOM
cat > ~/scroll-repro/go/$n.sh <<EOS
pid=\$(pgrep -x DeviceHub | head -1)
osascript -e "tell application \"System Events\" to set frontmost of (first application process whose unix id is \$pid) to true"
sleep 0.5
cliclick -w 150 m:$X,$Y dd:$X,$Y du:$X,$Y
EOS
until [ -f ~/scroll-repro/go/$n.rc ]; do sleep 0.5; done
sleep ${4:-3}
zsh ~/scroll-repro/simshot.sh $3
