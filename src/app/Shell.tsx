import Link from "next/link";
import { signOut } from "./actions";
import { switchPg } from "./pg-actions";
import { ownerContext } from "@/lib/supabase/server";

type Tab = "beds" | "requests" | "tenants" | "rent" | "complaints" | "money" | "pgs";
type Props = { pgName: string; tab: Tab; pending: number; openTickets?: number; figs?: [string, number, boolean?][];
  ok?: string; error?: string; children: React.ReactNode };
const PATH: Record<Tab, string> = { beds: "/", requests: "/requests", tenants: "/tenants", rent: "/rent", complaints: "/complaints", money: "/money", pgs: "/pgs" };

export default async function Shell({ pgName, tab, pending, openTickets = 0, figs = [], ok, error, children }: Props) {
  const { pg, pgs } = await ownerContext();
  return (
    <main>
      <div className="top">
        <div>
          {pgs.length > 1 ? (
            <form action={switchPg} className="switch">
              <input type="hidden" name="back" value={PATH[tab]} />
              <label className="sr" htmlFor="pg-switch">Open PG</label>
              <select id="pg-switch" name="pg" defaultValue={pg?.id}>{pgs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <button className="q">Open</button>
            </form>
          ) : <h1>{pgName}</h1>}
          <p className="sub">Beds, tenants, rent and complaints{pgs.length > 1 ? ` · ${pgs.length} PGs` : ""}</p>
        </div>
        <div className="figs">{figs.map(([l, v, hi]) => <div key={l} className={"fig" + (hi ? " v" : "")}><b>{v}</b><span>{l}</span></div>)}</div>
      </div>
      <nav>
        <Link href="/" className={tab === "beds" ? "on" : ""}>Beds</Link>
        <Link href="/requests" className={tab === "requests" ? "on" : ""}>Requests {pending > 0 && <span className="pill">{pending}</span>}</Link>
        <Link href="/tenants" className={tab === "tenants" ? "on" : ""}>Tenants</Link>
        <Link href="/rent" className={tab === "rent" ? "on" : ""}>Rent</Link>
        <Link href="/money" className={tab === "money" ? "on" : ""}>Profit</Link>
        <Link href="/complaints" className={tab === "complaints" ? "on" : ""}>Complaints {openTickets > 0 && <span className="pill">{openTickets}</span>}</Link>
        <Link href="/pgs" className={tab === "pgs" ? "on" : ""}>{pgs.length > 1 ? "All PGs" : "PG settings"}</Link>
        <form action={signOut} style={{ marginLeft: "auto" }}><button className="q">Sign out</button></form>
      </nav>
      {error && <p className="err" role="alert">{error}</p>}
      {ok && <p className="ok" role="status">{ok}</p>}
      {children}
    </main>
  );
}
