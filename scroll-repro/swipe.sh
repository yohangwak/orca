#!/bin/zsh
# swipe.sh x y1 y2 shotname  (sim-s coords, vertical)
cv() { awk -v u=$1 -v v=$2 'BEGIN{printf "%d,%d", 599.5+u*0.680+0.5, 437+v*0.677+0.5}'; }
moves=""
for i in 1 2 3 4 5 6 7 8 9 10; do moves="$moves m:$(cv $1 $(( $2 + ($3-$2)*i/10 )))"; done
A=$(cv $1 $2); B=$(cv $1 $3)
n=s$RANDOM
cat > ~/scroll-repro/go/$n.sh <<EOS
pid=\$(pgrep -x DeviceHub | head -1)
osascript -e "tell application \"System Events\" to set frontmost of (first application process whose unix id is \$pid) to true"
sleep 0.5
cliclick -w 6 m:$A dd:$A $moves du:$B
EOS
until [ -f ~/scroll-repro/go/$n.rc ]; do sleep 0.5; done
sleep ${5:-2}
zsh ~/scroll-repro/simshot.sh $4
