#!/bin/bash
# Starts everything the RunPlay prototype needs and keeps the Mac awake. Stop with Ctrl-C.
cd "$(dirname "$0")" || exit 1
IP=$(ipconfig getifaddr en0 || ipconfig getifaddr en1)
echo "Mac address on Wi-Fi: $IP"
[ "$IP" != "192.168.18.2" ] && echo "WARNING: the Mac's address changed from 192.168.18.2. The TV bookmark and the phone certificate expect the old one."
trap 'kill 0' EXIT INT TERM
caffeinate -dims &
node server.js &
TV_IPS=${TV_IPS:-192.168.18.41,192.168.18.76,192.168.18.222} node shortcut.js &
sleep 2
echo
echo "TV:     http://$IP:8080/tv/"
echo "Phone:  https://$IP/parent/      (first time on a phone: http://$IP:8080/parent/setup/)"
echo "Leave this window open during the game."
wait
