import type { PublicCalendar, RentalService } from "../application/rentalService.ts";
import { addDays, isWallTime, wallTime } from "../domain/dates.ts";
import { categories, demoInventory, equipmentModels, findUnit } from "../domain/fleet.ts";
import type { Asset, InventoryModel } from "../domain/fleet.ts";
import { applyEquipmentCommand, validModel, validUnitCode } from "../domain/equipment.ts";
import { findNextModelPeriod, fitModelRentalPeriod, modelDateAvailability } from "../domain/modelAvailability.ts";
import { defaultOpeningHours, isOpeningHours } from "../domain/openingHours.ts";
import { applyCommand, availableModelUnits, publicPeriodError } from "../domain/rentals.ts";
import type { Command, Maintenance, RentalData, Reservation, RentalPeriod } from "../domain/rentals.ts";
import { expansionSamples, sampleData } from "../domain/sample.ts";

const storageKey = "daypilot.tooldesk.v1";
const openedAt = wallTime(new Date());
const initialData = sampleData(openedAt);
const expansion = expansionSamples(openedAt);
const fleetRevision = 2;

function isRecord(item: unknown): item is Record<string, unknown> {
  return typeof item === "object" && item !== null && !Array.isArray(item);
}

function isInventory(value: unknown): value is InventoryModel[] {
  if (!Array.isArray(value)) return false;
  const modelIds = new Set<string>();
  const unitIds = new Set<string>();
  for (const group of value) {
    if (!isRecord(group) || !isRecord(group.model) || !Array.isArray(group.units)) return false;
    const model = group.model;
    if (typeof model.id !== "string" || !model.id || modelIds.has(model.id)
      || typeof model.name !== "string" || typeof model.rate !== "number" || typeof model.description !== "string"
      || !validModel(model as unknown as Asset)) return false;
    modelIds.add(model.id);
    for (const unit of group.units) {
      if (!isRecord(unit) || typeof unit.id !== "string" || !validUnitCode(unit.id) || unitIds.has(unit.id.toLowerCase())
        || (unit.label !== undefined && typeof unit.label !== "string")
        || (unit.retired !== undefined && typeof unit.retired !== "boolean")) return false;
      unitIds.add(unit.id.toLowerCase());
    }
  }
  return true;
}

function isPeriod(item: Record<string, unknown>): item is Record<string, unknown> & RentalPeriod {
  return typeof item.resource === "string"
    && isWallTime(item.start) && isWallTime(item.end) && item.start < item.end;
}

function isReservation(item: unknown): item is Reservation {
  return isRecord(item) && isPeriod(item) && typeof item.id === "string"
    && typeof item.customer === "string" && typeof item.note === "string" && typeof item.cancelled === "boolean"
    && (item.source === "Staff" || item.source === "Public")
    && (item.pickedUp === null || isWallTime(item.pickedUp))
    && (item.returned === null || (isWallTime(item.returned) && isWallTime(item.pickedUp) && item.pickedUp < item.returned));
}

function isMaintenance(item: unknown): item is Maintenance {
  return isRecord(item) && isPeriod(item) && typeof item.id === "string" && typeof item.title === "string";
}

function readData(): RentalData {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return initialData;
    const value: unknown = JSON.parse(raw);
    if (isRecord(value) && Array.isArray(value.reservations) && value.reservations.every(isReservation)
      && Array.isArray(value.maintenance) && value.maintenance.every(isMaintenance)
      && (value.inventory === undefined || isInventory(value.inventory))) {
      const openingHours = isOpeningHours(value.openingHours) ? value.openingHours : undefined;
      const inventory = value.inventory;
      const knownIds = new Set((inventory ?? demoInventory).flatMap(group => group.units.map(unit => unit.id)));
      const known = (item: RentalPeriod) => knownIds.has(item.resource);
      if (value.reservations.every(known) && value.maintenance.every(known)) {
        return value.fleetRevision === fleetRevision || inventory
          ? { reservations: value.reservations, maintenance: value.maintenance, openingHours, inventory }
          : { reservations: [...value.reservations, ...expansion.reservations], maintenance: [...value.maintenance, ...expansion.maintenance], openingHours };
      }
    }
  } catch {
    // A blocked or invalid store can still display sample data.
  }
  return initialData;
}

