import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, isWallTime, monday } from "../src/features/rentals/domain/dates.ts";
import { adjacentTimeline, bufferedTimeline, defaultTimeline, shiftReservation, supportsActivity, timelineActivity, timelineClosedColumns, timelineSelection, viewportLabel } from "../src/features/rentals/application/timelineView.ts";
import { timelineStats } from "../src/features/rentals/application/timelineStats.ts";
import { fleet, fleetModels, modelsById } from "../src/features/rentals/domain/fleet.ts";
import { findNextModelPeriod, fitModelRentalPeriod, lastSelectableDate, modelDateAvailability } from "../src/features/rentals/domain/modelAvailability.ts";
import { defaultOpeningHours, isOpeningHours } from "../src/features/rentals/domain/openingHours.ts";
import { applyCommand, availability, availableModelUnits, statusOf } from "../src/features/rentals/domain/rentals.ts";
import type { Command, RentalData, Reservation } from "../src/features/rentals/domain/rentals.ts";
import { sampleData } from "../src/features/rentals/domain/sample.ts";

const now = "2026-12-16T12:00";
const input = { resource: "PT-01", start: "2026-12-17T09:00", end: "2026-12-18T09:00", customer: "Test renter", note: "" };
const reservation: Reservation = { ...input, id: "TD-1", source: "Staff", pickedUp: null, returned: null, cancelled: false };
const state = (reservations: Reservation[] = []): RentalData => ({ reservations, maintenance: [] });
const run = (data: RentalData, command: Command, clock = now) => applyCommand(data, command, clock, prefix => `${prefix}-2`);

test("availability rejects overlap and permits back-to-back bookings", () => {
  const data = state([reservation]);
  assert.match(availability(data, input, now) ?? "", /already booked/);
  assert.equal(availability(data, { ...input, start: input.end, end: "2026-12-19T09:00" }, now), null);
  assert.equal(availability(data, { ...input, resource: "PT-02" }, now), null);
  assert.equal(availability(data, input, now, reservation.id), null);
});

test("maintenance blocks both booking and physical handover", () => {
  const data = { ...state([reservation]), maintenance: [{ ...input, id: "MT-1", title: "Inspection" }] };
  assert.match(availability(data, input, now, reservation.id) ?? "", /scheduled for maintenance/);
  const result = run(data, { type: "pickup", id: reservation.id, timestamp: input.start }, input.start);
  assert.match("error" in result ? result.error : "", /overlap scheduled maintenance/);
});

test("staff can block a unit without changing its adjacent reservation or the other units in its model", () => {
  const data = state([reservation]);
  const period = { resource: input.resource, start: input.end, end: "2026-12-19T09:00" };
  const saved = run(data, { type: "block-time", input: { ...period, title: "  Inspection  " } });
  assert.ok("maintenance" in saved);
  assert.deepEqual(saved.maintenance, { ...period, id: "MT-2", title: "Inspection" });
  assert.deepEqual(saved.data.maintenance, [saved.maintenance]);
  assert.deepEqual(saved.data.reservations, [reservation]);
  assert.deepEqual(data.maintenance, []);
  const staff = run(saved.data, { type: "reserve", source: "Staff", input: { ...input, ...period } });
  assert.match("error" in staff ? staff.error : "", /scheduled for maintenance/);
  const publicBooking = run(saved.data, { type: "reserve-model", modelId: "PT-01", input: { ...input, ...period } });
  assert.ok("reservation" in publicBooking);
  assert.notEqual(publicBooking.reservation.resource, period.resource);
});

