import { day } from "../domain/dates.ts";
import { statusOf } from "../domain/rentals.ts";
import type { Reservation } from "../domain/rentals.ts";

export type BookingActivity = "all" | "active" | "pickups" | "returns" | "overdue";
export type BookingFilter = BookingActivity | "Reserved" | "Returned" | "Cancelled";

export function matchesBookingFilter(reservation: Reservation, filter: BookingFilter, now: string) {
  const status = statusOf(reservation, now);
  switch (filter) {
    case "all": return true;
    case "pickups": return status === "Reserved" && day(reservation.start) === day(now);
    case "returns": return (status === "On rent" || status === "Reserved" || status === "Overdue") && day(reservation.end) === day(now);
    case "active": return status === "On rent" || status === "Overdue";
    case "overdue": return status === "Overdue";
    default: return status === filter;
  }
}
