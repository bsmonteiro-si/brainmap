interface Props {
  path: string;
  message: string;
}

export function PlainFileErrorPlaceholder({ path, message }: Props) {
  const fileName = path.split("/").pop() ?? path;
  return (
    <div className="editor-panel-container">
      <div className="editor-panel">
        <div className="editor-hero">
          <h1 className="editor-hero-title">{fileName}</h1>
          <div className="meta-row">
            <span className="meta-source">{path}</span>
          </div>
        </div>
        <div className="editor-body editor-plain-error" role="alert">
          <p className="editor-plain-error-message">{message}</p>
          <p className="editor-plain-error-hint">Open this file in an external application.</p>
        </div>
      </div>
    </div>
  );
}