test("maintenance creation validates the input and rejects overlapping bookings and blocks", () => {
  const data = state([reservation]);
  const period = { resource: input.resource, start: input.end, end: "2026-12-19T09:00", title: "Inspection" };
  const block = (values: Partial<typeof period>, source = data) => run(source, { type: "block-time", input: { ...period, ...values } });
  const invalidCases = [
    { fields: { resource: "" }, message: /choose a piece of equipment/i },
    { fields: { end: period.start }, message: /after its start/ },
    { fields: { title: "  " }, message: /reason/ },
    { fields: { start: input.start }, message: /already booked/ },
  ];
  for (const { fields, message } of invalidCases) {
    const result = block(fields);
    assert.match("error" in result ? result.error : "", message);
  }
  const saved = block({});
  assert.ok("maintenance" in saved);
  const duplicate = block({}, saved.data);
  assert.match("error" in duplicate ? duplicate.error : "", /scheduled for maintenance/);
});

test("pickup and return preserve the planned window and enforce the actual timeline", () => {
  const pickup = "2026-12-16T10:00";
  const pickedUp = run(state([reservation]), { type: "pickup", id: reservation.id, timestamp: pickup });
  assert.ok("data" in pickedUp);
  assert.equal(statusOf(pickedUp.reservation, now), "On rent");
  assert.equal(pickedUp.reservation.start, reservation.start);
  assert.equal(pickedUp.reservation.end, reservation.end);
  assert.equal(pickedUp.reservation.pickedUp, pickup);

  const invalid = run(pickedUp.data, { type: "return", id: reservation.id, timestamp: pickup });
  assert.match("error" in invalid ? invalid.error : "", /after the recorded pickup/);

  const returned = run(pickedUp.data, { type: "return", id: reservation.id, timestamp: now });
  assert.ok("data" in returned);
  assert.equal(returned.reservation.returned, now);
  assert.equal(statusOf(returned.reservation, now), "Returned");
  assert.equal(availability(returned.data, input, now), null);
});

test("staff can plan future reservations on an overdue unit while pickup and public booking stay blocked", () => {
  const due = { ...reservation, start: "2026-12-14T09:00", end: "2026-12-15T09:00", pickedUp: "2026-12-14T10:00" };
  const future = { ...reservation, id: "TD-3", source: "Public" } satisfies Reservation;
  const data = state([due, future]);
  assert.equal(statusOf(due, now), "Overdue");
  assert.match(availability(data, input, now, future.id) ?? "", /overdue/);

  const edited = run(data, { type: "reschedule", id: future.id, input: { ...input, customer: "Updated renter", note: "Call before pickup" } });
  assert.ok("reservation" in edited);
  assert.deepEqual(edited.reservation, { ...future, customer: "Updated renter", note: "Call before pickup" });

  const later = { ...input, start: "2026-12-20T09:00", end: "2026-12-21T09:00" };
  const moved = run(data, { type: "reschedule", id: future.id, input: later });
  assert.ok("reservation" in moved);
  assert.deepEqual(moved.reservation, { ...future, start: later.start, end: later.end });
  const booked = run(data, { type: "reserve", input: later, source: "Staff" });
  assert.ok("reservation" in booked);
  assert.equal(booked.reservation.resource, due.resource);

  const conflicting = run(data, { type: "reserve", input, source: "Staff" });
  assert.match("error" in conflicting ? conflicting.error : "", /already booked/);
  const maintenance = { id: "MT-1", resource: later.resource, title: "Inspection", start: later.start, end: later.end };
  const blocked = run({ ...data, maintenance: [maintenance] }, { type: "reschedule", id: future.id, input: later });
  assert.match("error" in blocked ? blocked.error : "", /maintenance/);
  const past = run(data, { type: "reserve", input: { ...later, start: "2026-12-16T11:00" }, source: "Staff" });
  assert.match("error" in past ? past.error : "", /overdue/);

  const publicBlocked = run(data, { type: "reserve", input: later, source: "Public" });
  assert.match("error" in publicBlocked ? publicBlocked.error : "", /overdue/);
  const equipment = modelsById.get("PT-01")!;
  const modelBooking = { type: "reserve-model", modelId: equipment.model.id, input: later } as const;
  const alternate = run(data, modelBooking);
  assert.ok("reservation" in alternate);
  assert.notEqual(alternate.reservation.resource, due.resource);
  const onlyOverdueUnit = { ...data, inventory: [{ model: equipment.model, units: [{ id: due.resource }] }] };
  const unavailable = run(onlyOverdueUnit, modelBooking);
  assert.match("error" in unavailable ? unavailable.error : "", /No single unit/);

  const result = run(booked.data, { type: "pickup", id: booked.reservation.id, timestamp: now });
  assert.match("error" in result ? result.error : "", /already checked out/);
  const returned = run(onlyOverdueUnit, { type: "return", id: due.id, timestamp: now });
  assert.ok("data" in returned);
  const pickedUp = run(returned.data, { type: "pickup", id: future.id, timestamp: future.start }, future.start);
  assert.ok("reservation" in pickedUp);
  const availableAgain = run(returned.data, modelBooking);
  assert.ok("reservation" in availableAgain);
  assert.equal(availableAgain.reservation.resource, due.resource);
});

