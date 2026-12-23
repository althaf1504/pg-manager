/* The PostgREST filter for searching past tenants, by the same rules as the search on the Tenants page.
   Name: every typed word is somewhere in the name, in any order.
   Phone: digits only, because numbers are saved the way the tenant typed them ("98765 43210", "+919876543210").
   Only letters and digits from the typed text reach the filter. Null: nothing to search for. */
export function pastFilter(q: string): string | null {
  const text = q.trim(), words = text.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return null;
  const names = `and(${words.map(w => `name.ilike.*${w}*`).join(",")})`;
  if (!/^[\d\s()+-]+$/.test(text)) return names;
  const typed = text.replace(/\D/g, "");
  // +91 or a leading 0 may be typed for a number saved without it
  const bare = text.startsWith("+91") || (typed.length === 12 && typed.startsWith("91")) ? typed.slice(2) : typed.replace(/^0/, "");
  // the digits in a row, with anything that isn't a digit allowed between them
  const phones = [...new Set([typed, bare])].filter(Boolean).map(d => `phone.match."${[...d].join("[^0-9]*")}"`);
  return [names, ...phones].join(",");
}
