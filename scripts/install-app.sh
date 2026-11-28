#!/usr/bin/env bash
#
# Build the BrainMap desktop app from this working tree and install it as
# BrainMap.app (macOS only).
#
# Usage:
#   ./scripts/install-app.sh               # build and install
#   ./scripts/install-app.sh --if-changed  # do nothing when the installed app already matches the source
#   ./scripts/install-app.sh --background  # detach and return immediately
#   ./scripts/install-app.sh --status      # show what is installed and whether a build is running
#
# The build uses the working tree as it is, so uncommitted changes under the
# shipped paths are part of the installed app. The post-commit and post-merge
# hooks in .githooks/ run this with --background --if-changed, so the
# installed app is refreshed after every commit or merge on main.
#
# Environment:
#   BRAINMAP_INSTALL_DIR        directory that receives BrainMap.app (default /Applications)
#   BRAINMAP_INSTALL_STATE_DIR  lock, logs, and the record of what is installed
#                               (default ~/.brainmap/app-install)
#   BRAINMAP_INSTALL_BUILD_CMD  replaces `tauri build`; runs in crates/app and must
#                               produce the bundle (test seam)
#   BRAINMAP_INSTALL_NOTIFY     0 suppresses the macOS notification (default 1)
#
# Only one build runs at a time. A request that arrives during a build is
# queued and coalesced into a single follow-up check once the build finishes.
#
# Maintenance: when flags, environment variables, paths, or the trigger rule
# change, update CLAUDE.md (Verification, Installed App), README.md (Install
# the Desktop App), and scripts/install-app.test.sh.

set -euo pipefail

# Git exports GIT_DIR, GIT_INDEX_FILE, and friends to hooks. With those set,
# `git -C <dir>` would act on the caller's repository instead of this one.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars 2>/dev/null)
# This runs in the background right after a commit. Without this, `git status`
# takes index.lock and can make the developer's next git command fail.
export GIT_OPTIONAL_LOCKS=0

export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

SCRIPT_PATH="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"

APP_NAME="BrainMap.app"
APP_BINARY="Contents/MacOS/brainmap-app"
APP_DIR="$REPO_ROOT/crates/app"
BUNDLE="$APP_DIR/src-tauri/target/release/bundle/macos/$APP_NAME"
SHIPPED_PATHS=(crates/app crates/core Cargo.toml)
# Git-ignored, but it decides which dependency versions are compiled in.
APP_LOCKFILE="crates/app/src-tauri/Cargo.lock"

INSTALL_DIR="${BRAINMAP_INSTALL_DIR:-/Applications}"
STATE_DIR="${BRAINMAP_INSTALL_STATE_DIR:-$HOME/.brainmap/app-install}"
LOCK_FILE="$STATE_DIR/lock"
PENDING_FILE="$STATE_DIR/pending"
BUILDING_FILE="$STATE_DIR/building"
INSTALLED_FILE="$STATE_DIR/installed"
LOG_FILE="$STATE_DIR/install.log"

LOCK_BUSY=75
MAX_ITERATIONS=10

MODE="request"
BACKGROUND=""
IF_CHANGED=""

usage() {
  sed -n '3,10p' "$0" | sed 's/^# \{0,1\}//'
}

parse_args() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --background) BACKGROUND=1 ;;
      --if-changed) IF_CHANGED=1 ;;
      --status) MODE="status" ;;
      --locked) MODE="locked" ;;
      -h | --help)
        usage
        exit 0
        ;;
      *)
        echo "Unknown argument: $1" >&2
        usage >&2
        exit 2
        ;;
    esac
    shift
  done
}

timestamp() {
  date '+%Y-%m-%dT%H:%M:%S'
}

short() {
  printf '%s' "$1" | cut -c1-7
}

# Writes to the log (stdout of a locked iteration) and to the caller's
# terminal (fd 3). The subshell absorbs SIGPIPE when the terminal side is gone.
tell() {
  echo "$*"
  (echo "$*" >&3) 2>/dev/null || true
}

