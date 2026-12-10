#!/bin/zsh
# simshot.sh <name> : simulator screenshot resized
xcrun simctl io ADCC7E6C-C2AB-4115-B296-1C86E1FB80F3 screenshot "$HOME/scroll-repro/$1.png" >/dev/null 2>&1
sips -Z 900 "$HOME/scroll-repro/$1.png" --out "$HOME/scroll-repro/$1-s.png" >/dev/null
