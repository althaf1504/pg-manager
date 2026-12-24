/* Dues on top of the rent rules: when a month's rent falls due, whether it is late, and the reminder text. */
import { cycleDay, inr, ledger, p2, type Payment, type Stay } from "./rent.ts";

/* Day of the month rent falls due: the join day for cycle tenants, the PG's due day for calendar plans. */
export const dueDay = (t: Stay, ym: string, pgDueDay: number) => (t.plan === "cycle" && t.join ? cycleDay(t, ym) : pgDueDay);

export const ordinal = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] || "th");

export const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
};

export type Row = ReturnType<typeof ledger> & { late: boolean; day: number };

/* Late: money is still owed and either an earlier month is unpaid or this month's due date has passed.
   Short daily stays are never flagged; they are usually paid on arrival. */
export function dues(t: Stay, ym: string, pays: Payment[], today: string, pgDueDay: number): Row {
  const l = ledger(t, ym, pays, today), day = dueDay(t, ym, pgDueDay), date = ym + "-" + p2(day);
  const late = t.plan !== "daily" && l.balance > 0 && (l.earlier > 0 || (today > date && t.join <= date));
  return { ...l, late, day };
}

export function reminder(name: string, pgName: string, balance: number, ym: string, day: number, hasEarlier: boolean) {
  return `Hi ${name}, this is a reminder from ${pgName}. Your rent of ${inr(balance)} for ${monthLabel(ym)}` +
    `${hasEarlier ? " (including earlier dues)" : ""} is pending. Please pay by the ${ordinal(day)}. Thank you.`;
}

/* WhatsApp and SMS links with the message filled in; the owner still presses send.
   A 10-digit number is taken as Indian (+91). */
export function remindLinks(phone: string, text: string) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  const m = encodeURIComponent(text);
  return { whatsapp: `https://wa.me/${d}?text=${m}`, sms: `sms:+${d}?&body=${m}` };
}

export type ToPay = { label: string; amount: string; note: string; owes: boolean; late: boolean };

/* What a tenant has to pay as of today, in words for the owner. r is their dues() row for this month. */
export function toPay(t: Stay, r: Row, today: string): ToPay {
  const left = !!t.leave && t.leave <= today;
  const label = left ? "Rent still owed" : "To pay now";
  if (r.balance <= 0) {
    const early = t.join > today && r.balance === 0 && !r.paid;
    return { label, owes: false, late: false, amount: r.balance < 0 ? `${inr(-r.balance)} paid ahead` : early ? "Nothing yet" : "Paid up",
      note: early ? "Not joined yet" : "" };
  }
  const parts: string[] = [];
  if (r.due > 0) parts.push(`${inr(r.due)} for ${monthLabel(today.slice(0, 7))}${t.plan === "daily" ? "" : `, due the ${ordinal(r.day)}`}`);
  if (r.earlier > 0) parts.push(`${inr(r.earlier)} from earlier months`);
  if (r.earlier < 0) parts.push(`${inr(-r.earlier)} paid ahead`);
  if (r.paid > 0) parts.push(`${inr(r.paid)} paid this month`);
  return { label, owes: true, late: r.late, amount: inr(r.balance), note: parts.join(" · ") };
}
