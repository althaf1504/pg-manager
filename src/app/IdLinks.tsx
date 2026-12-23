/* Buttons that open an ID photo in a new tab. Each click makes a fresh link that works for one minute. */
export default function IdLinks({ files, missing }: { files: string[]; missing: string }) {
  if (!files.length) return <p className="note" style={{ margin: 0 }}>{missing}</p>;
  return (
    <div className="row">
      {files.map(p => <a key={p} className="btn" href={`/id-photo/${p}`} target="_blank" rel="noopener noreferrer">Open ID {p.endsWith("/back") ? "back" : "front"}</a>)}
    </div>
  );
}
