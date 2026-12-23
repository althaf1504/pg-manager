"use server";
import { redirect } from "next/navigation";
import { supabase } from "@/lib/supabase/server";

/* Send the tenant back to the page they came from: the private link, or /tenant/me after a PIN login. */
const home = (f: FormData, token: string) => (f.get("home") === "me" ? "/tenant/me" : `/pay/${token}`);

export async function submitClaim(f: FormData) {
  const token = String(f.get("token") ?? "");
  if (!/^[0-9a-f]{24}$/.test(token)) redirect("/pay/invalid");
  const utr = String(f.get("utr") ?? "").replace(/\s/g, "");
  const back = (q: string): never => redirect(`${home(f, token)}?${q}`);
  if (!/^\d{12}$/.test(utr)) back("error=" + encodeURIComponent("The UPI reference number has exactly 12 digits. Find it in your UPI app's payment details."));
  const month = String(f.get("month") ?? "");
  const amount = Math.round(Number(f.get("amount")) || 0);
  if (!/^\d{4}-\d{2}$/.test(month) || amount < 1) back("error=" + encodeURIComponent("Enter the amount you paid."));
  const db = await supabase();
  const { error } = await db.rpc("submit_payment_claim", { p_token: token, p_month: month, p_amount: amount, p_utr: utr, p_paid_on: String(f.get("paid_on") ?? "") });
  if (error) back("error=" + encodeURIComponent(error.code === "P0001" ? error.message : "Could not send. Check the amount and date."));
  back("sent=1");
}

export async function raiseComplaint(f: FormData) {
  const token = String(f.get("token") ?? "");
  if (!/^[0-9a-f]{24}$/.test(token)) redirect("/pay/invalid");
  const back = (q: string): never => redirect(`${home(f, token)}?${q}#complaints`);
  const category = String(f.get("category") ?? ""), description = String(f.get("description") ?? "").trim();
  if (description.length < 3) back("error=" + encodeURIComponent("Describe the problem in a few words."));
  const db = await supabase();
  const { error } = await db.rpc("submit_ticket", { p_token: token, p_category: category, p_description: description.slice(0, 1000) });
  if (error) back("error=" + encodeURIComponent(error.code === "P0001" ? error.message : "Could not send. Pick what kind of problem it is."));
  back("raised=1");
}
