import { addDays, addHours, asCalendarDate, at, day, rangeLabel } from "../domain/dates.ts";
import { openingWindow } from "../domain/openingHours.ts";
import type { OpeningHours } from "../domain/openingHours.ts";
import { overlaps } from "../domain/rentals.ts";
import type { RentalData, RentalPeriod, Reservation } from "../domain/rentals.ts";
import { matchesBookingFilter } from "./reservationFilters.ts";
import type { BookingActivity } from "./reservationFilters.ts";

export const zoomLevels = {
  fortnight: { label: "14-day overview", columns: 14, days: 84, minutes: 1440, minCellWidth: 45 },
  week: { label: "7-day overview", columns: 7, days: 84, minutes: 1440, minCellWidth: 60 },
  hour: { label: "Hourly columns", columns: 24, days: 14, minutes: 60, minCellWidth: 36 },
  halfHour: { label: "30-minute columns", columns: 24, days: 14, minutes: 30, minCellWidth: 36 },
} as const;

export type TimelineZoom = keyof typeof zoomLevels;
export type TimelineViewport = { start: string; end: string };
type TimelineNavigation = { startDate: string; target: string };

export function bufferedTimeline(target: string, zoom: TimelineZoom): TimelineNavigation {
  return { startDate: addDays(day(target), -Math.floor(zoomLevels[zoom].days / 2)), target };
}

export function adjacentTimeline(startDate: string, zoom: TimelineZoom, viewport: TimelineViewport, direction: -1 | 1): TimelineNavigation {
  const { days, minutes } = zoomLevels[zoom];
  const width = (asCalendarDate(viewport.end).getTime() - asCalendarDate(viewport.start).getTime()) / 3_600_000;
  const step = Math.max(width / 2, width - minutes / 60);
  return { startDate: addDays(startDate, direction * Math.floor(days / 2)), target: addHours(viewport.start, direction * step) };
}

export function viewportLabel({ start, end }: TimelineViewport) {
  const first = day(start);
  const last = day(addHours(end, -1 / 60));
  const days = (asCalendarDate(last).getTime() - asCalendarDate(first).getTime()) / 86_400_000 + 1;
  return rangeLabel(first, Math.max(1, days));
}

export type TimelineLayer = "both" | "plan" | "actual";
export type TimelineActivity = BookingActivity | "maintenance";
export const activityOptions = {
  all: { label: "All activity", layer: "both" },
  active: { label: "On rent", layer: "actual" },
  pickups: { label: "Pickups today", layer: "plan" },
  returns: { label: "Returns today", layer: "both" },
  overdue: { label: "Overdue", layer: "actual" },
  maintenance: { label: "Maintenance", layer: "plan" },
} as const satisfies Record<TimelineActivity, { label: string; layer: TimelineLayer }>;
export const activities = Object.keys(activityOptions) as TimelineActivity[];

export function supportsActivity(layer: TimelineLayer, activity: TimelineActivity) {
  const required = activityOptions[activity].layer;
  return required === "both" || layer === "both" || layer === required;
}

export type TimelineBookmark = {
  navigation: TimelineNavigation;
  visibleStart: string;
  zoom: TimelineZoom;
  category: string;
  query: string;
  layer: TimelineLayer;
  activity: TimelineActivity;
  collapsed: string[];
};

export function defaultTimeline(now: string): TimelineBookmark {
  const target = at(now);
  return { navigation: bufferedTimeline(target, "week"), visibleStart: target, zoom: "week",
    category: "", query: "", layer: "both", activity: "all", collapsed: [] };
}

export function timelineActivity(
  data: RentalData, resources: ReadonlySet<string>, now: string,
  start: string, end: string, layer: TimelineLayer, activity: TimelineActivity,
) {
  const maintenance = layer === "actual" ? [] : data.maintenance.filter(block =>
    resources.has(block.resource) && overlaps(block.start, block.end, start, end));
  const counts = { all: 0, active: 0, pickups: 0, returns: 0, overdue: 0, maintenance: maintenance.length };
  const entries: { reservation: Reservation; planned: boolean; actual: RentalPeriod | null }[] = [];

  for (const reservation of data.reservations) {
    if (reservation.cancelled || !resources.has(reservation.resource)) continue;
    const planned = layer !== "actual" && overlaps(reservation.start, reservation.end, start, end);
    let actual: RentalPeriod | null = null;
    if (layer !== "plan" && reservation.pickedUp) {
      const finish = reservation.returned ?? (reservation.pickedUp >= now ? addHours(reservation.pickedUp, 1 / 60) : now);
      if (overlaps(reservation.pickedUp, finish, start, end)) {
        actual = { resource: reservation.resource, start: reservation.pickedUp, end: finish };
      }
    }

    for (const option of activities) {
      if (option === "maintenance") continue;
      if (!(planned || actual) || !supportsActivity(layer, option) || !matchesBookingFilter(reservation, option, now)) continue;
      counts[option]++;
      if (option === activity) entries.push({ reservation, planned, actual });
    }
  }
  return { entries, counts, maintenance: activity === "all" || activity === "maintenance" ? maintenance : [] };
}

const minuteOfDay = (value: string) => Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));

export function timelineBucket(value: string, minutes: number) {
  return addHours(at(day(value)), Math.floor(minuteOfDay(value) / minutes) * minutes / 60);
}

export function timelineClosedColumns(start: string, days: number, minutes: number, hours?: OpeningHours) {
  const columns = new Map<string, "closed" | { before: number; after: number }>();
  for (let offset = 0; offset < days; offset++) {
    const date = addDays(start, offset);
    const window = openingWindow(date, hours);
    if (minutes === 1440) {
      if (!window) columns.set(at(date), "closed");
      continue;
    }

    const opens = window ? minuteOfDay(window.start) : 1440;
    const closes = window ? minuteOfDay(window.end) : 0;
    for (let left = 0; left < 1440; left += minutes) {
      const right = left + minutes;
      const time = addHours(at(date), left / 60);
      if (right <= opens || left >= closes) {
        columns.set(time, "closed");
      } else {
        const before = Math.max(0, opens - left) / minutes * 100;
        const after = Math.max(0, right - closes) / minutes * 100;
        if (before || after) columns.set(time, { before, after });
      }
    }
  }
  return columns;
}

export function timelineSelection(start: string, end: string, minutes: number) {
  const first = timelineBucket(start, minutes);
  const last = timelineBucket(end, minutes);
  const boundary = end === last && first < last ? last : addHours(last, minutes / 60);
  return minutes === 1440
    ? { start: at(first, "09:00"), end: at(boundary, "09:00") }
    : { start: first, end: boundary };
}

export function shiftReservation(start: string, end: string, newStart: string) {
  const duration = asCalendarDate(end).getTime() - asCalendarDate(start).getTime();
  return { start: newStart, end: addHours(newStart, duration / 3_600_000) };
}
