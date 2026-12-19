import { isWallTime } from "./dates.ts";
import { equipmentModels, findUnit } from "./fleet.ts";
import type { EquipmentModel, InventoryModel } from "./fleet.ts";
import { withinOpeningHours } from "./openingHours.ts";
import type { OpeningHours } from "./openingHours.ts";

export interface RentalPeriod {
  resource: string;
  start: string;
  end: string;
}

export interface Reservation extends RentalPeriod {
  id: string;
  customer: string;
  note: string;
  source: "Staff" | "Public";
  pickedUp: string | null;
  returned: string | null;
  cancelled: boolean;
}

export interface Maintenance extends RentalPeriod {
  id: string;
  title: string;
}

export interface RentalData {
  reservations: Reservation[];
  maintenance: Maintenance[];
  openingHours?: OpeningHours;
  inventory?: InventoryModel[];
}

export type Status = "Reserved" | "On rent" | "Overdue" | "Returned" | "Cancelled";
export type ReservationInput = RentalPeriod & { customer: string; note: string };
export type ModelReservationInput = Omit<ReservationInput, "resource">;
export type MaintenanceInput = Omit<Maintenance, "id">;
export type Command =
  | { type: "reserve"; input: ReservationInput; source: Reservation["source"] }
  | { type: "reserve-model"; modelId: string; input: ModelReservationInput }
  | { type: "block-time"; input: MaintenanceInput }
  | { type: "reschedule"; id: string; input: RentalPeriod & { customer?: string; note?: string }; expectedPeriod?: RentalPeriod }
  | { type: "pickup" | "return"; id: string; timestamp: string }
  | { type: "cancel"; id: string };

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  aStart < bEnd && bStart < aEnd;

export function statusOf(reservation: Reservation, now: string): Status {
  if (reservation.cancelled) return "Cancelled";
  if (reservation.returned) return "Returned";
  if (!reservation.pickedUp) return "Reserved";
  return reservation.end <= now ? "Overdue" : "On rent";
}

type RentalBlockOptions = { ignoreId?: string; staffPlanning?: boolean };

export function* rentalBlocks(data: RentalData, resource: string, now: string, { ignoreId, staffPlanning }: RentalBlockOptions = {}) {
  for (const item of data.maintenance) {
    if (item.resource === resource) {
      yield { start: item.start, end: item.end, reason: "This equipment is scheduled for maintenance during that time." };
    }
  }
  for (const item of data.reservations) {
    if (item.resource !== resource || item.id === ignoreId || item.cancelled) continue;
    if (item.returned) {
      yield { start: item.pickedUp ?? item.start, end: item.returned, reason: "This period overlaps a recorded rental." };
      continue;
    }
    const overdue = item.pickedUp && item.end <= now;
    // Staff may schedule from the current minute onward without assuming the unit is ready for pickup.
    const end = overdue ? (staffPlanning ? now : "9999-12-31T23:59") : item.end;
    yield {
      start: item.pickedUp && item.pickedUp < item.start ? item.pickedUp : item.start,
      end,
      reason: overdue
        ? "This unit has an overdue rental. Choose another unit or record its return."
        : "This equipment is already booked during that time.",
    };
  }
}

function periodError(data: RentalData, period: RentalPeriod, now: string, invalidRange: string, options?: RentalBlockOptions) {
  const { resource, start, end } = period;
  const unit = findUnit(data.inventory, resource);
  if (!unit) return "Choose a piece of equipment.";
  if (unit.retired) return "This equipment unit has been removed. Choose another unit.";
  if (!isWallTime(start) || !isWallTime(end) || start >= end) return invalidRange;
  for (const block of rentalBlocks(data, resource, now, options)) {
    if (overlaps(start, end, block.start, block.end)) return block.reason;
  }
  return null;
}

export function availability(data: RentalData, period: RentalPeriod, now: string, ignoreId?: string) {
  return periodError(data, period, now, "Return must be after pickup.", { ignoreId });
}

export function availableModelUnits(data: RentalData, equipment: EquipmentModel, start: string, end: string, now: string) {
  return equipment.units.filter(unit => !availability(data, { resource: unit.id, start, end }, now));
}

export function publicPeriodError(data: RentalData, start: string, end: string, now: string) {
  if (!isWallTime(start) || !isWallTime(end) || start >= end) return "Return must be after pickup.";
  if (start < now) return "Choose a pickup time in the future.";
  if (!withinOpeningHours(start, data.openingHours) || !withinOpeningHours(end, data.openingHours)) {
    return "Pickup and return must be during opening hours.";
  }
  return null;
}

