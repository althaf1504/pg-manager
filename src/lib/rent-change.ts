import type { SupabaseClient } from "@supabase/supabase-js";
import { stayOf, type Claim, type Room, type Tenant } from "./data";
import { nextUnpaid } from "./rent";

/* Who a room's new rent can be applied to, and the month it starts for each: their next unpaid month, so a month
   already paid is never charged more. A payment still waiting for the owner to confirm counts as paid.
   Per-day tenants have no monthly rent, and a settled tenant's figures are final.
   start is null when they leave before the new rent would begin. Null list: the check itself failed. */
export async function rentChangeList(db: SupabaseClient, room: Room, tenantOn: Map<string, Tenant>, claims: Claim[], today: string) {
  const staying = room.beds.flatMap(b => { const t = tenantOn.get(b.id); return t && t.plan !== "daily" ? [{ t, label: b.label }] : []; });
  if (!staying.length) return [];
  const ids = staying.map(x => x.t.id);
  const [pays, settled] = await Promise.all([
    db.from("payments").select("tenant_id,month,amount").in("tenant_id", ids),
    db.from("settlements").select("tenant_id").in("tenant_id", ids),
  ]);
  if (pays.error || settled.error) return null;
  const all = [...(pays.data as { tenant_id: string; month: string; amount: number }[]), ...claims]
    .map(p => ({ tenantId: p.tenant_id, month: p.month, amount: p.amount }));
  return staying.filter(x => !settled.data.some(s => s.tenant_id === x.t.id)).map(x => {
    const start = nextUnpaid(stayOf(x.t), all, today);
    return { ...x, start: x.t.leave_date && x.t.leave_date <= start + "-01" ? null : start };
  });
}
