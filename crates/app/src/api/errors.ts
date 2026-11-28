/** Machine-readable prefix used by `handle_read_plain_file` on the Rust side
 * when a file exceeds `MAX_PLAIN_FILE_SIZE_BYTES`. Kept in sync with
 * `crates/app/src-tauri/src/handlers.rs::PLAIN_FILE_TOO_LARGE_TAG`.
 */
export const PLAIN_FILE_TOO_LARGE_TAG = "PLAIN_FILE_TOO_LARGE";

/** Machine-readable prefix used by `handle_read_csv_file` on the Rust side
 * when a CSV exceeds `MAX_CSV_FILE_SIZE_BYTES`. Kept in sync with
 * `crates/app/src-tauri/src/handlers.rs::CSV_FILE_TOO_LARGE_TAG`.
 */
export const CSV_FILE_TOO_LARGE_TAG = "CSV_FILE_TOO_LARGE";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function isPlainFileTooLargeError(err: unknown): boolean {
  return errorMessage(err).includes(PLAIN_FILE_TOO_LARGE_TAG);
}

/** Strip the tag prefix from a `PLAIN_FILE_TOO_LARGE: ...` error to get the
 * user-facing message. Returns the raw string unchanged if the prefix is absent.
 */
export function extractPlainFileErrorMessage(err: unknown): string {
  const raw = errorMessage(err);
  const prefix = `${PLAIN_FILE_TOO_LARGE_TAG}: `;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

export function isCsvFileTooLargeError(err: unknown): boolean {
  return errorMessage(err).includes(CSV_FILE_TOO_LARGE_TAG);
}

export function extractCsvFileErrorMessage(err: unknown): string {
  const raw = errorMessage(err);
  const prefix = `${CSV_FILE_TOO_LARGE_TAG}: `;
  return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}