test("public and staff commands share availability and cancellation releases the slot", () => {
  const booked = run(state(), { type: "reserve", input, source: "Public" });
  assert.ok("data" in booked);
  assert.equal(booked.reservation.source, "Public");
  const duplicate = run(booked.data, { type: "reserve", input, source: "Staff" });
  assert.match("error" in duplicate ? duplicate.error : "", /already booked/);

  const cancelled = run(booked.data, { type: "cancel", id: booked.reservation.id });
  assert.ok("data" in cancelled);
  assert.equal(availability(cancelled.data, input, now), null);

  const past = run(state(), { type: "reserve", input: { ...input, start: "2026-12-15T10:00" }, source: "Public" });
  assert.match("error" in past ? past.error : "", /future/);
});

test("local wall times and sample scenarios work across calendar boundaries", () => {
  assert.equal(isWallTime("2026-02-29T09:00"), false);
  assert.equal(isWallTime("2028-02-29T09:00"), true);
  assert.equal(addDays("2026-12-31T09:00", 1), "2027-01-01T09:00");
  assert.equal(monday("2027-01-03"), "2026-12-28");
  const statuses = new Set(sampleData(now).reservations.map(item => statusOf(item, now)));
  assert.deepEqual(statuses, new Set(["On rent", "Reserved", "Returned", "Overdue"]));
});

test("freehand moves preserve duration and range creation uses the visible scale", () => {
  assert.deepEqual(shiftReservation("2026-12-30T09:15", "2026-12-30T09:55", "2027-01-01T12:53"), {
    start: "2027-01-01T12:53", end: "2027-01-01T13:33",
  });
  assert.deepEqual(timelineSelection("2026-12-30T09:13", "2026-12-30T10:00", 30), {
    start: "2026-12-30T09:00", end: "2026-12-30T10:00",
  });
  assert.deepEqual(timelineSelection("2026-12-30T09:30", "2026-12-30T09:30", 30), {
    start: "2026-12-30T09:30", end: "2026-12-30T10:00",
  });
  assert.deepEqual(timelineSelection("2026-12-30T10:20", "2026-12-31T15:00", 1440), {
    start: "2026-12-30T09:00", end: "2027-01-01T09:00",
  });
});

test("timeline navigation loads a buffer around the target and shifts an edge with overlap", () => {
  const date = "2026-12-18T12:15";
  assert.equal(defaultTimeline(date).visibleStart, "2026-12-18T00:00");
  assert.deepEqual(bufferedTimeline(date, "hour"), { startDate: "2026-12-11", target: date });
  assert.deepEqual(bufferedTimeline(date, "week"), { startDate: "2026-11-06", target: date });
  assert.deepEqual(adjacentTimeline("2026-12-11", "hour", {
    start: "2026-12-24T00:00", end: "2026-12-25T00:00",
  }, 1), { startDate: "2026-12-18", target: "2026-12-24T23:00" });
  assert.deepEqual(adjacentTimeline("2026-12-11", "hour", {
    start: "2026-12-11T00:00", end: "2026-12-12T00:00",
  }, -1), { startDate: "2026-12-04", target: "2026-12-10T01:00" });
  assert.match(viewportLabel({ start: "2026-12-18T00:00", end: "2026-12-25T00:00" }), /18.*24/);
});

