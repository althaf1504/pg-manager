/* Does this tenant match what the owner typed? Name: every typed word is somewhere in the name, in any order.
   Phone: digits only, because numbers are saved the way the tenant typed them ("98765 43210", "+919876543210"). */
export function matchesTenant(q: string, t: { name: string; phone: string }) {
  const text = q.trim().toLowerCase();
  if (!text) return true;
  const name = t.name.toLowerCase();
  if (text.split(/\s+/).every(w => name.includes(w))) return true;
  if (!/^[\d\s()+-]*\d[\d\s()+-]*$/.test(text)) return false;
  const typed = text.replace(/\D/g, ""), phone = t.phone.replace(/\D/g, "");
  // +91 or a leading 0 may be typed for a number saved without it
  const bare = text.startsWith("+91") || (typed.length === 12 && typed.startsWith("91")) ? typed.slice(2) : typed.replace(/^0/, "");
  return phone.includes(typed) || (bare !== "" && phone.includes(bare));
}