fail() {
  echo "error: $*" >&2
  exit 1
}

notify() {
  [ "${BRAINMAP_INSTALL_NOTIFY:-1}" = "1" ] || return 0
  osascript \
    -e 'on run argv' \
    -e 'display notification (item 1 of argv) with title "BrainMap"' \
    -e 'end run' "$1" >/dev/null 2>&1 || true
}

# A hash of every tracked and untracked (not ignored) file under the shipped
# paths. Sorting makes it independent of whether a file is tracked, and shasum
# is allowed to fail on files deleted from the tree.
tree_fingerprint() {
  (
    cd "$REPO_ROOT"
    git ls-files -z --cached --others --exclude-standard -- "${SHIPPED_PATHS[@]}" |
      { xargs -0 shasum -a 256 2>/dev/null || true; } |
      LC_ALL=C sort | shasum -a 256 | cut -d' ' -f1
  )
}

lockfile_fingerprint() {
  { shasum -a 256 "$REPO_ROOT/$APP_LOCKFILE" 2>/dev/null || true; } | cut -d' ' -f1
}

# Two equal fingerprints mean the app would be built from the same source.
source_fingerprint() {
  echo "$(tree_fingerprint)-$(lockfile_fingerprint)"
}

source_is_dirty() {
  local changes
  changes=$(git -C "$REPO_ROOT" status --porcelain -- "${SHIPPED_PATHS[@]}")
  [ -n "$changes" ]
}

installed_field() {
  cut -d' ' -f"$1" "$INSTALLED_FILE" 2>/dev/null || true
}

installed_is_current() {
  local fingerprint="$1" recorded
  [ -e "$INSTALL_DIR/$APP_NAME" ] || return 1
  recorded=$(installed_field 1)
  [ -n "$recorded" ] && [ "$recorded" = "$fingerprint" ]
}

# Reads the marker a locked iteration leaves while it runs. Probing the lock
# itself would make a concurrent request believe a build is in progress.
build_is_running() {
  local pid
  pid=$(cat "$BUILDING_FILE" 2>/dev/null) || return 1
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

print_status() {
  local head tree="clean" installed_head installed_tree state
  head=$(git -C "$REPO_ROOT" rev-parse HEAD)
  if source_is_dirty; then
    tree="uncommitted changes"
  fi
  installed_head=$(installed_field 2)
  installed_tree=$(installed_field 3)
  if [ -z "$installed_head" ]; then
    state="not installed by this script"
  elif installed_is_current "$(source_fingerprint)"; then
    state="current"
  else
    state="stale"
  fi
  echo "Source:     $head ($tree)"
  if [ -n "$installed_head" ]; then
    echo "Installed:  $installed_head (built from a $installed_tree tree)"
  else
    echo "Installed:  unknown"
  fi
  echo "State:      $state"
  echo "App:        $INSTALL_DIR/$APP_NAME"
  if build_is_running; then
    echo "Build:      running"
  else
    echo "Build:      idle"
  fi
  echo "Log:        $LOG_FILE"
}

run_detached() {
  # shellcheck disable=SC2086
  nohup "$SCRIPT_PATH" ${IF_CHANGED:+--if-changed} >/dev/null 2>&1 &
}

# Every requester sets the pending flag before trying the lock, and can only
# fail the lock while a build holds it. The holder re-checks the flag after
# releasing, so a queued request is served unless the holder is interrupted
# or hits the iteration cap. Nothing else may take the lock.
request_build() {
  local status=0 completed=0 iterations=0
  touch "$PENDING_FILE"
  while [ -e "$PENDING_FILE" ] && [ "$iterations" -lt "$MAX_ITERATIONS" ]; do
    status=0
    # shellcheck disable=SC2086
    /usr/bin/lockf -k -s -t 0 "$LOCK_FILE" "$SCRIPT_PATH" --locked \
      ${IF_CHANGED:+--if-changed} || status=$?
    if [ "$status" -eq "$LOCK_BUSY" ]; then
      report_busy "$iterations" "$completed" || return $?
      return 0
    fi
    # The requester's result is its own build. Follow-up checks serve others.
    if [ "$iterations" -eq 0 ]; then
      completed=$status
    fi
    iterations=$((iterations + 1))
    # Follow-up iterations serve queued requests, which only ask for a check.
    IF_CHANGED=1
    case "$status" in
      0 | 1) ;;
      *) break ;;
    esac
  done
  if [ -e "$PENDING_FILE" ]; then
    echo "$(timestamp) a queued request was not served; run: $0 --if-changed" | tee -a "$LOG_FILE"
  fi
  return "$completed"
}

