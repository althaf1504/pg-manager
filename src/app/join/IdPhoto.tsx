"use client";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { MAX_ID_BYTES } from "@/lib/ids";

/* One side of the ID. A photo is redrawn at a sensible size on the phone (which also drops the location
   stored in it) and the tenant can drag black boxes over a number. The boxes are part of the picture that
   is sent, so the covered digits never leave the phone. */
export type Picked = { file: Blob | null; error?: string };
type Box = { x: number; y: number; w: number; h: number };
const MAX_SIDE = 1600;

export default function IdPhoto({ label, required, aadhaar, getRef }: {
  label: string; required?: boolean; aadhaar: boolean; getRef: RefObject<(() => Promise<Picked>) | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), image = useRef<ImageBitmap | null>(null), start = useRef<{ x: number; y: number } | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [covering, setCovering] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    const c = canvas.current, g = c?.getContext("2d");
    if (!c || !g || !image.current || !size) return;
    g.drawImage(image.current, 0, 0, size.w, size.h);
    g.fillStyle = "#000";
    for (const b of draft ? [...boxes, draft] : boxes) g.fillRect(b.x, b.y, b.w, b.h);
  }, [size, boxes, draft]);

  useEffect(() => {
    getRef.current = async () => {
      if (problem) return { file: null, error: problem };
      if (pdf) return aadhaar ? { file: null, error: "For Aadhaar, use a photo or screenshot instead of a PDF, so you can cover the number." } : { file: pdf };
      if (!size) return required ? { file: null, error: "Please add a photo of the front of your ID" } : { file: null };
      if (aadhaar && !boxes.length && !hidden) return { file: null, error: `${label}: cover the first 8 digits of your Aadhaar number, or tick that they are already hidden.` };
      const blob = await new Promise<Blob | null>(done => canvas.current!.toBlob(done, "image/jpeg", 0.82));
      return blob && blob.size <= MAX_ID_BYTES ? { file: blob } : { file: null, error: `${label}: that photo couldn't be prepared. Try another one.` };
    };
  });

  async function pick(file?: File) {
    setPdf(null); setSize(null); setBoxes([]); setHidden(false); setProblem(""); setCovering(aadhaar);
    image.current = null;
    if (!file) return;
    if (file.type === "application/pdf") {
      if (file.size > MAX_ID_BYTES) setProblem("That PDF is over 2 MB. Take a photo of the ID instead."); else setPdf(file);
      return;
    }
    try {
      const b = await createImageBitmap(file), k = Math.min(1, MAX_SIDE / Math.max(b.width, b.height));
      image.current = b;
      setSize({ w: Math.round(b.width * k), h: Math.round(b.height * k) });
    } catch { setProblem("That file can't be read as a photo. Use a JPG, PNG or PDF."); }
  }

  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) * e.currentTarget.width / r.width, y: (e.clientY - r.top) * e.currentTarget.height / r.height };
  };
  const box = (e: PointerEvent<HTMLCanvasElement>): Box | null => {
    const a = start.current, b = at(e);
    return a && { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  };
  const end = (e: PointerEvent<HTMLCanvasElement>) => {
    const b = box(e);
    start.current = null; setDraft(null);
    if (b && b.w > 8 && b.h > 8) setBoxes(x => [...x, b]);
  };

  return (
    <div className="list" style={{ gap: 8 }}>
      <label>{label}
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => pick(e.target.files?.[0])} />
      </label>
      {problem && <p className="err" style={{ margin: 0 }} role="alert">{problem}</p>}
      {pdf && <p className="note" style={{ margin: 0 }}>PDF added: {pdf.name}</p>}
      {size && (
        <>
          <canvas ref={canvas} width={size.w} height={size.h} role="img" aria-label={`Preview of ${label}`}
            style={{ width: "100%", height: "auto", borderRadius: 10, touchAction: covering ? "none" : "auto", cursor: covering ? "crosshair" : "default" }}
            onPointerDown={e => { if (covering) { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e); } }}
            onPointerMove={e => { if (start.current) setDraft(box(e)); }}
            onPointerUp={end} onPointerCancel={() => { start.current = null; setDraft(null); }} />
          <div className="row">
            <button type="button" className="q" aria-pressed={covering} onClick={() => setCovering(!covering)}>{covering ? "Done covering" : "Cover a number"}</button>
            {boxes.length > 0 && <button type="button" className="q" onClick={() => setBoxes(boxes.slice(0, -1))}>Undo box</button>}
          </div>
          {covering && <p className="note" style={{ margin: 0 }}>Drag across the photo to draw a black box{aadhaar ? " over the first 8 digits, and another over any QR code (it can hold the full number). Leave the last 4 digits showing." : "."}</p>}
          {aadhaar && !boxes.length && (
            <label className="row" style={{ color: "var(--ink)", flexWrap: "nowrap" }}><input type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)}
              style={{ width: 24, minHeight: 24, marginTop: 0, flex: "none" }} /> The first 8 digits are already hidden, or this side has no Aadhaar number</label>
          )}
        </>
      )}
    </div>
  );
}