test("a drag preserves current customer details and rejects an out-of-date position", () => {
  const updated = { ...reservation, customer: "Updated renter", note: "Leave at the counter" };
  const command: Command = {
    type: "reschedule", id: reservation.id, expectedPeriod: reservation,
    input: { resource: "PT-02", start: "2026-12-17T10:00", end: "2026-12-18T10:00" },
  };
  const moved = run(state([updated]), command);
  assert.ok("reservation" in moved);
  assert.deepEqual(moved.reservation, { ...updated, ...command.input });
  const stale = run(moved.data, command);
  assert.match("error" in stale ? stale.error : "", /changed while you were dragging/);
});

test("fleet models hold at least 50 individually bookable units with stable unique IDs", () => {
  assert.ok(fleet.length >= 50);
  assert.equal(new Set(fleet.map(asset => asset.id)).size, fleet.length);
  assert.ok(fleetModels.every(({ model, units }) => units.every(unit => unit.category === model.category && unit.name === model.name)));
  const sample = sampleData(now);
  const resourcesInUse = new Set(sample.reservations.map(item => item.resource));
  assert.ok(resourcesInUse.size >= 45);
  assert.ok(sample.reservations.every(item => fleet.some(asset => asset.id === item.resource)));
});

test("timeline stats use the visible equipment and counted handover bucket boundaries", () => {
  const stats = timelineStats([
    { ...reservation, start: "2026-12-16T08:20", end: "2026-12-17T10:00", pickedUp: "2026-12-16T08:20" },
    { ...reservation, id: "TD-2", start: "2026-12-17T08:45", end: "2026-12-18T00:00" },
    { ...reservation, id: "TD-3", resource: "PT-02" },
    { ...reservation, id: "TD-4", cancelled: true },
  ], new Set(["PT-01"]), "2026-12-17T00:00", "2026-12-18T00:00", 30);
  assert.deepEqual([...stats.columns], [
    ["2026-12-17T10:00", { pickups: 0, returns: 1 }],
    ["2026-12-17T08:30", { pickups: 1, returns: 0 }],
  ]);
  assert.deepEqual([...stats.bookings], [["PT-01", 2]]);
  assert.deepEqual([...stats.out], ["PT-01"]);
});

test("activity intersects the equipment, visible period, and compatible timeline rows", () => {
  const date = "2026-12-17";
  const clock = `${date}T12:00`;
  const start = `${date}T00:00`, end = "2026-12-18T00:00";
  const due = { ...reservation, id: "due", start: `${date}T10:00`, end: `${date}T16:00` };
  const rentals: Reservation[] = [
    due,
    { ...due, id: "out", resource: "PT-02", pickedUp: due.start },
    { ...due, id: "late", end: `${date}T11:00`, pickedUp: due.start },
    { ...due, id: "returned", pickedUp: due.start, returned: `${date}T11:30` },
    { ...due, id: "cancelled", cancelled: true },
    { ...due, id: "different equipment", resource: "PT-03" },
    { ...due, id: "different day", start: end, end: "2026-12-18T09:00" },
  ];
  const resources = new Set(["PT-01", "PT-02"]);
  const data = state(rentals);
  const pickups = timelineActivity(data, resources, clock, start, end, "both", "pickups");
  assert.deepEqual(pickups.entries, [{ reservation: due, planned: true, actual: null }]);
  assert.deepEqual(pickups.counts, { all: 4, active: 2, pickups: 1, returns: 3, overdue: 1, maintenance: 0 });
  const returns = timelineActivity(data, resources, clock, start, end, "actual", "returns");
  assert.deepEqual(returns.entries.map(({ reservation, planned, actual }) => [reservation.id, planned, actual?.end]), [
    ["out", false, clock], ["late", false, clock],
  ]);
  assert.equal(returns.counts.pickups, 0);
  assert.equal(returns.counts.returns, 2);
  const active = timelineActivity(data, resources, clock, start, end, "both", "active");
  assert.deepEqual(active.entries.map(({ reservation, planned, actual }) => [reservation.id, planned, actual?.end]), [
    ["out", true, clock], ["late", true, clock],
  ]);
  assert.deepEqual(timelineActivity(data, resources, clock, start, end, "plan", "overdue").entries, []);
  assert.equal(supportsActivity("actual", "pickups"), false);
  assert.equal(supportsActivity("plan", "active"), false);
  assert.equal(supportsActivity("plan", "overdue"), false);
  assert.equal(supportsActivity("plan", "returns"), true);
  assert.equal(supportsActivity("actual", "returns"), true);
});

