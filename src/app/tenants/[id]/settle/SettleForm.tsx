"use client";
import { useState } from "react";
import { inr } from "@/lib/rent";
import { settleTenant } from "../../../settle-actions";

type Props = { id: string; leave: string; today: string; deposit: number; owed: number; ahead: number };

/* Live refund as the owner types; the server works it out again when saving. */
export default function SettleForm({ id, leave, today, deposit, owed, ahead }: Props) {
  const [waived, setWaived] = useState(0);
  const [deductions, setDeductions] = useState(0);
  const [method, setMethod] = useState("");
  const w = Math.min(Math.max(0, waived || 0), owed), dues = owed - w;
  const refund = deposit + ahead - dues - Math.max(0, deductions || 0);
  return (
    <form action={settleTenant} className="card">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="leave" value={leave} />
      <h3>Deductions</h3>
      <div className="grid">
        <label>Waive from rent owed (₹)<input name="waived" type="number" min={0} max={owed} value={waived || ""} onChange={e => setWaived(+e.target.value)} disabled={!owed} /></label>
        <label>Deduct from deposit (₹)<input name="deductions" type="number" min={0} value={deductions || ""} onChange={e => setDeductions(+e.target.value)} /></label>
      </div>
      <label>Reason for deduction (shown on the receipt)<input name="note" maxLength={300} placeholder="e.g. Broken chair ₹800, cleaning ₹500" /></label>
      <div className="kv">
        <div><span>Deposit</span>{inr(deposit)}</div>
        {ahead > 0 && <div><span>Rent paid ahead</span>+ {inr(ahead)}</div>}
        <div><span>Rent dues taken from deposit</span>− {inr(dues)}</div>
        <div><span>Deductions</span>− {inr(Math.max(0, deductions || 0))}</div>
      </div>
      <p style={{ fontSize: 22, margin: 0 }}>{refund >= 0 ? <>Refund to tenant: <strong>{inr(refund)}</strong></> :
        <>Tenant still owes you: <strong style={{ color: "var(--rose)" }}>{inr(-refund)}</strong></>}</p>
      {refund > 0 && (
        <div className="grid">
          <label>Refund paid by<select name="method" value={method} onChange={e => setMethod(e.target.value)}>
            <option value="">Not paid yet</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="other">Other</option>
          </select></label>
          {method && <label>Paid on<input name="refunded_on" type="date" defaultValue={today} max={today} /></label>}
        </div>
      )}
      <button className="p">Settle and move out</button>
      <p className="note" style={{ margin: 0 }}>This sets the leaving date, frees the bed on that day with a new QR, and makes a receipt. You can undo it from the receipt.</p>
    </form>
  );
}
