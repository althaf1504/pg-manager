"use client";
import { useState } from "react";
import { LANGS, type Lang } from "@/lib/reminders";
import { markReminded, setLanguage } from "../../reminder-actions";

export type Item = {
  id: string; name: string; bed: string; phone: string; ok: boolean; wa: string; kind: "heads-up" | "overdue"; days: number;
  amount: string; lang: Lang; texts: Record<Lang, string>; last: string | null; recent: boolean;
};

/* A browser may open only one new window per tap, and WhatsApp has no "send to many" link,
   so sending is one chat per tap: Send opens the first chat, and each Next opens the following one.
   The owner presses send inside WhatsApp every time. */
export default function RemindQueue({ items }: { items: Item[] }) {
  const [picked, setPicked] = useState(() => new Set(items.filter(i => i.ok && !i.recent).map(i => i.id)));
  const [lang, setLang] = useState(() => Object.fromEntries(items.map(i => [i.id, i.lang])) as Record<string, Lang>);
  const [queue, setQueue] = useState<Item[] | null>(null);
  const [at, setAt] = useState(0);
  const [sent, setSent] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const url = (i: Item) => `${i.wa}?text=${encodeURIComponent(i.texts[lang[i.id]])}`;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const changeLang = (id: string, l: Lang) => {
    setLang(m => ({ ...m, [id]: l }));
    setLanguage(id, l).then(r => r.error && setErr("Language not saved: " + r.error)).catch(() => setErr("Language not saved"));
  };
  /* Runs inside the tap, so the browser allows the new window. */
  const open = (i: Item) => {
    window.open(url(i), "_blank", "noopener,noreferrer");
    setSent(s => [...s, i.id]);
    markReminded([i.id]).then(r => r.error && setErr("Couldn't note the reminder: " + r.error)).catch(() => setErr("Couldn't note the reminder"));
  };
  const start = () => {
    const q = items.filter(i => picked.has(i.id) && i.ok);
    if (!q.length) return;
    setQueue(q); setAt(1); setSent([]); open(q[0]);
  };
  const next = () => { if (queue && at < queue.length) { open(queue[at]); setAt(at + 1); } };
  const skip = () => setAt(a => a + 1);

  if (queue) {
    const done = at >= queue.length, cur = queue[at];
    return (
      <div className="card narrow" aria-live="polite">
        {err && <p className="err" role="alert">{err}</p>}
        <p className="note" style={{ margin: 0 }}>{Math.min(at, queue.length)} of {queue.length} opened</p>
        {!done ? (
          <>
            <p style={{ margin: 0 }}>
              WhatsApp opened for <strong>{queue[at - 1]?.name}</strong>. Press send there, then come back here.
            </p>
            <button className="p" onClick={next}>Next: open WhatsApp for {cur.name}</button>
            <button className="q" onClick={skip}>Skip {cur.name}</button>
          </>
        ) : (
          <>
            <h3>All done</h3>
            <p style={{ margin: 0 }}>WhatsApp opened for {sent.length} {sent.length === 1 ? "tenant" : "tenants"}. If you closed a chat without pressing send, open it again below.</p>
          </>
        )}
        <div className="list">
          {queue.map((i, k) => (
            <div className="row between" key={i.id}>
              <span>{i.name} <span className="note">· {sent.includes(i.id) ? "opened" : k < at ? "skipped" : "waiting"}</span></span>
              {k < at && <a className="btn q" href={url(i)} target="_blank" rel="noopener noreferrer">Open again</a>}
            </div>
          ))}
        </div>
        <button className="q" onClick={() => setQueue(null)}>Back to the list</button>
      </div>
    );
  }

  const ready = items.filter(i => i.ok);
  const count = ready.filter(i => picked.has(i.id)).length;
  return (
    <div className="list">
      {err && <p className="err" role="alert">{err}</p>}
      <div className="row between">
        <div className="row">
          <button className="q" onClick={() => setPicked(new Set(ready.map(i => i.id)))}>Select all</button>
          <button className="q" onClick={() => setPicked(new Set())}>Select none</button>
        </div>
        <button className="p" onClick={start} disabled={!count}>Send to {count} on WhatsApp</button>
      </div>
      <p className="note" style={{ margin: 0 }}>
        WhatsApp opens one chat at a time with the message filled in. Press send in WhatsApp, come back, and tap Next for the next tenant.
        Messages go from your own WhatsApp.
      </p>
      {items.map(i => (
        <div className="card" key={i.id}>
          <label className="row" style={{ color: "var(--ink)", fontSize: 16, cursor: i.ok ? "pointer" : "default" }}>
            <input type="checkbox" checked={picked.has(i.id)} disabled={!i.ok} onChange={() => toggle(i.id)}
              style={{ width: 22, minHeight: 22, margin: 0 }} />
            <strong>{i.name}</strong>
            <span className={"pill" + (i.kind === "heads-up" ? " mid" : "")}>
              {i.kind === "overdue" ? `Overdue ${i.days} day${i.days === 1 ? "" : "s"}` : i.days === 0 ? "Due today" : `Due in ${i.days} day${i.days === 1 ? "" : "s"}`}
            </span>
            <span className="note">{i.amount} · {i.bed}</span>
          </label>
          {!i.ok && <p className="err" style={{ margin: 0 }}>Phone number {i.phone || "missing"} doesn&apos;t look complete, so WhatsApp can&apos;t open.</p>}
          {i.recent && <p className="note" style={{ margin: 0 }}>Reminded {i.last}. Left unticked so they aren&apos;t messaged every day.</p>}
          <div className="row">
            <label style={{ flex: "0 1 220px" }}>Language
              <select value={lang[i.id]} onChange={e => changeLang(i.id, e.target.value as Lang)}>
                {(Object.keys(LANGS) as Lang[]).map(l => <option key={l} value={l}>{LANGS[l]}</option>)}
              </select>
            </label>
          </div>
          <details>
            <summary>See the message</summary>
            <p style={{ margin: 0, whiteSpace: "pre-wrap" }} lang={lang[i.id]}>{i.texts[lang[i.id]]}</p>
          </details>
        </div>
      ))}
    </div>
  );
}
