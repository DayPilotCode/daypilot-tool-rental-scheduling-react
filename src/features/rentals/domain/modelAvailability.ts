import { addDays, addHours, asCalendarDate, at, day, isWallTime } from "./dates.ts";
import type { EquipmentModel } from "./fleet.ts";
import { openingWindow } from "./openingHours.ts";
import type { OpeningHours } from "./openingHours.ts";
import { rentalBlocks } from "./rentals.ts";
import type { RentalData, RentalPeriod } from "./rentals.ts";

export type DateAvailability = "available" | "busy-early" | "busy-late" | "partial" | "unavailable" | "closed" | "past";
type TimeSpan = { start: string; end: string };
export type NextAvailabilityRequest = { earliest: string; durationMinutes: number; withinOpeningHours: boolean };
export type NextAvailabilityResult = { period: RentalPeriod | null } | { error: string };

export const isSelectableDate = (status: DateAvailability) => status !== "past" && status !== "unavailable" && status !== "closed";
const clampTime = (time: string, min: string, max: string) => time < min ? min : time > max ? max : time;

function sortedModelBlocks(data: RentalData, equipment: EquipmentModel, now: string) {
  return equipment.units.map(unit => ({
    resource: unit.id,
    blocks: Array.from(rentalBlocks(data, unit.id, now)).sort((a, b) => a.start.localeCompare(b.start)),
  }));
}

export function lastSelectableDate(start: string, target: string, status: (date: string) => DateAvailability) {
  if (!isSelectableDate(status(start))) return null;
  const direction = target < start ? -1 : 1;
  let date = start;
  let endpoint = start;
  while (date !== target) {
    const next = addDays(date, direction);
    const state = status(next);
    if (state !== "closed" && !isSelectableDate(state)) break;
    if (state !== "closed") endpoint = next;
    date = next;
  }
  return endpoint;
}

function freeWindows(blocks: TimeSpan[], start: string, end: string) {
  const free: TimeSpan[] = [];
  let cursor = start;
  for (const block of blocks) {
    if (block.end <= cursor) continue;
    if (block.start >= end) break;
    if (block.start > cursor) free.push({ start: cursor, end: block.start });
    cursor = block.end;
    if (cursor >= end) break;
  }
  if (cursor < end) free.push({ start: cursor, end });
  return free;
}

export function modelDateAvailability(data: RentalData, equipment: EquipmentModel, now: string): (date: string) => DateAvailability {
  const byUnit = sortedModelBlocks(data, equipment, now);

  return date => {
    if (date < day(now)) return "past";
    const hours = openingWindow(date, data.openingHours);
    if (!hours) return "closed";
    if (now > hours.end) return "unavailable";
    const midnight = at(date);
    const endOfDay = at(addDays(date, 1));
    const windows = byUnit.flatMap(({ blocks }) => freeWindows(blocks, midnight < now ? now : midnight, endOfDay))
      .filter(window => window.start <= hours.end && window.end >= hours.start);
    if (windows.some(window => window.start <= hours.start && window.end >= hours.end)) return "available";
    if (!windows.length) return "unavailable";
    const early = windows.some(window => window.start <= hours.start);
    const late = windows.some(window => window.end >= hours.end);
    if (early && !late) return "busy-late";
    if (late && !early) return "busy-early";
    return "partial";
  };
}