type CommandResult = { data: RentalData; reservation: Reservation } | { data: RentalData; maintenance: Maintenance } | { error: string };
const withReservation = (data: RentalData, reservation: Reservation): CommandResult => ({
  data: {
    ...data,
    reservations: data.reservations.some(item => item.id === reservation.id)
      ? data.reservations.map(item => item.id === reservation.id ? reservation : item)
      : [...data.reservations, reservation],
  },
  reservation,
});

export function applyCommand(data: RentalData, command: Command, now: string, newId: (prefix: "TD" | "MT") => string): CommandResult {
  if (command.type === "block-time") {
    const title = command.input.title.trim();
    if (!title || title.length > 80) return { error: "Enter a reason for the block using up to 80 characters." };
    const error = periodError(data, command.input, now, "Block end must be after its start.");
    if (error) return { error };
    const maintenance = { ...command.input, title, id: newId("MT") };
    return { data: { ...data, maintenance: [...data.maintenance, maintenance] }, maintenance };
  }

  if (command.type === "reserve-model" || (command.type === "reserve" && command.source === "Public")) {
    const error = publicPeriodError(data, command.input.start, command.input.end, now);
    if (error) return { error };
  }
  if (command.type === "reserve-model") {
    const { modelId } = command;
    const equipment = equipmentModels(data.inventory).find(({ model }) => model.id === modelId);
    if (!equipment) return { error: "Choose a tool model." };
    const { start, end } = command.input;
    const [unit] = availableModelUnits(data, equipment, start, end, now);
    if (!unit) return { error: "No single unit is available for that entire rental. Choose a different date or time." };
    command = { type: "reserve", source: "Public", input: { ...command.input, resource: unit.id } };
  }
  const item = command.type === "reserve" ? undefined : data.reservations.find(entry => entry.id === command.id);
  if (command.type !== "reserve" && !item) return { error: "This reservation is no longer available." };

  if (command.type === "reserve" || command.type === "reschedule") {
    const { resource, start, end } = command.input;
    const customer = (command.input.customer ?? item?.customer ?? "").trim();
    const note = (command.input.note ?? item?.note ?? "").trim();
    if (!customer || customer.length > 80 || note.length > 180) return { error: "Enter a customer name and keep notes under 180 characters." };
    if (item && statusOf(item, now) !== "Reserved") return { error: "Only a reservation awaiting pickup can be rescheduled." };
    if (command.type === "reschedule" && item && command.expectedPeriod) {
      const { resource, start, end } = command.expectedPeriod;
      if (item.resource !== resource || item.start !== start || item.end !== end) {
        return { error: "This reservation changed while you were dragging. Try again." };
      }
    }
    if (!item || item.resource !== resource || item.start !== start || item.end !== end) {
      const staffPlanning = command.type === "reschedule" || command.source === "Staff";
      const error = periodError(data, { resource, start, end }, now, "Return must be after pickup.", { ignoreId: item?.id, staffPlanning });
      if (error) return { error };
    }
    const fields = { resource, start, end, customer, note };
    return withReservation(data, item ? { ...item, ...fields } : {
      ...fields, id: newId("TD"), source: command.type === "reserve" ? command.source : "Staff",
      pickedUp: null, returned: null, cancelled: false,
    });
  }

  if (!item) return { error: "This reservation is no longer available." };
  if (command.type === "cancel") {
    return statusOf(item, now) === "Reserved"
      ? withReservation(data, { ...item, cancelled: true })
      : { error: "Only a reservation awaiting pickup can be cancelled." };
  }

  const timestamp = command.timestamp;
  if (!isWallTime(timestamp) || timestamp > now) return { error: "Enter an actual time at or before the current time." };
  if (command.type === "return") {
    if (!item.pickedUp || item.returned || item.cancelled) return { error: "This equipment is not checked out on this reservation." };
    if (timestamp <= item.pickedUp) return { error: "Return must be after the recorded pickup." };
    return withReservation(data, { ...item, returned: timestamp });
  }

  if (statusOf(item, now) !== "Reserved") return { error: "This reservation is no longer awaiting pickup." };
  if (findUnit(data.inventory, item.resource)?.retired) return { error: "This equipment unit has been removed. Reassign or cancel the reservation." };
  if (data.maintenance.some(block => block.resource === item.resource && block.start <= now && timestamp < block.end)) {
    return { error: "This pickup would overlap scheduled maintenance." };
  }
  if (data.reservations.some(other =>
    other.id !== item.id && other.resource === item.resource && !other.cancelled
      && other.pickedUp && (!other.returned || other.returned > timestamp)
  )) return { error: "This equipment is already checked out, or the pickup would overlap a recorded rental." };
  return withReservation(data, { ...item, pickedUp: timestamp });
}
