"use client";
import { useState, type ReactNode } from "react";
import { matchesTenant } from "@/lib/search";

/* Search box over the tenant cards; children[i] is the card of people[i].
   Cards that don't match are hidden, not removed, so a half-filled form in one isn't lost. */
export default function TenantSearch({ people, children }: { people: { id: string; name: string; phone: string }[]; children: ReactNode[] }) {
  const [q, setQ] = useState("");
  const shown = people.map(p => matchesTenant(q, p));
  const count = shown.filter(Boolean).length;
  return (
    <div className="list">
      <label>Search by name or phone<input type="search" value={q} onChange={e => setQ(e.target.value)} maxLength={60} autoComplete="off" /></label>
      <p className="note" role="status" style={{ margin: 0 }}>
        {!q.trim() ? `${people.length} current tenant${people.length === 1 ? "" : "s"}` : count ? `${count} of ${people.length} current tenants` : `No current tenant matches "${q.trim()}".`}
      </p>
      {people.map((p, i) => <div key={p.id} hidden={!shown[i]}>{children[i]}</div>)}
    </div>
  );
}
