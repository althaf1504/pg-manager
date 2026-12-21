import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { ownerContext } from "@/lib/supabase/server";
import { load } from "@/lib/data";
import { origin } from "@/lib/origin";
import Shell from "../Shell";
import { replacePgQr } from "../actions";

/* One QR for the whole PG: print it at the entrance. A tenant scans it, picks a vacant bed and
   sends their details; the request lands under Requests like a bed QR's. */
export default async function PgQr({ searchParams }: PageProps<"/qr">) {
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const [d, t] = await Promise.all([load(db, pg.id), db.from("pgs").select("signup_token").eq("id", pg.id).single()]);
  const token = t.data?.signup_token as string | undefined;
  const url = token ? `${await origin()}/join/pg/${token}` : null;
  const qr = url ? await QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: "M" }) : null;
  const vacant = d.rooms.reduce((s, r) => s + r.beds.filter(b => !d.tenantOn.has(b.id)).length, 0);
  return (
    <Shell pgName={pg.name} tab="beds" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={(error as string) || (t.error ? "The PG QR isn't set up yet. The database needs migration 0009." : undefined)}>
      <div className="card narrow">
        <h2>Sign-up QR for {pg.name}</h2>
        {qr && url ? (
          <>
            <p className="note">One QR for the whole PG. Put it at the entrance or share the link. A new tenant scans it, picks one of the vacant beds
              ({vacant} right now), fills in their details, and you approve them under Requests. They see only room, bed and rent, never who lives here.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div className="qr"><img src={qr} alt={`Sign-up QR code for ${pg.name}`} /></div>
            <p className="link">{url}</p>
            <p className="note noprint">Each bed still has its own QR too, on the bed&apos;s page, if you want to send someone straight to one bed.</p>
            <form action={replacePgQr} className="row noprint" style={{ justifyContent: "center" }}>
              <button className="q">Replace QR (old one stops working)</button>
            </form>
          </>
        ) : <p className="note">The PG QR isn&apos;t available yet.</p>}
      </div>
    </Shell>
  );
}
