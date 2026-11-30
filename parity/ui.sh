#!/bin/bash
# usage: ui.sh "<xdotool args>" ...   then screenshot to /tmp/shot.jpg and print base64
p=$(pgrep -u user -f "target/debug/Buzz" | head -1)
export $(tr '\0' '\n' < /proc/$p/environ | grep -E '^(DISPLAY|XAUTHORITY)=' | xargs)
for a in "$@"; do
  case "$a" in sleep*) sleep "${a#sleep }";; *) xdotool $a;; esac
  sleep 0.4
done
sleep 1.5
import -window root /tmp/shot.png && convert /tmp/shot.png -crop 1200x800+0+0 -quality 55 /tmp/shot.jpg
base64 -w0 /tmp/shot.jpg