function writeData(data: RentalData) {
  localStorage.setItem(storageKey, JSON.stringify({ ...data, fleetRevision }));
}

function locked<T>(operation: () => T): Promise<T> {
  return navigator.locks ? navigator.locks.request(storageKey, operation) : Promise.resolve().then(operation);
}

function newId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const suffix = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `${prefix}-${suffix}`;
}

function saveCommand(command: Command) {
  return locked(() => {
    const result = applyCommand(readData(), command, wallTime(new Date()), newId);
    if ("data" in result) writeData(result.data);
    return result;
  });
}

function subscribe(onChange: () => void) {
  function refresh(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) onChange();
  }
  window.addEventListener("storage", refresh);
  return () => window.removeEventListener("storage", refresh);
}

function equipmentFor(data: RentalData, modelId: string) {
  const equipment = equipmentModels(data.inventory).find(({ model }) => model.id === modelId);
  if (!equipment) throw new Error("This equipment model is unavailable.");
  return equipment;
}

export const browserRentalService: RentalService = {
  staff: {
    subscribe,
    async loadWorkspace() {
      return readData();
    },
    async findNextAvailable(modelId, request) {
      const data = readData();
      return findNextModelPeriod(data, equipmentFor(data, modelId), request, wallTime(new Date()));
    },
    async saveEquipment(command) {
      return locked(() => {
        const result = applyEquipmentCommand(readData(), command, wallTime(new Date()), () => newId("MODEL"));
        if ("error" in result) return result;
        writeData(result.data);
        return null;
      });
    },
    async execute(command) {
      const result = await saveCommand(command.type === "reserve" ? { ...command, source: "Staff" } : command);
      if ("reservation" in result) return { reservation: result.reservation };
      if ("maintenance" in result) return { maintenance: result.maintenance };
      return result;
    },
    async saveOpeningHours(hours) {
      if (!isOpeningHours(hours)) return { error: "Each open day needs a closing time later than its opening time." };
      await locked(() => writeData({ ...readData(), openingHours: hours }));
      return null;
    },
    async resetDemo() {
      await locked(() => {
        const { inventory, openingHours } = readData();
        const sample = sampleData(wallTime(new Date()));
        const activeIds = new Set(equipmentModels(inventory).flatMap(group => group.units.map(unit => unit.id)));
        writeData({
          inventory, openingHours,
          reservations: sample.reservations.filter(item => activeIds.has(item.resource)),
          maintenance: sample.maintenance.filter(item => activeIds.has(item.resource)),
        });
      });
    },
  },
  publicBooking: {
    subscribe,
    async loadCatalog() {
      const models = equipmentModels(readData().inventory).filter(({ units }) => units.length).map(({ model }) => model);
      return { categories, models };
    },
    async loadCalendar(modelId, { startDate, endDate }) {
      const data = readData();
      const now = wallTime(new Date());
      const status = modelDateAvailability(data, equipmentFor(data, modelId), now);
      const days: PublicCalendar["days"] = {};
      for (let date = startDate; date < endDate; date = addDays(date, 1)) days[date] = status(date);
      return { days, openingHours: data.openingHours ?? defaultOpeningHours };
    },
    async quote(modelId, times) {
      const data = readData();
      const equipment = equipmentFor(data, modelId);
      const now = wallTime(new Date());
      const periodError = publicPeriodError(data, times.start, times.end, now);
      const availableUnits = periodError ? 0 : availableModelUnits(data, equipment, times.start, times.end, now).length;
      const suggested = availableUnits ? null : fitModelRentalPeriod(data, equipment, times, now);
      return { availableUnits, periodError, suggested };
    },
    async reserve(modelId, input) {
      const result = await saveCommand({ type: "reserve-model", modelId, input });
      if ("error" in result) return result;
      if (!("reservation" in result)) throw new Error("The booking did not return a confirmation.");
      const { id, start, end, customer } = result.reservation;
      return { confirmation: { id, start, end, customer, equipmentName: findUnit(result.data.inventory, result.reservation.resource)?.name ?? "Equipment" } };
    },
  },
};
