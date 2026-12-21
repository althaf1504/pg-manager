import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { ownerContext } from "@/lib/supabase/server";
import { bedName, fdate, load } from "@/lib/data";
import { inr, PLANS } from "@/lib/rent";
import { origin } from "@/lib/origin";
import Shell from "../../Shell";
import { replaceQr } from "../../actions";

export default async function BedPage({ params, searchParams }: PageProps<"/beds/[id]">) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const { db, user, pg } = await ownerContext();
  if (!user || !pg) redirect("/");
  const d = await load(db, pg.id);
  const x = d.bedIndex.get(id);
  if (!x) notFound();
  const t = d.tenantOn.get(id);
  const url = `${await origin()}/join/${x.bed.signup_token}`;
  const qr = t ? null : await QRCode.toDataURL(url, { width: 480, margin: 1, errorCorrectionLevel: "M" });
  return (
    <Shell pgName={pg.name} tab="beds" pending={d.waiting} openTickets={d.openTickets} ok={ok as string} error={error as string}>
      <div className="card narrow">
        <h2>{bedName(x)}</h2>
        {t ? (
          <>
            <p><strong>{t.name}</strong> · {t.phone}</p>
            <p className="note">Since {fdate(t.join_date)} · {PLANS[t.plan]} · {t.plan === "daily" ? `${inr(t.rate)}/day` : `${inr(t.rent)}/month`}
              {t.leave_date && ` · leaving ${fdate(t.leave_date)}`}</p>
            <p className="note">The QR code comes back once this bed is vacant.</p>
          </>
        ) : (
          <>
            <p className="note">Print this QR or show it on your phone. A new tenant scans it, fills in their details, and you approve them under Requests.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <div className="qr"><img src={qr!} alt={`QR code for ${bedName(x)}`} /></div>
            <p className="link">{url}</p>
            <form action={replaceQr} className="row noprint" style={{ justifyContent: "center" }}>
              <input type="hidden" name="bed" value={id} />
              <button className="q">Replace QR (old one stops working)</button>
            </form>
          </>
        )}
      </div>
    </Shell>
  );
}
