#!/usr/bin/env bash
#
# Tests for scripts/install-app.sh and the .githooks/post-commit hook.
#
# Every case builds its own throwaway git repository in a temp directory and
# uses a stubbed build command, so the suite never touches /Applications,
# ~/.brainmap, or the repository it is run from, and finishes in about two minutes.
#
# Usage: ./scripts/install-app.test.sh
#
# Each case asserts end state on disk: the installed bundle's marker file
# (copied by the stub from the tree it built), the record of what is
# installed, the number of stub invocations, and the log.

set -uo pipefail

if [ "$(uname)" != "Darwin" ]; then
  echo "install-app tests skipped: macOS only"
  exit 0
fi

# When this runs from a git hook, git's environment would redirect every
# `git -C` below to the repository that triggered the hook.
# shellcheck disable=SC2046
unset $(git rev-parse --local-env-vars 2>/dev/null)
unset BRAINMAP_SKIP_APP_INSTALL

SOURCE_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# Everything below deletes paths under SANDBOX, so an empty or unexpected
# value must stop the run before any cleanup can act on it.
SANDBOX="$(mktemp -d "${TMPDIR:-/tmp}/brainmap-install-test-XXXXXX")" || exit 1
[ -n "$SANDBOX" ] && [ -d "$SANDBOX" ] || exit 1
SANDBOX="$(cd "$SANDBOX" && pwd -P)" || exit 1
case "$SANDBOX" in
  */brainmap-install-test-*) ;;
  *)
    echo "refusing to use sandbox path '$SANDBOX'" >&2
    exit 1
    ;;
esac
REPO="$SANDBOX/repo"
CONTROL="$SANDBOX/control"
INSTALL="$SANDBOX/install"
STATE="$SANDBOX/state"
APP="$INSTALL/BrainMap.app"
SCRIPT="$REPO/scripts/install-app.sh"
BUNDLE="$REPO/crates/app/src-tauri/target/release/bundle/macos/BrainMap.app"

export BRAINMAP_INSTALL_DIR="$INSTALL"
export BRAINMAP_INSTALL_STATE_DIR="$STATE"
export BRAINMAP_INSTALL_NOTIFY=0
export BRAINMAP_INSTALL_BUILD_CMD="'$CONTROL/stub-build.sh'"
export STUB_CONTROL="$CONTROL"

PASSED=0
FAILED=0

cleanup() {
  wait_idle 30 || true
  chmod -R u+rwx "$SANDBOX" 2>/dev/null || true
  rm -rf "$SANDBOX"
}
trap cleanup EXIT

pass() {
  PASSED=$((PASSED + 1))
  echo "  ok    $1"
}

fail() {
  FAILED=$((FAILED + 1))
  echo "  FAIL  $1"
}

check() {
  local description="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    pass "$description"
  else
    fail "$description"
  fi
}

check_equals() {
  local description="$1" expected="$2" actual="$3"
  if [ "$expected" = "$actual" ]; then
    pass "$description"
  else
    fail "$description (expected '$expected', got '$actual')"
  fi
}

build_count() {
  if [ -f "$CONTROL/builds" ]; then
    wc -l <"$CONTROL/builds" | tr -d ' '
  else
    echo 0
  fi
}

installed_marker() {
  cat "$APP/Contents/marker.txt" 2>/dev/null || echo "<none>"
}

# Fields of the installed record: 1 fingerprint, 2 HEAD, 3 clean or dirty.
installed_record() {
  cut -d' ' -f"$1" "$STATE/installed" 2>/dev/null || echo "<none>"
}

head_commit() {
  git -C "$REPO" rev-parse HEAD
}

