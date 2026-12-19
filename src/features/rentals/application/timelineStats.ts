import { timelineBucket } from "./timelineView.ts";
import { overlaps } from "../domain/rentals.ts";
import type { Reservation } from "../domain/rentals.ts";

export interface HandoverCount {
  pickups: number;
  returns: number;
}

export function timelineStats(
  reservations: Reservation[], resources: ReadonlySet<string>, start: string, end: string, minutes: number,
  planned: ReadonlySet<string> = resources,
) {
  const columns = new Map<string, HandoverCount>();
  const bookings = new Map<string, number>();
  const out = new Set<string>();

  function count(timestamp: string, field: keyof HandoverCount) {
    if (timestamp < start || timestamp >= end) return;
    const slot = timelineBucket(timestamp, minutes);
    const values = columns.get(slot) ?? { pickups: 0, returns: 0 };
    values[field]++;
    columns.set(slot, values);
  }

  for (const item of reservations) {
    if (item.cancelled || !resources.has(item.resource)) continue;
    if (item.pickedUp && !item.returned) out.add(item.resource);
    if (!planned.has(item.resource)) continue;
    if (overlaps(item.start, item.end, start, end)) bookings.set(item.resource, (bookings.get(item.resource) ?? 0) + 1);
    count(item.start, "pickups");
    count(item.end, "returns");
  }
  return { columns, bookings, out };
}
