"use client";
import { useState } from "react";
import { firstPayment, inr, PLANS, type Plan } from "@/lib/rent";
import { approve } from "../actions";

type Props = { id: string; name: string; join: string; stay: "long" | "short"; days: number | null; roomRent: number; today: string };

export default function ApproveForm({ id, name, join, stay, days, roomRent, today }: Props) {
  const short = stay === "short";
  const [plan, setPlan] = useState<Plan>(short ? "daily" : "cycle");
  const [rent, setRent] = useState(roomRent);
  const [rate, setRate] = useState(Math.round(roomRent / 30 / 10) * 10);
  const [deposit, setDeposit] = useState(short ? 0 : roomRent);
  const leave = short && plan === "daily" && days ? addDays(join, days) : null;
  const first = firstPayment({ join, leave, plan, rent, rate }, today);
  return (
    <form action={approve} className="grid" style={{ alignItems: "end" }}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="name" value={name} />
      <label>Rent plan
        <select name="plan" value={plan} onChange={e => setPlan(e.target.value as Plan)}>
          {Object.entries(PLANS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {plan === "daily"
        ? <label>Rent per day (₹)<input name="rate" type="number" min={0} value={rate} onChange={e => setRate(+e.target.value)} /></label>
        : <label>Rent per month (₹)<input name="rent" type="number" min={0} value={rent} onChange={e => setRent(+e.target.value)} /></label>}
      <label>Deposit (₹)<input name="deposit" type="number" min={0} value={deposit} onChange={e => setDeposit(+e.target.value)} /></label>
      <p className="note" style={{ margin: 0 }}>
        First payment <strong style={{ color: "var(--rose)" }}>{inr(first)}</strong> + deposit {inr(deposit)}
        {plan === "daily" && !leave && " (stay length not set: charged per night until move-out)"}
      </p>
      <button className="p">Approve and assign bed</button>
    </form>
  );
}
function addDays(d: string, n: number) {
  const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
}
