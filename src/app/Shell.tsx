import Link from "next/link";
import { signOut } from "./actions";

type Props = { pgName: string; tab: "beds" | "requests" | "tenants" | "rent" | "complaints" | "money"; pending: number; openTickets?: number; figs?: [string, number, boolean?][];
  ok?: string; error?: string; children: React.ReactNode };

export default function Shell({ pgName, tab, pending, openTickets = 0, figs = [], ok, error, children }: Props) {
  return (
    <main>
      <div className="top">
        <div><h1>{pgName}</h1><p className="sub">Beds, tenants, rent and complaints</p></div>
        <div className="figs">{figs.map(([l, v, hi]) => <div key={l} className={"fig" + (hi ? " v" : "")}><b>{v}</b><span>{l}</span></div>)}</div>
      </div>
      <nav>
        <Link href="/" className={tab === "beds" ? "on" : ""}>Beds</Link>
        <Link href="/requests" className={tab === "requests" ? "on" : ""}>Requests {pending > 0 && <span className="pill">{pending}</span>}</Link>
        <Link href="/tenants" className={tab === "tenants" ? "on" : ""}>Tenants</Link>
        <Link href="/rent" className={tab === "rent" ? "on" : ""}>Rent</Link>
        <Link href="/money" className={tab === "money" ? "on" : ""}>Profit</Link>
        <Link href="/complaints" className={tab === "complaints" ? "on" : ""}>Complaints {openTickets > 0 && <span className="pill">{openTickets}</span>}</Link>
        <form action={signOut} style={{ marginLeft: "auto" }}><button className="q">Sign out</button></form>
      </nav>
      {error && <p className="err" role="alert">{error}</p>}
      {ok && <p className="ok" role="status">{ok}</p>}
      {children}
    </main>
  );
}
