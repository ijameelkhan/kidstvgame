#!/bin/bash
# Package the RunPlay TV shell and install it on a Samsung TV.  UNTESTED: written before Tizen Studio was installed.
# Usage:  ./build-and-install.sh <tv-ip> <certificate-profile-name>
# Needs:  Tizen Studio with the "TV Extensions" and "Samsung Certificate Extension" packages, a Samsung
#         certificate profile that includes this TV's DUID, and Developer mode ON on the TV with this Mac's IP.
set -e
TV="${1:?TV IP address, e.g. 192.168.18.41}"
PROFILE="${2:?certificate profile name from Tizen Studio's Certificate Manager}"
BIN="${TIZEN_HOME:-$HOME/tizen-studio}"
TIZEN="$BIN/tools/ide/bin/tizen"; SDB="$BIN/tools/sdb"
[ -x "$TIZEN" ] || { echo "Tizen Studio not found at $BIN (set TIZEN_HOME)"; exit 1; }
cd "$(dirname "$0")"
rm -rf out && mkdir out
"$TIZEN" package -t wgt -s "$PROFILE" -o "$PWD/out" -- "$PWD/app"
"$SDB" connect "$TV:26101"
"$SDB" devices
"$TIZEN" install -n RunPlay.wgt -s "$TV:26101" -- "$PWD/out"
echo "Installed. Find RunPlay in the TV's Apps list."