build_is_running() {
  local pid
  pid=$(cat "$STATE/building" 2>/dev/null) || return 1
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

# Idle means no queued request and no live build. This reads the marker file
# and never probes the lock, because a probe would make a concurrent request
# believe a build is running.
wait_idle() {
  local deadline=$((SECONDS + ${1:-20}))
  while [ "$SECONDS" -lt "$deadline" ]; do
    if [ ! -e "$STATE/pending" ] && ! build_is_running; then
      return 0
    fi
    sleep 0.1
  done
  return 1
}

wait_for_build_count() {
  local expected="$1" deadline=$((SECONDS + 20))
  while [ "$SECONDS" -lt "$deadline" ]; do
    [ "$(build_count)" -ge "$expected" ] && return 0
    sleep 0.1
  done
  return 1
}

wait_for_log() {
  local pattern="$1" deadline=$((SECONDS + 20))
  while [ "$SECONDS" -lt "$deadline" ]; do
    grep -q "$pattern" "$STATE/install.log" 2>/dev/null && return 0
    sleep 0.1
  done
  return 1
}

install_now() {
  "$SCRIPT" "$@" >/dev/null 2>&1
}

# Commits a new value at the given path. The hook runs unless the caller
# sets BRAINMAP_SKIP_APP_INSTALL=1.
commit_change() {
  local path="$1" content="$2"
  mkdir -p "$(dirname "$REPO/$path")"
  echo "$content" >"$REPO/$path"
  git -C "$REPO" add "$path"
  git -C "$REPO" commit --quiet -m "change $path to $content"
}

quiet_commit_change() {
  BRAINMAP_SKIP_APP_INSTALL=1 commit_change "$@"
}

write_stub() {
  cat >"$CONTROL/stub-build.sh" <<'STUB'
#!/usr/bin/env bash
# Stands in for `tauri build`. Runs in crates/app of the repository under test.
set -euo pipefail
echo build >>"$STUB_CONTROL/builds"
fail_this_run=""
if [ -f "$STUB_CONTROL/fail-once" ]; then
  rm -f "$STUB_CONTROL/fail-once"
  fail_this_run=1
fi
if [ -f "$STUB_CONTROL/sleep" ]; then
  sleep "$(cat "$STUB_CONTROL/sleep")"
fi
if [ -n "$fail_this_run" ] || [ -f "$STUB_CONTROL/fail-always" ]; then
  echo "stub build failed on purpose" >&2
  exit 1
fi
if [ -f "$STUB_CONTROL/no-bundle" ]; then
  exit 0
fi
if [ -f "$STUB_CONTROL/rewrite-lockfile" ]; then
  mkdir -p src-tauri
  cp "$STUB_CONTROL/rewrite-lockfile" src-tauri/Cargo.lock
fi
if [ -f "$STUB_CONTROL/leave-process" ]; then
  sleep "$(cat "$STUB_CONTROL/leave-process")" &
fi
bundle="src-tauri/target/release/bundle/macos/BrainMap.app"
mkdir -p "$bundle/Contents/MacOS"
cp marker.txt "$bundle/Contents/marker.txt"
printf '#!/bin/sh\nexit 0\n' >"$bundle/Contents/MacOS/brainmap-app"
chmod +x "$bundle/Contents/MacOS/brainmap-app"
if [ -f "$STUB_CONTROL/unreadable-file" ]; then
  echo secret >"$bundle/Contents/unreadable"
  chmod 000 "$bundle/Contents/unreadable"
fi
STUB
  chmod +x "$CONTROL/stub-build.sh"
}

# Starts a case: a brand-new repository with one commit, hooks active, and
# nothing installed.
begin() {
  echo
  echo "$1"
  wait_idle 30 || true
  chmod -R u+rwx "$SANDBOX" 2>/dev/null || true
  rm -rf "$REPO" "$CONTROL" "$INSTALL" "$STATE" "$SANDBOX/linked" "$SANDBOX/other"
  mkdir -p "$CONTROL" "$REPO/scripts" "$REPO/crates/app" "$REPO/crates/core" "$REPO/docs"
  write_stub

  git init --quiet --initial-branch=main "$REPO"
  git -C "$REPO" config user.name "install-app test"
  git -C "$REPO" config user.email "install-app-test@example.invalid"
  git -C "$REPO" config commit.gpgsign false
  # Mirrors the real repository: an absolute hooks path shared by every worktree.
  git -C "$REPO" config core.hooksPath "$REPO/.git/hooks"

  cp "$SOURCE_ROOT/scripts/install-app.sh" "$REPO/scripts/install-app.sh"
  cp -R "$SOURCE_ROOT/.githooks" "$REPO/.githooks"
  echo "v1" >"$REPO/crates/app/marker.txt"
  echo "core v1" >"$REPO/crates/core/lib.rs"
  echo "[workspace]" >"$REPO/Cargo.toml"
  echo "docs v1" >"$REPO/docs/notes.md"
  printf 'target/\nCargo.lock\n' >"$REPO/.gitignore"
  git -C "$REPO" add -A
  BRAINMAP_SKIP_APP_INSTALL=1 git -C "$REPO" commit --quiet -m "initial"

  ln -sf ../../.githooks/post-commit "$REPO/.git/hooks/post-commit"
  ln -sf ../../.githooks/post-commit "$REPO/.git/hooks/post-merge"
}

test_fresh_install() {
  begin "fresh install from a clean tree"
  install_now
  check_equals "exit status is 0" 0 $?
  check_equals "bundle holds the committed marker" "v1" "$(installed_marker)"
  check "bundle binary is executable" test -x "$APP/Contents/MacOS/brainmap-app"
  check_equals "the record names HEAD" "$(head_commit)" "$(installed_record 2)"
  check_equals "the record says the tree was clean" "clean" "$(installed_record 3)"
  check "no staged bundle left behind" test ! -e "$INSTALL/.BrainMap.app.new"
  check "no previous bundle left behind" test ! -e "$INSTALL/.BrainMap.app.old"
  check "no bundle left in the build directory" test ! -e "$BUNDLE"
  check "log records the install" grep -q "result=installed" "$STATE/install.log"
}

test_reinstall_swaps_content() {
  begin "reinstall over an existing bundle"
  install_now
  quiet_commit_change crates/app/marker.txt "v2"
  install_now
  check_equals "bundle holds the new marker" "v2" "$(installed_marker)"
  check_equals "the record names HEAD" "$(head_commit)" "$(installed_record 2)"
  check "no previous bundle left behind" test ! -e "$INSTALL/.BrainMap.app.old"
  check "the previous run's log is kept" grep -q "result=installed" "$STATE/install.log.1"
}

test_uncommitted_changes_are_installed() {
  begin "uncommitted changes are part of the build"
  install_now
  echo "uncommitted" >"$REPO/crates/app/marker.txt"
  install_now
  check_equals "bundle holds the uncommitted marker" "uncommitted" "$(installed_marker)"
  check_equals "the record says the tree was dirty" "dirty" "$(installed_record 3)"
  check "no bundle left in the build directory" test ! -e "$BUNDLE"
}

test_failed_build_keeps_installed_app() {
  begin "failed build"
  install_now
  local record_before
  record_before="$(cat "$STATE/installed")"
  quiet_commit_change crates/app/marker.txt "v2-broken"
  touch "$CONTROL/fail-always"
  install_now
  check "exit status is non-zero" test $? -ne 0
  check_equals "installed bundle is unchanged" "v1" "$(installed_marker)"
  check_equals "the record is unchanged" "$record_before" "$(cat "$STATE/installed")"
  check "log records the failure" grep -q "result=failed" "$STATE/install.log"
  check "log holds the build's error output" grep -q "stub build failed on purpose" "$STATE/install.log"
}

test_build_without_bundle_fails() {
  begin "a build that exits 0 without producing a bundle"
  install_now
  quiet_commit_change crates/app/marker.txt "v2"
  touch "$CONTROL/no-bundle"
  install_now
  check "exit status is non-zero" test $? -ne 0
  check_equals "installed bundle is unchanged" "v1" "$(installed_marker)"
  check "log names the missing bundle" grep -q "did not produce" "$STATE/install.log"
}

test_stale_bundle_is_never_installed() {
  begin "a stale bundle in the build directory"
  install_now
  mkdir -p "$BUNDLE/Contents/MacOS"
  echo "stale" >"$BUNDLE/Contents/marker.txt"
  printf '#!/bin/sh\n' >"$BUNDLE/Contents/MacOS/brainmap-app"
  chmod +x "$BUNDLE/Contents/MacOS/brainmap-app"
  touch "$CONTROL/no-bundle"
  install_now
  check "exit status is non-zero" test $? -ne 0
  check_equals "the stale bundle was not installed" "v1" "$(installed_marker)"
  check "the stale bundle is gone" test ! -e "$BUNDLE"
}

test_if_changed() {
  begin "--if-changed"
  install_now
  local before
  before="$(build_count)"

  install_now --if-changed
  check_equals "no build when nothing changed" "$before" "$(build_count)"
  check "log records the skip" grep -q "result=current" "$STATE/install.log"

  quiet_commit_change docs/notes.md "docs v2"
  install_now --if-changed
  check_equals "no build after a docs-only commit" "$before" "$(build_count)"

  quiet_commit_change crates/core/lib.rs "core v2"
  install_now --if-changed
  check_equals "one build after a commit under crates/core" "$((before + 1))" "$(build_count)"

  quiet_commit_change Cargo.toml "[workspace] # v2"
  install_now --if-changed
  check_equals "one build after a commit to the root Cargo.toml" "$((before + 2))" "$(build_count)"

  echo "edited" >"$REPO/crates/app/marker.txt"
  install_now --if-changed
  check_equals "one build after an uncommitted edit" "$((before + 3))" "$(build_count)"
  check_equals "the uncommitted edit is installed" "edited" "$(installed_marker)"

  echo "new file" >"$REPO/crates/app/untracked.ts"
  install_now --if-changed
  check_equals "one build after adding an untracked file" "$((before + 4))" "$(build_count)"

  install_now --if-changed
  check_equals "no build when the dirty tree is unchanged" "$((before + 4))" "$(build_count)"

  rm -rf "$APP"
  install_now --if-changed
  check "rebuilds when the installed app is missing" test -x "$APP/Contents/MacOS/brainmap-app"

  local count
  count="$(build_count)"
  echo "garbage" >"$STATE/installed"
  install_now --if-changed
  check_equals "rebuilds when the record is unreadable" "$((count + 1))" "$(build_count)"
}

test_commits_with_a_dirty_tree() {
  begin "commits while uncommitted changes exist"
  echo "work in progress" >"$REPO/crates/app/marker.txt"
  install_now
  local before
  before="$(build_count)"

  commit_change docs/notes.md "docs v2"
  wait_for_log "result=current head=$(head_commit)"
  wait_idle 20
  check_equals "a docs-only commit does not rebuild" "$before" "$(build_count)"
  check_equals "the uncommitted work stays installed" "work in progress" "$(installed_marker)"

  commit_change crates/core/lib.rs "core v2"
  wait_for_log "result=installed head=$(head_commit)"
  wait_idle 20
  check_equals "a commit to shipped code rebuilds once" "$((before + 1))" "$(build_count)"
  check_equals "the rebuild still contains the uncommitted work" "work in progress" "$(installed_marker)"
  check_equals "the record says the tree was dirty" "dirty" "$(installed_record 3)"

  git -C "$REPO" add crates/app/marker.txt
  git -C "$REPO" commit --quiet -m "commit the work in progress"
  wait_for_log "result=current head=$(head_commit)"
  wait_idle 20
  check_equals "committing the same content does not rebuild" "$((before + 1))" "$(build_count)"
  check "--status reports current" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"
}

test_coalescing() {
  begin "requests during a build are coalesced"
  install_now
  local before
  before="$(build_count)"
  quiet_commit_change crates/app/marker.txt "v2"
  echo 4 >"$CONTROL/sleep"

  "$SCRIPT" --background
  wait_for_build_count "$((before + 1))"
  check "--status reports a running build" bash -c "'$SCRIPT' --status | grep -q 'Build: *running'"
  quiet_commit_change crates/app/marker.txt "v3"

  install_now --if-changed
  check_equals "a queued request exits 0" 0 $?
  install_now --if-changed
  check "queued requests returned while the first build is still running" build_is_running

  wait_idle 20
  rm -f "$CONTROL/sleep"
  check_equals "two queued requests cause exactly one more build" "$((before + 2))" "$(build_count)"
  check_equals "the rebuild installed the newest commit" "v3" "$(installed_marker)"
  check_equals "the record names HEAD" "$(head_commit)" "$(installed_record 2)"
  check "the log has no NUL bytes" bash -c "tr -d '\\000' <'$STATE/install.log' | cmp -s - '$STATE/install.log'"
  check "--status reports an idle build" bash -c "'$SCRIPT' --status | grep -q 'Build: *idle'"
}

test_queued_request_without_changes_does_not_rebuild() {
  begin "a queued request only asks for a check"
  install_now
  local before
  before="$(build_count)"
  echo 4 >"$CONTROL/sleep"

  "$SCRIPT" --background
  wait_for_build_count "$((before + 1))"
  install_now --if-changed

  wait_idle 20
  rm -f "$CONTROL/sleep"
  check_equals "the forced build ran once and the follow-up found nothing to do" "$((before + 1))" "$(build_count)"
  check "the follow-up logged that the app is current" grep -q "result=current" "$STATE/install.log"
}

test_forced_request_during_build_is_refused() {
  begin "a forced rebuild requested during a build"
  install_now
  local before output status
  before="$(build_count)"
  echo 4 >"$CONTROL/sleep"

  "$SCRIPT" --background
  wait_for_build_count "$((before + 1))"
  output="$("$SCRIPT" 2>&1)"
  status=$?
  check "exit status is non-zero" test "$status" -ne 0
  check "the message says the rebuild was not started" bash -c "echo '$output' | grep -q 'was not started'"

  wait_idle 20
  rm -f "$CONTROL/sleep"
  check_equals "no extra build ran" "$((before + 1))" "$(build_count)"
}

test_failed_build_still_runs_queued_request() {
  begin "a failed build does not drop a queued request"
  install_now
  local before
  before="$(build_count)"
  quiet_commit_change crates/app/marker.txt "v2"
  echo 4 >"$CONTROL/sleep"
  touch "$CONTROL/fail-once"

  "$SCRIPT" --background
  wait_for_build_count "$((before + 1))"
  install_now --if-changed

  wait_idle 20
  rm -f "$CONTROL/sleep"
  check_equals "the queued build ran after the failure" "$((before + 2))" "$(build_count)"
  check_equals "the queued build installed HEAD" "v2" "$(installed_marker)"
  check "the failed run's log was rotated, not lost" grep -q "result=failed" "$STATE/install.log.1"
}

test_swap_recovery() {
  begin "leftovers from an interrupted swap"
  install_now
  quiet_commit_change crates/app/marker.txt "v2"

  mv "$APP" "$INSTALL/.BrainMap.app.old"
  install_now
  check_equals "install succeeds when only the previous bundle exists" "v2" "$(installed_marker)"
  check "the previous bundle is gone" test ! -e "$INSTALL/.BrainMap.app.old"

  quiet_commit_change crates/app/marker.txt "v3"
  mkdir -p "$INSTALL/.BrainMap.app.old/Contents" "$INSTALL/.BrainMap.app.new/Contents"
  echo "stale" >"$INSTALL/.BrainMap.app.new/Contents/stale.txt"
  install_now
  check_equals "install succeeds with stale staging directories" "v3" "$(installed_marker)"
  check "content of the stale staged bundle is not installed" test ! -e "$APP/Contents/stale.txt"
  check "the stale previous bundle is removed, not nested into" test ! -e "$INSTALL/.BrainMap.app.old"
  check "the stale staged bundle is gone" test ! -e "$INSTALL/.BrainMap.app.new"
  check "the installed bundle has no nested bundle" test ! -e "$APP/BrainMap.app"
}

test_orphaned_bundle_is_restored_when_staging_fails() {
  begin "the only copy of the app sits under the .old name and staging fails"
  install_now
  quiet_commit_change crates/app/marker.txt "v2"
  mv "$APP" "$INSTALL/.BrainMap.app.old"
  touch "$CONTROL/unreadable-file"
  install_now
  check "exit status is non-zero" test $? -ne 0
  check_equals "the previous app is back under its real name" "v1" "$(installed_marker)"
  check "no bundle left in the build directory" test ! -e "$BUNDLE"
}

test_failed_install_cleans_the_build_directory() {
  begin "the install directory rejects the new bundle"
  install_now
  quiet_commit_change crates/app/marker.txt "v2"
  chmod a-w "$INSTALL"
  install_now
  local status=$?
  chmod u+w "$INSTALL"
  check "exit status is non-zero" test "$status" -ne 0
  check_equals "the installed app is unchanged" "v1" "$(installed_marker)"
  check "no bundle left in the build directory" test ! -e "$BUNDLE"
  install_now
  check_equals "the next run installs normally" "v2" "$(installed_marker)"
}

test_hooks_run_by_git() {
  begin "hooks run by git"
  install_now
  local before
  before="$(build_count)"

  commit_change crates/app/marker.txt "v2"
  wait_for_log "result=installed head=$(head_commit)"
  wait_idle 20
  check_equals "a commit touching crates/app installs the new build" "v2" "$(installed_marker)"
  check_equals "exactly one build ran" "$((before + 1))" "$(build_count)"

  commit_change docs/notes.md "docs v2"
  wait_for_log "result=current head=$(head_commit)"
  wait_idle 20
  check_equals "a docs-only commit does not rebuild" "$((before + 1))" "$(build_count)"

  BRAINMAP_SKIP_APP_INSTALL=1 commit_change crates/app/marker.txt "v3"
  sleep 1
  wait_idle 20
  check_equals "BRAINMAP_SKIP_APP_INSTALL=1 skips the build" "$((before + 1))" "$(build_count)"

  commit_change docs/notes.md "docs v3"
  wait_for_log "result=installed head=$(head_commit)"
  wait_idle 20
  check_equals "the next commit catches up on the skipped change" "v3" "$(installed_marker)"
  before="$(build_count)"

  git -C "$REPO" checkout --quiet -b side
  commit_change crates/app/marker.txt "side"
  sleep 1
  wait_idle 20
  check_equals "a commit on another branch does not build" "$before" "$(build_count)"

  # The linked worktree holds main while the main worktree is parked elsewhere,
  # so only the worktree guard can stop this commit from building.
  git -C "$REPO" checkout --quiet side
  git -C "$REPO" worktree add --quiet "$SANDBOX/linked" main
  echo "linked" >"$SANDBOX/linked/crates/app/marker.txt"
  git -C "$SANDBOX/linked" commit --quiet -am "linked worktree change on main"
  sleep 1
  wait_idle 20
  check_equals "a commit on main in a linked worktree does not build" "$before" "$(build_count)"
  check_equals "the installed app is untouched" "v3" "$(installed_marker)"
}

test_post_merge() {
  begin "post-merge"
  install_now
  local before
  before="$(build_count)"
  BRAINMAP_SKIP_APP_INSTALL=1 git -C "$REPO" checkout --quiet -b topic
  quiet_commit_change crates/core/lib.rs "core from topic"
  quiet_commit_change crates/app/marker.txt "topic"
  git -C "$REPO" checkout --quiet main

  git -C "$REPO" merge --quiet --ff-only topic
  wait_for_log "result=installed head=$(head_commit)"
  wait_idle 20
  check_equals "a fast-forward merge into main rebuilds once" "$((before + 1))" "$(build_count)"
  check_equals "the merged change is installed" "topic" "$(installed_marker)"
}

test_status() {
  begin "--status"
  check "reports that nothing was installed by the script" bash -c "'$SCRIPT' --status | grep -q 'not installed by this script'"
  install_now
  check "reports current after an install" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"
  quiet_commit_change crates/app/marker.txt "v2"
  check "reports stale after a source change" bash -c "'$SCRIPT' --status | grep -q 'State: *stale'"
  echo "edited" >"$REPO/crates/app/marker.txt"
  check "reports uncommitted changes in the source" bash -c "'$SCRIPT' --status | grep -q 'uncommitted changes'"
  check "--status leaves no queued request behind" test ! -e "$STATE/pending"
}

test_inherited_git_environment() {
  begin "git hook environment inherited from another repository"
  local other="$SANDBOX/other" other_head other_config
  git init --quiet --initial-branch=main "$other"
  git -C "$other" config user.name "other"
  git -C "$other" config user.email "other@example.invalid"
  mkdir -p "$other/crates/app"
  echo "other repository" >"$other/crates/app/marker.txt"
  git -C "$other" add -A
  git -C "$other" commit --quiet -m "other"
  other_head="$(git -C "$other" rev-parse HEAD)"
  other_config="$(cat "$other/.git/config")"

  GIT_DIR="$other/.git" GIT_WORK_TREE="$other" GIT_INDEX_FILE="$other/.git/index" "$SCRIPT" >/dev/null 2>&1
  check_equals "exit status is 0" 0 $?
  check_equals "the script built its own repository" "v1" "$(installed_marker)"
  check_equals "the record names its own HEAD" "$(head_commit)" "$(installed_record 2)"
  check_equals "the other repository's HEAD is unchanged" "$other_head" "$(git -C "$other" rev-parse HEAD)"
  check_equals "the other repository's config is unchanged" "$other_config" "$(cat "$other/.git/config")"
}

test_closed_stdout() {
  begin "the caller closes stdout early"
  "$SCRIPT" 2>/dev/null | true
  check_equals "exit status is 0" 0 "${PIPESTATUS[0]}"
  check_equals "the app is installed" "v1" "$(installed_marker)"
  check "log records the install" grep -q "result=installed" "$STATE/install.log"
}

test_deleted_tracked_file() {
  begin "a tracked file deleted from the working tree"
  install_now
  local before
  before="$(build_count)"
  rm "$REPO/crates/core/lib.rs"
  install_now --if-changed
  check_equals "exit status is 0" 0 $?
  check_equals "the deletion triggers one build" "$((before + 1))" "$(build_count)"
  check "log records the install" grep -q "result=installed" "$STATE/install.log"
  check "--status reports current" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"
}

test_ignored_files_do_not_trigger() {
  begin "ignored files under a shipped path"
  mkdir -p "$REPO/crates/app/target"
  echo "cache v1" >"$REPO/crates/app/target/cache.bin"
  install_now
  local before
  before="$(build_count)"
  echo "cache v2" >"$REPO/crates/app/target/cache.bin"
  install_now --if-changed
  check_equals "a change to an ignored file does not rebuild" "$before" "$(build_count)"
  check_equals "the record says the tree was clean" "clean" "$(installed_record 3)"
}

test_lockfile_change_triggers() {
  begin "the app's git-ignored lockfile"
  mkdir -p "$REPO/crates/app/src-tauri"
  echo "lock v1" >"$REPO/crates/app/src-tauri/Cargo.lock"
  install_now
  local before
  before="$(build_count)"
  install_now --if-changed
  check_equals "no build while the lockfile is unchanged" "$before" "$(build_count)"
  echo "lock v2" >"$REPO/crates/app/src-tauri/Cargo.lock"
  install_now --if-changed
  check_equals "a lockfile change rebuilds once" "$((before + 1))" "$(build_count)"
}

test_changes_outside_shipped_paths() {
  begin "uncommitted changes outside the shipped paths"
  echo "draft" >"$REPO/docs/notes.md"
  install_now
  check_equals "the record says the tree was clean" "clean" "$(installed_record 3)"
  check "--status calls the source clean" bash -c "'$SCRIPT' --status | grep -q '^Source:.*(clean)'"
}

test_staging_and_committing_installed_work() {
  begin "staging and committing work that is already installed"
  echo "new feature" >"$REPO/crates/app/feature.ts"
  install_now
  local before
  before="$(build_count)"

  git -C "$REPO" add crates/app/feature.ts
  check "--status still reports current after git add" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"

  git -C "$REPO" commit --quiet -m "commit the installed feature"
  wait_for_log "result=current head=$(head_commit)"
  wait_idle 20
  check_equals "committing it does not rebuild" "$before" "$(build_count)"
}

test_foreground_output() {
  begin "a foreground run reports to the caller"
  local output
  output="$("$SCRIPT" 2>&1)"
  check "prints the start of the build" bash -c "echo '$output' | grep -q ' building head='"
  check "prints the outcome" bash -c "echo '$output' | grep -q 'result=installed'"
}

test_failed_forced_build_reports_failure_despite_follow_up() {
  begin "a failed forced rebuild followed by a queued check"
  install_now
  local before pid
  before="$(build_count)"
  echo 4 >"$CONTROL/sleep"
  touch "$CONTROL/fail-once"

  "$SCRIPT" >/dev/null 2>&1 &
  pid=$!
  wait_for_build_count "$((before + 1))"
  install_now --if-changed
  wait "$pid"
  check "the forced run exits non-zero" test $? -ne 0
  rm -f "$CONTROL/sleep"
  check_equals "the installed app is unchanged" "v1" "$(installed_marker)"
}

test_signal_to_the_published_pid() {
  begin "TERM sent to the PID in the building file during a build that succeeds"
  install_now
  local before
  before="$(build_count)"
  quiet_commit_change crates/app/marker.txt "v2"
  echo 3 >"$CONTROL/sleep"

  "$SCRIPT" --background
  wait_for_build_count "$((before + 1))"
  kill -TERM "$(cat "$STATE/building")"
  wait_idle 20
  rm -f "$CONTROL/sleep"
  check_equals "the build still installs" "v2" "$(installed_marker)"
  check "the install is recorded" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"
  check "log records the install" grep -q "result=installed" "$STATE/install.log"
}

test_lockfile_rewritten_by_the_build() {
  begin "the build itself rewrites the lockfile"
  mkdir -p "$REPO/crates/app/src-tauri"
  echo "lock v1" >"$REPO/crates/app/src-tauri/Cargo.lock"
  install_now
  local before
  before="$(build_count)"
  echo "lock v2" >"$CONTROL/rewrite-lockfile"
  quiet_commit_change Cargo.toml "[workspace] # new dependency"
  install_now --if-changed
  rm -f "$CONTROL/rewrite-lockfile"
  check_equals "the manifest change builds once" "$((before + 1))" "$(build_count)"
  check "--status reports current right after the install" bash -c "'$SCRIPT' --status | grep -q 'State: *current'"
  install_now --if-changed
  check_equals "the next check does not rebuild" "$((before + 1))" "$(build_count)"
}

test_git_index_is_not_rewritten() {
  begin "the script never rewrites the git index"
  install_now
  sleep 1.1
  touch "$REPO/crates/app/marker.txt" "$REPO/crates/core/lib.rs"
  local before
  before="$(stat -f '%i %m' "$REPO/.git/index")"
  "$SCRIPT" --status >/dev/null 2>&1
  install_now --if-changed
  check_equals "the index file is untouched" "$before" "$(stat -f '%i %m' "$REPO/.git/index")"
}

test_lingering_build_process_does_not_hold_the_caller() {
  begin "a build that leaves a process behind"
  echo 8 >"$CONTROL/leave-process"
  local started output
  started=$SECONDS
  output="$("$SCRIPT" 2>&1)"
  check "the captured run returns before the leftover process exits" test "$((SECONDS - started))" -lt 5
  check "the install succeeded" bash -c "echo '$output' | grep -q 'result=installed'"
  rm -f "$CONTROL/leave-process"
  install_now
  check_equals "the lock is free for the next run" 0 $?
}

test_unknown_argument() {
  begin "an unknown argument"
  "$SCRIPT" --if-change >/dev/null 2>&1
  check_equals "exit status is 2" 2 $?
  check_equals "nothing was built" 0 "$(build_count)"
}

test_relative_hooks_path() {
  begin "hooks activated through core.hooksPath .githooks"
  rm -f "$REPO/.git/hooks/post-commit" "$REPO/.git/hooks/post-merge"
  git -C "$REPO" config core.hooksPath .githooks
  install_now
  local before
  before="$(build_count)"
  commit_change crates/app/marker.txt "v2"
  wait_for_log "result=installed head=$(head_commit)"
  wait_idle 20
  check_equals "a commit builds exactly once" "$((before + 1))" "$(build_count)"
  check_equals "the commit is installed" "v2" "$(installed_marker)"
}

test_checks_keep_the_last_build_log() {
  begin "checks that find nothing to do"
  install_now
  install_now --if-changed
  install_now --if-changed
  check "the build's log lines are still in install.log" grep -q "result=installed" "$STATE/install.log"
  check "the checks are logged after it" grep -q "result=current" "$STATE/install.log"
}

test_fresh_install
test_reinstall_swaps_content
test_uncommitted_changes_are_installed
test_failed_build_keeps_installed_app
test_build_without_bundle_fails
test_stale_bundle_is_never_installed
test_if_changed
test_commits_with_a_dirty_tree
test_coalescing
test_queued_request_without_changes_does_not_rebuild
test_forced_request_during_build_is_refused
test_failed_build_still_runs_queued_request
test_swap_recovery
test_orphaned_bundle_is_restored_when_staging_fails
test_failed_install_cleans_the_build_directory
test_hooks_run_by_git
test_post_merge
test_status
test_inherited_git_environment
test_closed_stdout
test_deleted_tracked_file
test_ignored_files_do_not_trigger
test_lockfile_change_triggers
test_changes_outside_shipped_paths
test_staging_and_committing_installed_work
test_foreground_output
test_failed_forced_build_reports_failure_despite_follow_up
test_signal_to_the_published_pid
test_lockfile_rewritten_by_the_build
test_git_index_is_not_rewritten
test_lingering_build_process_does_not_hold_the_caller
test_unknown_argument
test_relative_hooks_path
test_checks_keep_the_last_build_log

echo
echo "install-app tests: $PASSED passed, $FAILED failed"
[ "$FAILED" -eq 0 ]