test("the maintenance activity returns only matching blocks on Planned rows", () => {
  const start = "2026-12-17T00:00", end = "2026-12-18T00:00";
  const block = { id: "MT-1", resource: "PT-01", title: "Inspection", start: "2026-12-16T17:00", end: "2026-12-17T08:30" };
  const data = { ...state([reservation]), maintenance: [
    block,
    { ...block, id: "MT-2", resource: "PT-02" },
    { ...block, id: "MT-3", end: start },
    { ...block, id: "MT-4", start: end, end: "2026-12-18T12:00" },
  ] };
  const resources = new Set(["PT-01"]);
  const filtered = timelineActivity(data, resources, now, start, end, "plan", "maintenance");
  assert.deepEqual(filtered.maintenance, [block]);
  assert.deepEqual(filtered.entries, []);
  assert.equal(filtered.counts.maintenance, 1);
  assert.deepEqual(timelineActivity(data, resources, now, start, end, "both", "maintenance").maintenance, [block]);
  assert.deepEqual(timelineActivity(data, resources, now, start, end, "both", "pickups").maintenance, []);
  assert.equal(timelineActivity(data, resources, now, start, end, "actual", "maintenance").counts.maintenance, 0);
  assert.equal(supportsActivity("actual", "maintenance"), false);
});

test("the day picker reflects both diagonal edges and fully blocked dates for a model pool", () => {
  const equipment = fleetModels.find(({ model }) => model.id === "CL-03")!;
  const data = state(equipment.units.map(({ id }) => ({
    ...reservation, id: `TD-${id}`, resource: id, start: "2026-12-17T14:00", end: "2026-12-19T11:00",
  })));
  const status = modelDateAvailability(data, equipment, now);
  assert.equal(status("2026-12-15"), "past");
  assert.equal(status("2026-12-17"), "busy-late");
  assert.equal(status("2026-12-18"), "unavailable");
  assert.equal(status("2026-12-19"), "busy-early");
  assert.equal(status("2026-12-20"), "available");
});

test("rental date ranges stop at the first blocked day in either direction", () => {
  const equipment = fleetModels.find(({ model }) => model.id === "CL-03")!;
  const data = state(equipment.units.map(({ id }) => ({
    ...reservation, id: `TD-${id}`, resource: id, start: "2026-12-17T14:00", end: "2026-12-19T11:00",
  })));
  const status = modelDateAvailability(data, equipment, now);
  assert.equal(lastSelectableDate("2026-12-17", "2026-12-20", status), "2026-12-17");
  assert.equal(lastSelectableDate("2026-12-20", "2026-12-17", status), "2026-12-19");
  assert.equal(lastSelectableDate("2026-12-17", "2026-12-14", status), "2026-12-16");
  assert.equal(lastSelectableDate("2026-12-18", "2026-12-20", status), null);
  assert.equal(lastSelectableDate("2026-12-15", "2026-12-17", status), null);
  assert.equal(lastSelectableDate("2026-12-19", "2027-01-03", status), "2027-01-03");
});