report_busy() {
  local iterations="$1" completed="$2"
  if [ "$iterations" -gt 0 ]; then
    # Another requester took the lock between iterations and now owns the flag.
    return "$completed"
  fi
  if [ -z "$IF_CHANGED" ]; then
    echo "A build is already running, so this forced rebuild was not started. That build checks for source changes again when it finishes. To force a rebuild, rerun once '$0 --status' shows an idle build." >&2
    return 1
  fi
  echo "$(timestamp) queued: a build is already running" >>"$LOG_FILE"
  echo "A build is already running. It checks for source changes again when it finishes. Log: $LOG_FILE"
  return 0
}

open_iteration_log() {
  # lockf passes its lock descriptor down. Close it so a lingering build
  # daemon cannot keep the lock after this iteration ends.
  exec 3>&- 4>&- 5>&- 6>&- 7>&- 8>&- 9>&-
  exec 3>&1
  exec >>"$LOG_FILE" 2>&1
}

# Only a build rotates the log, so checks that find nothing to do never push
# the last build's output out of install.log.1.
start_build_log() {
  if [ -f "$LOG_FILE" ]; then
    mv -f "$LOG_FILE" "$LOG_FILE.1"
  fi
  exec >>"$LOG_FILE" 2>&1
}

# Runs with crates/app as the working directory.
run_build() {
  if [ -n "${BRAINMAP_INSTALL_BUILD_CMD:-}" ]; then
    bash -c "$BRAINMAP_INSTALL_BUILD_CMD"
    return
  fi
  [ -d node_modules ] || fail "crates/app/node_modules is missing. Run: (cd crates/app && npm install --cache /tmp/npm-cache)"
  # The configured beforeBuildCommand is `tsc && vite build`. The install
  # bundles what dev mode runs, so it skips the type check, which belongs to
  # scripts/check.sh and must not decide whether the app can be installed.
  nice -n 10 npm run tauri build -- --bundles app \
    --config '{"build":{"beforeBuildCommand":"npx vite build"}}'
}

restore_previous_bundle() {
  local target="$INSTALL_DIR/$APP_NAME" previous="$INSTALL_DIR/.$APP_NAME.old"
  if [ ! -e "$target" ] && [ -e "$previous" ]; then
    mv "$previous" "$target"
  fi
}

install_bundle() {
  local target="$INSTALL_DIR/$APP_NAME"
  local staged="$INSTALL_DIR/.$APP_NAME.new"
  local previous="$INSTALL_DIR/.$APP_NAME.old"

  mkdir -p "$INSTALL_DIR"
  # An interrupted swap can leave the only copy of the app under the .old name.
  restore_previous_bundle
  rm -rf "$previous" "$staged"
  ditto "$BUNDLE" "$staged"

  if [ ! -e "$target" ]; then
    mv "$staged" "$target"
    return 0
  fi

  trap 'restore_previous_bundle; exit 1' INT TERM HUP
  if ! mv "$target" "$previous"; then
    rm -rf "$staged"
    fail "cannot replace $target. Check permissions (System Settings, Privacy & Security, App Management)."
  fi
  if ! mv "$staged" "$target"; then
    restore_previous_bundle
    rm -rf "$staged"
    fail "cannot move the new bundle into $INSTALL_DIR. The previous app was restored."
  fi
  trap - INT TERM HUP
  rm -rf "$previous" || echo "warning: could not remove $previous. The next install removes it."
}

