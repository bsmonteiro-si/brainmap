import { useWorkspaceStore, hasNewReadFailures } from "../../stores/workspaceStore";

const MAX_LISTED = 5;

/** Lists the files whose current content the workspace could not read. Stays
 * until they are read or the user dismisses it: the notes in them are missing
 * from the graph, or are shown in an older version that cannot be edited. */
export function ReadFailureBanner() {
  const info = useWorkspaceStore((s) => s.info);
  const dismissed = useWorkspaceStore((s) => s.dismissedReadFailures);
  const busy = useWorkspaceStore((s) => s.isLoading || s.switchInProgress);
  const retry = useWorkspaceStore((s) => s.retryReadFailures);
  const dismiss = useWorkspaceStore((s) => s.dismissReadFailures);

  if (!info || !hasNewReadFailures(info, dismissed)) return null;

  const failures = info.read_failures;
  const count = failures.length;
  return (
    <div className="read-failure-banner">
      <details className="read-failure-details">
        <summary>
          <span role="alert">
            {count === 1 ? "1 file could not be read" : `${count} files could not be read`}
            {". If they are in a cloud folder, check that its app is running."}
          </span>
        </summary>
        <ul>
          {failures.slice(0, MAX_LISTED).map((f) => (
            <li key={f.path}>
              {f.path}: {f.error}
              {f.stale && " (showing the version loaded before, read-only)"}
            </li>
          ))}
          {count > MAX_LISTED && <li>and {count - MAX_LISTED} more</li>}
        </ul>
      </details>
      <button type="button" onClick={retry} disabled={busy}>
        {busy ? "Trying..." : "Try again"}
      </button>
      <button type="button" onClick={dismiss}>Dismiss</button>
    </div>
  );
}
