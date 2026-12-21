/* Move-out settlement on top of the rent rules. Mirrors settle_move_out in 0004_move_out_settlement.sql:
   the database recomputes everything except the rent charged, which only these rules know. */
import { addM, due, type Payment, type Stay } from "./rent.ts";

/* Rent charged for the whole stay, up to (not including) the leaving day. */
export function rentCharged(t: Stay, leave: string, today: string) {
  const s = { ...t, leave };
  let total = 0;
  for (let m = t.join.slice(0, 7), i = 0; m <= leave.slice(0, 7) && i < 240; m = addM(m, 1), i++) total += due(s, m, today);
  return total;
}

export type Settlement = { charged: number; paid: number; owed: number; ahead: number; dues: number; fromDeposit: number; refund: number };

export function settle(t: Stay & { deposit: number }, leave: string, pays: Payment[], today: string, waived = 0, deductions = 0): Settlement {
  const charged = rentCharged(t, leave, today);
  const paid = pays.filter(p => p.tenantId === t.id).reduce((s, p) => s + (+p.amount || 0), 0);
  const owed = Math.max(0, charged - paid), ahead = Math.max(0, paid - charged);
  const dues = Math.max(0, owed - Math.min(waived, owed));
  return { charged, paid, owed, ahead, dues, fromDeposit: Math.min(t.deposit, dues), refund: t.deposit + ahead - dues - deductions };
}
