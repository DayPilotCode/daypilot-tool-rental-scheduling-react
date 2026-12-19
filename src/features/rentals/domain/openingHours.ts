import { asCalendarDate, at, day } from "./dates.ts";

export const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export type Weekday = typeof weekdays[number];
type DailyHours = { open: string; close: string };
export type OpeningHours = Record<Weekday, DailyHours | null>;

export const defaultDailyHours = { open: "09:00", close: "17:00" };
export const defaultOpeningHours: OpeningHours = {
  Monday: defaultDailyHours, Tuesday: defaultDailyHours, Wednesday: defaultDailyHours, Thursday: defaultDailyHours,
  Friday: defaultDailyHours, Saturday: defaultDailyHours, Sunday: defaultDailyHours,
};

function isDailyHours(value: unknown): value is DailyHours {
  if (!value || typeof value !== "object" || !("open" in value) || !("close" in value)) return false;
  const { open, close } = value;
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return typeof open === "string" && typeof close === "string" && time.test(open) && time.test(close) && open < close;
}

export function isOpeningHours(value: unknown): value is OpeningHours {
  if (!value || typeof value !== "object") return false;
  const hours = value as Partial<OpeningHours>;
  return weekdays.every(weekday => hours[weekday] === null || isDailyHours(hours[weekday]));
}

export function openingWindow(date: string, hours = defaultOpeningHours) {
  const weekday = weekdays[(asCalendarDate(day(date)).getUTCDay() + 6) % 7];
  const period = hours[weekday];
  return period && { start: at(date, period.open), end: at(date, period.close) };
}

export function withinOpeningHours(time: string, hours?: OpeningHours) {
  const window = openingWindow(time, hours);
  return window !== null && time >= window.start && time <= window.end;
}
