/* Rent rules, shared with the owner dashboard. Dates are "YYYY-MM-DD", months "YYYY-MM".
   A stay is [join, leave): the leaving day is not charged.
   monthly  full rent for every calendar month the stay touches
   cycle    full rent due on the join day each month (last day in shorter months)
   prorated rent x nights in month / days in month for first and last months
   daily    rate x nights; with no leaving date, nights up to and including today */
export type Plan = "monthly" | "cycle" | "prorated" | "daily";
/* The rent for every month before "before", kept when the rent changes. Stay.rent is the rent after the last change. */
export type PastRent = { before: string; rent: number };
export type Stay = { id?: string; join: string; leave?: string | null; plan: Plan; rent?: number; rate?: number; pastRents?: PastRent[] | null };
export type Payment = { tenantId: string; month: string; amount: number };

export const PLANS: Record<Plan, string> = {
  cycle: "Monthly, due on join day",
  monthly: "Monthly, by calendar month",
  prorated: "Prorated first and last month",
  daily: "Per day",
};

export const p2 = (n: number) => String(n).padStart(2, "0");
export const dn = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
export const dim = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const addM = (ym: string, k: number) => {
  let [y, m] = ym.split("-").map(Number);
  m += k; y += Math.floor((m - 1) / 12); m = (((m - 1) % 12) + 12) % 12 + 1;
  return y + "-" + p2(m);
};

export function nights(t: Stay, ym: string, today: string) {
  if (!t.join) return 0;
  const a = dn(ym + "-01"), b = a + dim(ym), s = Math.max(a, dn(t.join));
  let e = b;
  if (t.leave) e = Math.min(e, dn(t.leave));
  else if (t.plan === "daily") e = Math.min(e, dn(today) + 1);
  return Math.max(0, e - s);
}
export const cycleDay = (t: Stay, ym: string) => Math.min(+t.join.slice(8, 10), dim(ym));

/* The monthly rent that applied in a month: the earliest change after it knows the older rent. */
export function rentFor(t: Stay, ym: string) {
  const past = (t.pastRents ?? []).filter(p => ym < p.before).sort((a, b) => (a.before < b.before ? -1 : 1))[0];
  return +(past?.rent ?? t.rent ?? 0) || 0;
}

export function due(t: Stay, ym: string, today: string) {
  const d = nights(t, ym, today), rent = rentFor(t, ym);
  if (!d) return 0;
  if (t.plan === "daily") return Math.round(d * (+(t.rate ?? 0) || 0));
  if (t.plan === "cycle") {
    const c = ym + "-" + p2(cycleDay(t, ym));
    return c >= t.join && (!t.leave || c < t.leave) ? rent : 0;
  }
  if (t.plan === "prorated") return Math.round(rent * d / dim(ym));
  return rent;
}
export const paid = (t: Stay, ym: string, pays: Payment[]) =>
  pays.filter(p => p.tenantId === t.id && p.month === ym).reduce((s, p) => s + (+p.amount || 0), 0);
export function earlier(t: Stay, ym: string, pays: Payment[], today: string) {
  if (!t.join) return 0;
  let m = t.join.slice(0, 7), sum = 0, i = 0;
  while (m < ym && i++ < 240) { sum += due(t, m, today) - paid(t, m, pays); m = addM(m, 1); }
  return sum;
}
export function ledger(t: Stay, ym: string, pays: Payment[], today: string) {
  const d = due(t, ym, today), e = earlier(t, ym, pays, today), p = paid(t, ym, pays);
  return { due: d, earlier: e, paid: p, balance: d + e - p };
}

/* The first month, from this one on, that the tenant hasn't paid anything for: no payment is recorded for it,
   and money paid ahead doesn't cover it. */
export function nextUnpaid(t: Stay, pays: Payment[], today: string) {
  let m = today.slice(0, 7);
  for (let i = 0; i < 60; i++, m = addM(m, 1)) {
    const l = ledger(t, m, pays, today);
    if (!l.paid && (l.balance > 0 || (!l.due && l.balance === 0))) break;
  }
  return m;
}

/* The tenant's rent fields after a change that starts in month "from". Months before it keep what they had. */
export function changeRentFrom(t: Stay, rent: number, from: string): { rent: number; past_rents: PastRent[] } {
  const old = rentFor(t, addM(from, -1));
  const kept = (t.pastRents ?? []).filter(p => p.before < from);
  return { rent, past_rents: old === rent ? kept : [...kept, { before: from, rent: old }] };
}

/* What a new tenant pays on joining: the join month's due, or the whole stay for a short daily stay. */
export function firstPayment(t: Stay, today: string) {
  if (t.plan === "daily" && t.leave) return Math.round(Math.max(0, dn(t.leave) - dn(t.join)) * (+(t.rate ?? 0) || 0));
  return due(t, t.join.slice(0, 7), today);
}

export const inr = (n: number) => "₹" + Math.round(n || 0).toLocaleString("en-IN");
/* Today in India, as YYYY-MM-DD, whatever the server's clock zone. */
export const todayIST = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);
