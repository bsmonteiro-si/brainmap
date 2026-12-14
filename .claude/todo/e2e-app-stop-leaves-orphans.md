# `e2e-app.sh stop` leaves the app, Vite and the WebView process running

Observed 2026-12-14, three times in one session. `stop` kills the recorded pid (the `npx tauri dev` wrapper) and tries `kill -- -pid`, but the wrapper is not a process group leader when the script is started from a non-interactive shell, so the children survive:

- After a start that failed during `cargo build`, `vite --port 1520` kept the port, and the next `start` died with `Port 1520 is already in use`.
- After a normal run, `target/debug/brainmap-app` and its `com.apple.WebKit.WebContent` process stayed alive, reparented to pid 1. In one case the WebView process kept a full core busy at 2.7 GB until killed by hand.

## Proposal

Start `tauri dev` in its own process group (`set -m`, or `setsid`/`perl -e 'setpgrp'`) so the group kill works, and on `stop` also kill whatever listens on the Vite port and any `brainmap-app` whose `BRAINMAP_MCP_SOCKET` is the isolated socket.