test("a model booking requires one unit for the full rental and uses another unit when possible", () => {
  const model = fleetModels.find(({ model }) => model.id === "CL-03")!.model;
  const units = fleetModels.find(({ model: item }) => item.id === model.id)!.units.slice(0, 2);
  const date = "2026-12-17";
  const window = { start: `${date}T09:00`, end: `${date}T17:00`, customer: "Test renter", note: "" };
  const data = state(units.map(({ id }, index) => ({
    ...reservation, id: `TD-${id}`, resource: id,
    start: date + (index === 0 ? "T00:00" : "T12:00"), end: index === 0 ? `${date}T12:00` : "2026-12-18T00:00",
  })));
  assert.equal(modelDateAvailability(data, { model, units }, now)(date), "partial");
  const alternate = run(data, { type: "reserve-model", modelId: model.id, input: window });
  assert.ok("data" in alternate);
  assert.notEqual(alternate.reservation.resource, units[0].id);
  assert.notEqual(alternate.reservation.resource, units[1].id);
  assert.equal(alternate.reservation.source, "Public");
  const blocked = run(alternate.data, { type: "reserve-model", modelId: model.id, input: window });
  assert.match("error" in blocked ? blocked.error : "", /No single unit/);
});

test("the next slot finder compares whole free windows on the model's physical units", () => {
  const equipment = modelsById.get("CL-03")!;
  const [first, second, third] = equipment.units;
  const data = {
    ...state([
      { ...reservation, resource: second.id, start: "2026-12-17T09:00", end: "2026-12-17T11:15" },
      { ...reservation, id: "TD-late", resource: third.id, start: "2026-12-15T10:00", end: "2026-12-16T10:00", pickedUp: "2026-12-15T10:00" },
      { ...reservation, id: "TD-cancelled", resource: second.id, start: "2026-12-17T11:15", end: "2026-12-19T10:00", cancelled: true },
    ]),
    maintenance: [{ id: "MT-1", resource: first.id, title: "Inspection", start: "2026-12-17T10:00", end: "2026-12-17T11:30" }],
  };
  const request = { earliest: "2026-12-17T09:00", durationMinutes: 120, withinOpeningHours: true };
  assert.deepEqual(findNextModelPeriod(data, equipment, request, now), {
    period: { resource: second.id, start: "2026-12-17T11:15", end: "2026-12-17T13:15" },
  });
  assert.deepEqual(findNextModelPeriod(data, equipment, { ...request, durationMinutes: 60 }, now), {
    period: { resource: first.id, start: "2026-12-17T09:00", end: "2026-12-17T10:00" },
  });
  const checkedOut = { ...equipment, units: [third] };
  assert.deepEqual(findNextModelPeriod(data, checkedOut, request, now), { period: null });
});

test("the next slot finder preserves duration across closed days and fits both handovers", () => {
  const equipment = modelsById.get("CL-03")!;
  const [{ id: resource }] = equipment.units;
  const openingHours = {
    ...defaultOpeningHours,
    Friday: { open: "08:00", close: "16:00" },
    Saturday: null,
    Sunday: { open: "11:00", close: "14:00" },
  };
  const data = { ...state(), openingHours };
  const request = { earliest: "2026-12-18T09:00", durationMinutes: 48 * 60, withinOpeningHours: true };
  assert.deepEqual(findNextModelPeriod(data, equipment, request, now), {
    period: { resource, start: "2026-12-18T11:00", end: "2026-12-20T11:00" },
  });
  assert.deepEqual(findNextModelPeriod(data, equipment, { ...request, withinOpeningHours: false }, now), {
    period: { resource, start: "2026-12-18T09:00", end: "2026-12-20T09:00" },
  });
  const thursdaysOnly = { ...state(), openingHours: {
    Monday: null, Tuesday: null, Wednesday: null, Thursday: defaultOpeningHours.Thursday,
    Friday: null, Saturday: null, Sunday: null,
  } };
  const late = { ...request, earliest: "2026-12-17T18:00", durationMinutes: 60 };
  assert.deepEqual(findNextModelPeriod(thursdaysOnly, equipment, late, now), {
    period: { resource, start: "2026-12-24T09:00", end: "2026-12-24T10:00" },
  });
  assert.deepEqual(findNextModelPeriod(thursdaysOnly, equipment, { ...late, durationMinutes: 1440 }, now), { period: null });
  assert.deepEqual(findNextModelPeriod(data, equipment, { ...request, durationMinutes: 0 }, now), {
    error: "Enter a duration in whole minutes.",
  });
});

