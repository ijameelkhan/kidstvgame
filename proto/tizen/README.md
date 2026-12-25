# RunPlay as a Samsung TV app (prototype shell)

A thin app: an icon on the TV that finds the Mac on the home Wi-Fi and opens the same TV page the
browser uses. The game is not inside the package, so game changes never need a re-install, and the
Mac must still be running `proto/start-demo.sh`.

Status: project files only. Nothing here has been built or run on a TV yet.

## What it should improve over the TV browser
- No address to type; an icon in Apps.
- Full screen, no browser pointer or bars.
- The remote's arrows, OK and Back reach the game as keys (auto mode's arrow navigation).

## One-time setup (owner's steps: Samsung account and TV settings)
1. Install Tizen Studio from developer.samsung.com, then in its Package Manager add
   "TV Extensions" and "Samsung Certificate Extension".
2. On the TV: Apps, type 12345 on the remote, turn Developer mode on, enter the Mac's IP
   (192.168.18.2), restart the TV.
3. In Tizen Studio's Device Manager, connect to the TV by its IP.
4. In Certificate Manager, create a Samsung certificate profile (sign in with a Samsung account)
   with the TV's DUID ticked. Each TV needs its DUID in the profile.

## Build and install
    ./build-and-install.sh 192.168.18.41 <profile-name>

## Notes
- The Mac's address is `http://192.168.18.2:8080` by default (`app/index.html`).
- Developer-mode installs are for testing only; a public release goes through Samsung's
  Seller Office review.
