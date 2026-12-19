import { addDays, addHours, at, day } from "./dates.ts";
import { fleet } from "./fleet.ts";
import type { RentalData, Reservation } from "./rentals.ts";

const originalUnitIds = new Set(["PT-01", "PT-02", "SE-01", "SE-02", "GO-01", "CL-01", "CL-02", "SE-03"]);
const renters = ["Cedar Workshop", "Alex Reed", "Northline Builders", "Sofia Park", "Mason Brooks", "Lakeview Landscaping", "Quinn Bell", "Westgate Renovations", "Drew James", "Ellis Ford", "Stoneworks Crew"];

function demoReservation(
  id: string, resource: string, customer: string, start: string, end: string, pickedUp: string | null, returned: string | null,
): Reservation {
  return { id, resource, customer, start, end, pickedUp, returned, source: "Staff", note: "", cancelled: false };
}

export function expansionSamples(now: string): RentalData {
  const reservations: RentalData["reservations"] = [];
  const maintenance: RentalData["maintenance"] = [];
  const date = day(now);
  const slot = (offset: number, time: string) => at(addDays(date, offset), time);
  const pickupTimes = ["08:00", "08:30", "09:15", "10:00", "11:30", "13:15", "15:00"];
  const returnTimes = ["11:00", "12:30", "14:00", "15:00", "16:30"];
  fleet.filter(asset => !originalUnitIds.has(asset.id)).forEach((asset, index) => {
    function reserve(suffix: string, start: string, end: string, pickedUp: string | null = null, returned: string | null = null) {
      reservations.push(demoReservation(`TD-${asset.id}-${suffix}`, asset.id, renters[(index + suffix.length) % renters.length], start, end, pickedUp, returned));
    }

    if (asset.name === "Carpet Extractor") {
      reserve("event-cleanup", slot(1, "14:00"), slot(3, "11:00"));
      return;
    }

    if (index % 2 === 0) {
      reserve("past", slot(-4, "08:00"), slot(-3, "16:00"), slot(-4, "08:20"), slot(-3, "15:40"));
    }
    if (index % 13 === 1) {
      reserve("late", slot(-2, "08:00"), slot(-1, "17:00"), slot(-2, "09:00"));
    } else if (index % 7 === 0) {
      reserve("out", slot(-1, "10:00"), slot(0, returnTimes[index % returnTimes.length]), slot(-1, "10:20"));
    } else if (index % 3 !== 2) {
      const start = slot(0, pickupTimes[index % pickupTimes.length]);
      reserve("today", start, addHours(start, index % 4 === 1 ? 2.5 : 6));
    }

    const future = 1 + index % 5;
    if (index % 9 === 2) {
      maintenance.push({ id: `MT-${asset.id}`, resource: asset.id, start: slot(future, "08:00"), end: slot(future + 1, "14:00"), title: "Fleet inspection" });
    } else if (index % 13 !== 1) {
      reserve("next", slot(future, pickupTimes[index % pickupTimes.length]), slot(future + 1 + index % 2, "16:00"));
    }
  });
  return { reservations, maintenance };
}

export function sampleData(now: string): RentalData {
  const today = day(now);
  const slot = (offset: number, time: string) => at(addDays(today, offset), time);
  function reservation(
    n: number, resource: string, customer: string, start: string, end: string,
    pickedUp: string | null = null, returned: string | null = null,
  ): Reservation {
    return {
      ...demoReservation(`TD-${1040 + n}`, resource, customer, start, end, pickedUp, returned),
      source: n % 3 ? "Staff" : "Public",
    };
  }

  const expansion = expansionSamples(now);
  return {
    reservations: [
      reservation(1, "PT-01", "Liam Carter", slot(-1, "09:00"), slot(1, "16:00"), slot(-1, "11:00")),
      reservation(2, "PT-01", "Avery Brooks", slot(2, "08:00"), slot(4, "17:00")),
      reservation(3, "PT-02", "Nora Patel", slot(-2, "06:00"), slot(-1, "17:00"), slot(-2, "09:00"), slot(-1, "13:00")),
      reservation(4, "PT-02", "Mia Torres", slot(0, "13:00"), slot(2, "16:00")),
      reservation(5, "SE-01", "Westside Paving", slot(-2, "09:00"), slot(-1, "16:00"), slot(-2, "08:00")),
      reservation(6, "SE-01", "Julian Wells", slot(1, "09:00"), slot(3, "19:00")),
      reservation(7, "SE-02", "Casey Morgan", slot(-2, "07:00"), slot(-1, "17:00")),
      reservation(8, "SE-02", "Hannah Lee", slot(0, "09:00"), slot(0, "22:00"), addHours(now, -2)),
      reservation(9, "SE-02", "Oliver Shaw", slot(2, "13:00"), slot(4, "17:00")),
      reservation(10, "GO-01", "Greenline Gardens", slot(1, "08:00"), slot(3, "16:00")),
      reservation(11, "CL-01", "Sam Wilson", slot(-1, "08:00"), slot(0, "20:00"), slot(-1, "09:00")),
      reservation(12, "CL-01", "Jamie Chen", slot(2, "09:00"), slot(4, "15:00")),
      reservation(13, "CL-02", "Taylor Grant", slot(0, "09:00"), slot(1, "17:00")),
      reservation(14, "CL-02", "Riley Cooper", slot(3, "11:00"), slot(4, "18:00")),
      reservation(15, "SE-03", "Jordan Ellis", slot(-2, "09:00"), slot(-1, "16:00"), slot(-2, "09:00"), slot(-1, "18:00")),
      ...expansion.reservations,
    ],
    maintenance: [
      { id: "MT-01", resource: "GO-01", start: slot(-2, "07:00"), end: slot(0, "07:00"), title: "Blade service" },
      { id: "MT-02", resource: "SE-03", start: slot(1, "09:00"), end: slot(3, "14:00"), title: "Electrical inspection" },
      ...expansion.maintenance,
    ],
  };
}
