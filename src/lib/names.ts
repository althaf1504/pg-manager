/* Room and bed names over time. Each rename keeps the old name and when it stopped being used (migration 0013). */
export type NameChange = { room_id: string | null; bed_id: string | null; old_name: string; changed_at: string };
export type Names = Map<string, { old: string; until: number }[]>;

export function namesFrom(changes: NameChange[]): Names {
  const m: Names = new Map();
  for (const c of changes) {
    const id = (c.room_id ?? c.bed_id)!;
    m.set(id, [...(m.get(id) ?? []), { old: c.old_name, until: Date.parse(c.changed_at) }]);
  }
  for (const list of m.values()) list.sort((a, b) => a.until - b.until);
  return m;
}

/* What a room or bed was called at a moment: the first rename after it knows the older name. */
export const nameAt = (names: Names, id: string, now: string, at: number) => names.get(id)?.find(c => c.until > at)?.old ?? now;

/* The first moment of a day in India. */
export const istStart = (date: string) => Date.parse(date + "T00:00:00+05:30");

/* A place a tenant had until a moment: they moved, or the bed was deleted after they left (migration 0014). */
export type PastPlace = { until: string; room: string; bed: string };
/* The place they had at a moment, if it is one they no longer have. */
export const placeBefore = (places: PastPlace[], at: number) =>
  [...places].sort((a, b) => Date.parse(a.until) - Date.parse(b.until)).find(p => Date.parse(p.until) > at);