test("Circular Saw date ranges keep the dates and fit times around existing bookings", () => {
  const equipment = modelsById.get("PT-02")!;
  const clock = "2026-12-17T19:32";
  const data = { ...state([
    ...equipment.units.slice(1).map(({ id }) => ({
      ...reservation, id: `TD-${id}`, resource: id, start: "2026-12-17T00:00", end: "2026-12-20T11:00",
    })),
    { ...reservation, resource: "PT-02", start: "2026-12-17T00:00", end: "2026-12-17T20:30" },
    { ...reservation, id: "TD-2", resource: "PT-02", start: "2026-12-19T15:00", end: "2026-12-20T11:00" },
  ]), openingHours: { ...defaultOpeningHours, Thursday: { open: "09:00", close: "22:00" } } };
  const status = modelDateAvailability(data, equipment, clock);
  assert.deepEqual(["17", "18", "19"].map(date => status(`2026-12-${date}`)), ["busy-early", "available", "busy-late"]);

  for (const [pickup, adjustedPickup] of [
    ["2026-12-17T20:02", "2026-12-17T20:30"],
    ["2026-12-18T09:00", "2026-12-18T09:00"],
  ]) {
    const preferred = { start: pickup, end: "2026-12-19T17:00" };
    const expected = { start: adjustedPickup, end: "2026-12-19T15:00" };
    assert.equal(availableModelUnits(data, equipment, preferred.start, preferred.end, clock).length, 0);
    assert.deepEqual(fitModelRentalPeriod(data, equipment, preferred, clock), expected);
    assert.deepEqual(fitModelRentalPeriod(data, equipment, expected, clock), expected);
    assert.deepEqual(availableModelUnits(data, equipment, expected.start, expected.end, clock).map(unit => unit.id), ["PT-02"]);
  }
});

test("a selectable run of dates can still have no continuous window on a single unit", () => {
  const { model, units } = modelsById.get("CL-03")!;
  const equipment = { model, units: units.slice(0, 2) };
  const data = state([
    { ...reservation, resource: units[0].id, start: "2026-12-18T22:00", end: "2026-12-20T00:00" },
    { ...reservation, id: "TD-2", resource: units[1].id, start: "2026-12-17T00:00", end: "2026-12-19T00:00" },
  ]);
  const status = modelDateAvailability(data, equipment, now);
  for (const pickup of ["2026-12-17", "2026-12-18"]) {
    const preferred = { start: `${pickup}T09:00`, end: "2026-12-19T17:00" };
    assert.equal(lastSelectableDate(pickup, "2026-12-19", status), "2026-12-19");
    assert.equal(fitModelRentalPeriod(data, equipment, preferred, now), null);
  }
});

test("same-day fitting stays inside a real free window and can move a booking to the afternoon", () => {
  const equipment = modelsById.get("CL-03")!;
  const data = { ...state(equipment.units.map(({ id }) => ({
    ...reservation, id: `TD-${id}`, resource: id, start: "2026-12-17T00:00", end: "2026-12-17T15:00",
  }))), openingHours: { ...defaultOpeningHours, Thursday: { open: "09:00", close: "23:00" } } };
  const preferred = { start: "2026-12-17T09:00", end: "2026-12-17T12:00" };
  assert.deepEqual(fitModelRentalPeriod(data, equipment, preferred, now), {
    start: "2026-12-17T15:00", end: "2026-12-17T18:00",
  });
  assert.deepEqual(fitModelRentalPeriod(data, equipment, preferred, "2026-12-17T20:00"), {
    start: "2026-12-17T20:00", end: "2026-12-17T23:00",
  });
  assert.equal(fitModelRentalPeriod(data, equipment, preferred, "2026-12-18T08:00"), null);
});

