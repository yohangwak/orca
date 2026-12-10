#!/bin/zsh
# capture the DeviceHub window -> ~/scroll-repro/hub.png ; prints geometry
pid=$(pgrep -x DeviceHub | head -1)
osascript -e "tell application \"System Events\" to set frontmost of (first application process whose unix id is $pid) to true"
sleep 1
win=$(osascript -e "tell application \"System Events\" to tell (first application process whose unix id is $pid) to return {position, size} of window 1")
print -r -- "$win"
screencapture -x -t png -R "${win// /}" "$HOME/scroll-repro/hub.png"
sips -Z 1000 "$HOME/scroll-repro/hub.png" --out "$HOME/scroll-repro/hubs.png" >/dev/null
