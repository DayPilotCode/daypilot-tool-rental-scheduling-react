export const at = (date: string, time = "00:00") => `${date.slice(0, 10)}T${time}`;
export const day = (date: string) => date.slice(0, 10);
export const wallTime = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function asCalendarDate(value: string) {
  return new Date(`${value.length === 10 ? at(value) : value}Z`);
}

export function addDays(value: string, days: number) {
  const date = asCalendarDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, value.length);
}

export function addHours(value: string, hours: number) {
  const date = asCalendarDate(value);
  return new Date(date.getTime() + Math.round(hours * 3_600_000)).toISOString().slice(0, 16);
}

export function monday(value: string) {
  const weekday = asCalendarDate(day(value)).getUTCDay();
  return addDays(day(value), -((weekday + 6) % 7));
}

export function formatDate(value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(asCalendarDate(value));
}

export const standardDate = (value: string) => formatDate(value, { month: "short", day: "numeric" });
export const shortTime = (value: string) => formatDate(value, { hour: "numeric", minute: "2-digit" });
export const dateTime = (value: string) => `${standardDate(value)}, ${shortTime(value)}`;

export function rangeLabel(start: string, days: number) {
  if (days === 1) return formatDate(start, { month: "long", day: "numeric", year: "numeric" });
  const end = addDays(start, days - 1);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .formatRange(asCalendarDate(start), asCalendarDate(end));
}

export function nextPickup(now: string) {
  return at(addDays(day(now), 1), "09:00");
}

export function isWallTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const calendar = asCalendarDate(value);
  return Number.isFinite(calendar.getTime()) && calendar.toISOString().slice(0, 16) === value;
}