test("the public calendar and booking command reject a return only possible before opening", () => {
  const equipment = modelsById.get("PT-02")!;
  const data = state(equipment.units.map(({ id }) => ({
    ...reservation, id: `TD-${id}`, resource: id, start: "2026-12-19T02:58", end: "2026-12-20T17:00",
  })));
  const preferred = { start: "2026-12-18T09:00", end: "2026-12-19T17:00" };
  const earlyReturn = { ...preferred, end: "2026-12-19T02:58" };
  const booking = { type: "reserve-model", modelId: equipment.model.id, input: { ...input, ...earlyReturn } } as const;
  assert.equal(modelDateAvailability(data, equipment, now)("2026-12-19"), "unavailable");
  assert.equal(fitModelRentalPeriod(data, equipment, preferred, now), null);
  assert.deepEqual(run(data, booking), { error: "Pickup and return must be during opening hours." });
  assert.ok("reservation" in run(data, { type: "reserve", source: "Staff", input: { ...input, resource: "PT-02", ...earlyReturn } }));
});

test("configured opening hours constrain both endpoints and allow a rental to span a closed day", () => {
  const equipment = modelsById.get("PT-02")!;
  const openingHours = {
    ...defaultOpeningHours,
    Friday: { open: "10:00", close: "16:00" },
    Saturday: null,
    Sunday: { open: "10:30", close: "14:00" },
  };
  assert.equal(isOpeningHours(openingHours), true);
  assert.equal(isOpeningHours({ ...openingHours, Friday: { open: "16:00", close: "10:00" } }), false);
  const data = { ...state(), openingHours };
  const status = modelDateAvailability(data, equipment, now);
  assert.equal(status("2026-12-19"), "closed");
  assert.equal(lastSelectableDate("2026-12-18", "2026-12-19", status), "2026-12-18");
  assert.equal(lastSelectableDate("2026-12-18", "2026-12-20", status), "2026-12-20");
  assert.equal(lastSelectableDate("2026-12-20", "2026-12-18", status), "2026-12-18");
  assert.equal(lastSelectableDate("2026-12-19", "2026-12-20", status), null);
  const preferred = { start: "2026-12-18T09:00", end: "2026-12-20T17:00" };
  const fitted = { start: "2026-12-18T10:00", end: "2026-12-20T14:00" };
  assert.deepEqual(fitModelRentalPeriod(data, equipment, preferred, now), fitted);
  assert.equal(fitModelRentalPeriod(data, equipment, { ...preferred, end: "2026-12-19T17:00" }, now), null);
  assert.equal(fitModelRentalPeriod(data, equipment, preferred, "2026-12-18T16:01"), null);
  assert.ok("reservation" in run(data, { type: "reserve-model", modelId: equipment.model.id, input: { ...input, ...fitted } }));
});

test("staff timeline shades closed days and splits time columns at the configured minute", () => {
  const date = "2026-12-17";
  const hours = { ...defaultOpeningHours, Thursday: { open: "09:15", close: "16:45" }, Friday: null };
  assert.deepEqual([...timelineClosedColumns(date, 2, 1440, hours)], [["2026-12-18T00:00", "closed"]]);

  const hourly = timelineClosedColumns(date, 2, 60, hours);
  assert.equal(hourly.get(`${date}T08:00`), "closed");
  assert.deepEqual(hourly.get(`${date}T09:00`), { before: 25, after: 0 });
  assert.equal(hourly.has(`${date}T10:00`), false);
  assert.deepEqual(hourly.get(`${date}T16:00`), { before: 0, after: 25 });
  assert.equal(hourly.get(`${date}T17:00`), "closed");
  assert.equal(hourly.get("2026-12-18T12:00"), "closed");
  assert.equal(timelineClosedColumns(date, 1, 60).get(`${date}T17:00`), "closed");
  assert.deepEqual(timelineClosedColumns(date, 1, 30, hours).get(`${date}T16:30`), { before: 0, after: 50 });
});
