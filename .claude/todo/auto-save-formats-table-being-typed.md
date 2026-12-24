# Auto-save formats a table while a row is being typed

Found on 2026-12-24 by the code review of the table fixes, reproduced in a scratch test.

A save formats every table, including the one the cursor is in, and closes an unfinished row with the missing pipes. In a three-column table, typing `| a | b`, pausing for 1.5 s, then typing ` | c |`, Enter twice and `Text` leaves `Text   |     |` in the file: the added pipes stay after the cursor and move to the next line. If another table row follows, they close that row correctly. A delimiter row written as `:---:` can also lose its alignment when the save lands inside it, because an unfinished `:--` is rewritten as `---`. Two saves inside the row can also leave the table invalid.

The formatter accepts a delimiter row with a blank or unfinished extra cell, which such a save leaves behind. If the data rows of that table are wider than the header, formatting drops their extra cells, as it already does under a normal delimiter row.

## Proposal

Skip the table that holds the cursor when auto-save formats, and format it on a later save. This is a product decision: a table the user leaves without another edit would stay unformatted unless leaving it triggers formatting. The expectations in `tests/e2e/table-save-and-open.spec.ts` change with it.