export function fitModelRentalPeriod(data: RentalData, equipment: EquipmentModel, preferred: TimeSpan, now: string): TimeSpan | null {
  const pickupDate = day(preferred.start);
  if (pickupDate < day(now)) return null;
  const pickup = openingWindow(pickupDate, data.openingHours);
  const returnHours = openingWindow(preferred.end, data.openingHours);
  if (!pickup || !returnHours) return null;
  const rangeStart = pickup.start < now ? now : pickup.start;
  if (rangeStart > pickup.end || rangeStart >= returnHours.end) return null;

  const preferredStart = asCalendarDate(preferred.start).getTime();
  const preferredEnd = asCalendarDate(preferred.end).getTime();
  const hours = (preferredEnd - preferredStart) / 3_600_000;
  let best: TimeSpan | null = null;
  let bestDistance = Infinity;

  for (const { blocks } of sortedModelBlocks(data, equipment, now)) {
    for (const window of freeWindows(blocks, rangeStart, returnHours.end)) {
      if (window.start > pickup.end || window.end < returnHours.start) continue;
      const latestPickup = window.end < pickup.end ? window.end : pickup.end;
      const earliestReturn = window.start > returnHours.start ? window.start : returnHours.start;
      let start = clampTime(preferred.start, window.start, latestPickup);
      let end = clampTime(preferred.end, earliestReturn, window.end);
      if (start >= end && hours > 0) {
        // A same-day request entirely outside this window can move as a whole.
        start = clampTime(addHours(window.end, -hours), window.start, start);
        end = clampTime(addHours(start, hours), start, window.end);
      } else if (start >= end) {
        end = window.end;
        if (start === end) start = window.start;
      }

      const distance = Math.abs(asCalendarDate(start).getTime() - preferredStart)
        + Math.abs(asCalendarDate(end).getTime() - preferredEnd);
      if (distance === 0) return { start, end };
      if (distance < bestDistance) {
        best = { start, end };
        bestDistance = distance;
      }
    }
  }
  return best;
}

function firstOpeningHoursStart(start: string, lastStart: string, durationHours: number, hours?: OpeningHours) {
  const firstDay = day(start);
  const lastDay = day(lastStart);
  const dayCount = (asCalendarDate(lastDay).getTime() - asCalendarDate(firstDay).getTime()) / 86_400_000;
  // Opening hours repeat weekly. Include the same weekday next week in case
  // the first day's opening interval has already passed.
  for (let offset = 0; offset <= Math.min(7, dayCount); offset++) {
    const pickup = openingWindow(addDays(firstDay, offset), hours);
    if (!pickup) continue;
    const earliest = start > pickup.start ? start : pickup.start;
    const latest = lastStart < pickup.end ? lastStart : pickup.end;
    if (earliest > latest) continue;

    const firstReturn = addHours(earliest, durationHours);
    const lastReturn = addHours(latest, durationHours);
    // A single pickup day's window is shorter than 24 hours, so its possible
    // return times lie on the same day or two consecutive days.
    for (const date of new Set([day(firstReturn), day(lastReturn)])) {
      const dropoff = openingWindow(date, hours);
      if (!dropoff) continue;
      const end = firstReturn > dropoff.start ? firstReturn : dropoff.start;
      if (end <= lastReturn && end <= dropoff.end) return addHours(end, -durationHours);
    }
  }
  return null;
}

export function findNextModelPeriod(
  data: RentalData, equipment: EquipmentModel, request: NextAvailabilityRequest, now: string,
): NextAvailabilityResult {
  const { earliest, durationMinutes, withinOpeningHours } = request;
  if (!isWallTime(earliest)) return { error: "Enter the earliest pickup date and time." };
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes < 1) return { error: "Enter a duration in whole minutes." };
  const start = earliest > now ? earliest : now;
  let best: RentalPeriod | null = null;
  const durationHours = durationMinutes / 60;

  for (const { resource, blocks } of sortedModelBlocks(data, equipment, now)) {
    for (const window of freeWindows(blocks, start, "9999-12-31T23:59")) {
      if (best && window.start >= best.start) break;
      const freeTime = asCalendarDate(window.end).getTime() - asCalendarDate(window.start).getTime();
      if (freeTime < durationMinutes * 60_000) continue;
      const pickup = withinOpeningHours
        ? firstOpeningHoursStart(window.start, addHours(window.end, -durationHours), durationHours, data.openingHours)
        : window.start;
      if (!pickup) continue;
      if (!best || pickup < best.start) best = { resource, start: pickup, end: addHours(pickup, durationHours) };
      break;
    }
    if (best?.start === start) break;
  }
  return { period: best };
}
