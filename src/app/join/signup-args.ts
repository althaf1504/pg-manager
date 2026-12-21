/* Turns the shared sign-up form into the arguments of submit_signup / submit_pg_signup. */
const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim().slice(0, 400);

export const formToken = (f: FormData) => s(f, "token");
export const isToken = (t: string) => /^[0-9a-f]{24}$/.test(t);

export function signupArgs(f: FormData) {
  const short = s(f, "stay") === "short";
  return {
    p_name: s(f, "name"), p_phone: s(f, "phone"), p_email: s(f, "email"), p_id_type: s(f, "id_type"),
    p_id_last4: s(f, "id_last4"), p_occupation: s(f, "occupation"), p_org: s(f, "org"), p_address: s(f, "address"),
    p_emergency_name: s(f, "emergency_name"), p_emergency_phone: s(f, "emergency_phone"), p_join_date: s(f, "join"),
    p_stay: short ? "short" : "long", p_days: short ? Number(f.get("days")) || 1 : null,
  };
}

// Only our own messages (raised with code P0001) are safe to show; anything else is a check on a field.
export const signupError = (e: { code?: string; message: string }) =>
  e.code === "P0001" ? e.message : "Please check your details: phone numbers need 10 to 15 digits and the ID needs 4 characters.";
