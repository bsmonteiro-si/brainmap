---
type: debt
area: e2e
source: table checkboxes, 2026-12-26
---

`tests/e2e/table-save-and-open.spec.ts` fails with and without the table checkbox change (runs on 2026-12-26). It times out at "the edited cell to scroll into view": the cursor is in the table, but `scrollTop` stays 0. The cause was not investigated. Until it is fixed, the spec does not guard the auto-save scroll regression it was written for.
