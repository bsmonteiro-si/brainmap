# App installer follow-ups from the final review

Suggestions left open by `.claude/reviews/code/install-app-auto-update-review-1-pass-4.md` on 2026-11-27. None is a known defect in normal use.

- `MAX_ITERATIONS` in `request_build` counts successful iterations too, so the eleventh request of an unbroken chain of queued requests is left unserved (the script prints and logs "a queued request was not served"). Counting only consecutive failing iterations keeps the loop bounded without that cutoff. The reviewer verified a candidate fix against the suite.
- Two behaviors have no test: the "queued request was not served" notice, and a failing `git ls-files` stopping the iteration in `tree_fingerprint`. Candidate cases are in the review file.
- `source_is_dirty` reads a failing `git status` as clean, because both call sites are `if` conditions. Only the clean or dirty label is affected. A locked iteration that dies on a git failure leaves no `result=` line and no notification.
- The unserved notice pipes through `tee` under `pipefail`, so a caller that closed stdout gets exit status 141 on that path.
- A build that regenerates a tracked file (for example `crates/app/src-tauri/gen/schemas/` after a capability change) is followed by one redundant rebuild, because the tree is fingerprinted before the build. Say so in a comment or fingerprint again after the build when the tree was not edited meanwhile.