# Runs in a subshell. The macOS Apps view lists every .app on disk, so the
# bundle must leave the build directory on every exit, successful or not.
build_and_install() {
  trap 'rm -rf "$BUNDLE"' EXIT
  # A bundle from an earlier build must never be mistaken for this build's output.
  rm -rf "$BUNDLE"
  cd "$APP_DIR"
  run_build
  [ -x "$BUNDLE/$APP_BINARY" ] || fail "the build did not produce $BUNDLE/$APP_BINARY"
  install_bundle
}

report_outcome() {
  local status="$1" head="$2" tree="$3" label="$4" started="$5"
  local duration=$(($(date +%s) - started))
  if [ "$status" -eq 0 ]; then
    tell "$(timestamp) result=installed head=$head tree=$tree duration=${duration}s app=$INSTALL_DIR/$APP_NAME"
    notify "BrainMap updated to $label. Relaunch to load it."
    return 0
  fi
  tell "$(timestamp) result=failed head=$head tree=$tree duration=${duration}s log=$LOG_FILE"
  notify "BrainMap build failed. See $LOG_FILE"
  return 1
}

run_locked_iteration() {
  echo $$ >"$BUILDING_FILE"
  trap 'rm -f "$BUILDING_FILE"' EXIT
  rm -f "$PENDING_FILE"
  open_iteration_log
  # Bash defers a trap until the build subshell returns. A signal that only
  # reaches this process therefore cannot stop the build, and a build that
  # still succeeds is recorded as installed.
  local interrupted=""
  trap 'interrupted=1' INT TERM

  local head tree_part tree="clean" label started status
  started=$(date +%s)
  head=$(git -C "$REPO_ROOT" rev-parse HEAD)
  tree_part=$(tree_fingerprint)
  label=$(short "$head")
  if source_is_dirty; then
    tree="dirty"
    label="$label + uncommitted changes"
  fi

  if [ -n "$IF_CHANGED" ] && installed_is_current "$tree_part-$(lockfile_fingerprint)"; then
    tell "$(timestamp) result=current head=$head tree=$tree"
    return 0
  fi

  start_build_log
  tell "$(timestamp) building head=$head tree=$tree log=$LOG_FILE"
  # A subshell outside any conditional keeps errexit active for every build step.
  # fd 3 is the caller's stdout. Closing it for the build keeps a lingering
  # build daemon from holding the caller's pipe open.
  set +e
  (
    set -e
    build_and_install
  ) 3>&-
  status=$?
  set -e

  if [ "$status" -ne 0 ] && [ -n "$interrupted" ]; then
    tell "$(timestamp) result=interrupted head=$head tree=$tree"
    exit 130
  fi
  if [ "$status" -eq 0 ]; then
    # The tree was hashed before the build, so edits made during it count as
    # changes. The lockfile is hashed now, because cargo rewrites it.
    printf '%s %s %s\n' "$tree_part-$(lockfile_fingerprint)" "$head" "$tree" >"$INSTALLED_FILE"
  fi
  report_outcome "$status" "$head" "$tree" "$label" "$started"
}

main() {
  parse_args "$@"
  [ "$(uname)" = "Darwin" ] || fail "install-app.sh supports macOS only"
  mkdir -p "$STATE_DIR"

  case "$MODE" in
    status) print_status ;;
    locked) run_locked_iteration ;;
    *)
      if [ -n "$BACKGROUND" ]; then
        run_detached
      else
        request_build
      fi
      ;;
  esac
}

# Bash reads a script as it runs. Keeping the exit on the same line means an
# edit to this file during a long build cannot inject commands after main.
main "$@"; exit $?
