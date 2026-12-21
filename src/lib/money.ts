/* Monthly profit, counted when money actually moves (cash basis):
   income   = rent payments received in the month (by payment date), including rent taken from a deposit at move-out,
              plus deposit deductions kept at move-out
   expenses = expenses spent in the month
   Deposits themselves are not income (they are owed back), and waived rent is not money received. */
export const EXPENSE_CATS: Record<string, string> = {
  electricity: "Electricity", water: "Water", internet: "Internet", gas: "Gas / LPG", groceries: "Groceries and food",
  salaries: "Staff salaries", maintenance: "Repairs and maintenance", lease: "Building rent / lease", taxes: "Taxes and fees", other: "Other",
};

export type MoneyPay = { amount: number; method: string | null; paid_on: string };
export type MoneyExpense = { amount: number; category: string; spent_on: string };
export type MoneyKept = { amount: number; on: string };

export function monthSummary(ym: string, pays: MoneyPay[], expenses: MoneyExpense[], kept: MoneyKept[]) {
  const inMonth = (d: string) => d.slice(0, 7) === ym;
  const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + (+x.amount || 0), 0);
  const p = pays.filter(x => inMonth(x.paid_on) && x.method !== "waived");
  const rent = sum(p.filter(x => x.method !== "deposit")), fromDeposit = sum(p.filter(x => x.method === "deposit"));
  const keptSum = sum(kept.filter(x => inMonth(x.on)));
  const ex = expenses.filter(x => inMonth(x.spent_on));
  const byCat = Object.keys(EXPENSE_CATS).map(k => [k, sum(ex.filter(x => x.category === k))] as const).filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const income = rent + fromDeposit + keptSum, spent = sum(ex);
  return { rent, fromDeposit, kept: keptSum, income, expenses: spent, byCat, profit: income - spent };
}

/* A UTC timestamp as an India date, YYYY-MM-DD. */
export const istDate = (ts: string) => new Date(new Date(ts).getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
