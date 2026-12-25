#!/bin/bash
# Starts everything the RunPlay prototype needs and keeps the Mac awake. Stop with Ctrl-C.
cd "$(dirname "$0")" || exit 1
IP=$(ipconfig getifaddr en0 || ipconfig getifaddr en1)
echo "Mac address on Wi-Fi: $IP"
NAME="$(scutil --get LocalHostName).local"
# Phones use the Mac's name, which the home certificate covers and which survives a change of address.
# TVs cannot look up that name, so the TV address below changes whenever the router gives the Mac a new address.
export PARENT_URL="${PARENT_URL:-https://$NAME/parent/}"
trap 'kill 0' EXIT INT TERM
caffeinate -dims &
node server.js &
TV_IPS=${TV_IPS:-192.168.18.41,192.168.18.76,192.168.18.222} node shortcut.js &
sleep 2
echo
echo "TV:     http://$IP:8080/tv/"
echo "Phone:  https://$NAME/parent/      (first time on a phone: http://$IP:8080/parent/setup/)"
echo "Leave this window open during the game."
wait
