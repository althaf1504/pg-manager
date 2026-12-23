/* Complaint and maintenance tickets: labels shared by the owner and tenant pages. */
export const CATEGORIES: Record<string, string> = {
  electrical: "Electrical (lights, fan, sockets)", plumbing: "Plumbing (tap, toilet, water)", cleaning: "Cleaning",
  wifi: "Wi-Fi", furniture: "Furniture (bed, cupboard)", appliance: "Appliance (geyser, AC, washing machine)", other: "Other",
};
export const SHORT: Record<string, string> = {
  electrical: "Electrical", plumbing: "Plumbing", cleaning: "Cleaning", wifi: "Wi-Fi", furniture: "Furniture", appliance: "Appliance", other: "Other",
};
export const STATUS: Record<string, string> = { open: "Open", in_progress: "Being fixed", resolved: "Fixed" };
export type Ticket = { id: string; room_id: string | null; room_name?: string | null; tenant_id: string | null; category: string; description: string; status: string;
  owner_note: string | null; created_at: string; resolved_at: string | null; tenants: { name: string; phone: string } | null };

/* "today", "yesterday", "5 days ago" from a timestamp, counted in India's days. */
export function ago(ts: string, today: string) {
  const d = new Date(new Date(ts).getTime() + 5.5 * 36e5).toISOString().slice(0, 10);
  const n = Math.round((Date.parse(today) - Date.parse(d)) / 864e5);
  return n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
}
