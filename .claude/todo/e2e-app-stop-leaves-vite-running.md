# `e2e-app.sh stop` leaves Vite running on port 1520

This is a tooling bug, reproduced twice on 2026-12-18 and 2026-12-19.

After `./scripts/e2e-app.sh stop` reports "Stopped.", `node …/vite --port 1520` is still listening on 1520, re-parented to launchd (PPID 1). The next `./scripts/e2e-app.sh start` then dies before the socket is ready, and `tests/e2e/logs/isolated-app.log` says `Error: Port 1520 is already in use`.

Likely cause, an inference from the script: `start` launches the app with a plain `&` from a non-interactive shell, where job control is off, so the child does not lead its own process group. `stop` then runs `kill -- -"$pid"`, which fails, falls back to `kill "$pid"`, and only the direct child dies; Vite, a deeper descendant started by the Tauri CLI as `beforeDevCommand`, survives.

Fix options: start the app with `set -m` or `setsid` so it leads a process group, or have `stop` also kill whatever listens on `VITE_PORT` and `VITE_HMR_PORT` when its command line is this repository's Vite. Add a check to `start` that fails early with a clear message when the port is taken.

Workaround: `lsof -nP -iTCP:1520 -sTCP:LISTEN` and kill that Vite process if it is the leftover one.
