import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, at, day, wallTime } from "../src/features/rentals/domain/dates.ts";
import { modelsById } from "../src/features/rentals/domain/fleet.ts";
import { findUnit } from "../src/features/rentals/domain/fleet.ts";
import { browserRentalService } from "../src/features/rentals/infrastructure/browserStore.ts";

test("the browser service keeps staff records behind the staff read and assigns a public booking only once", async context => {
  const date = addDays(day(wallTime(new Date())), 2);
  const { model, units } = modelsById.get("CL-03")!;
  const key = "daypilot.tooldesk.v1";
  const times = { start: at(date, "10:00"), end: at(date, "13:00") };
  const saved = new Map([[key, JSON.stringify({
    fleetRevision: 2,
    reservations: [{
      ...times, id: "TD-existing", resource: "PT-01", customer: "Staff fixture", note: "Staff note",
      source: "Staff", pickedUp: null, returned: null, cancelled: false,
    }],
    maintenance: units.slice(1).map(unit => ({
      ...times, id: `MT-${unit.id}`, resource: unit.id, title: "Inspection",
    })),
  })]]);
  const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (name: string) => saved.get(name) ?? null, setItem: (name: string, value: string) => saved.set(name, value) },
  });
  context.after(() => {
    if (storage) Object.defineProperty(globalThis, "localStorage", storage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });

  const { staff, publicBooking } = browserRentalService;
  assert.deepEqual((await publicBooking.loadCatalog()).models.find(item => item.id === model.id), model);
  const calendar = await publicBooking.loadCalendar(model.id, { startDate: date, endDate: addDays(date, 1) });
  assert.deepEqual(Object.keys(calendar).sort(), ["days", "openingHours"]);
  assert.deepEqual(calendar.days, { [date]: "available" });
  assert.deepEqual(await publicBooking.quote(model.id, times), { availableUnits: 1, periodError: null, suggested: null });
  const search = { earliest: times.start, durationMinutes: 180, withinOpeningHours: true };
  assert.deepEqual(await staff.findNextAvailable(model.id, search), { period: { resource: units[0].id, ...times } });

  const results = await Promise.all(["First renter", "Second renter"].map(customer =>
    publicBooking.reserve(model.id, { ...times, customer, note: "Public fixture" })));
  const [booked] = results.flatMap(result => "confirmation" in result ? [result.confirmation] : []);
  assert.equal(results.filter(result => "error" in result).length, 1);
  assert.deepEqual(Object.keys(booked).sort(), ["customer", "end", "equipmentName", "id", "start"]);
  const workspace = await staff.loadWorkspace();
  assert.equal(workspace.reservations.length, 2);
  assert.equal(workspace.reservations[0].note, "Staff note");
  assert.equal(workspace.reservations[1].resource, units[0].id);
  assert.equal(workspace.reservations[1].id, booked.id);
  assert.equal((await publicBooking.quote(model.id, times)).availableUnits, 0);
  assert.deepEqual(await staff.findNextAvailable(model.id, search), {
    period: { resource: units[0].id, start: times.end, end: at(date, "16:00") },
  });

  assert.equal(await staff.saveEquipment({ type: "add-unit", id: "CL-NEW", label: "Spare", modelId: model.id }), null);
  assert.equal((await publicBooking.quote(model.id, times)).availableUnits, 1);
  assert.deepEqual(await staff.findNextAvailable(model.id, search), { period: { resource: "CL-NEW", ...times } });
  const { id, ...modelDetails } = model;
  assert.equal(await staff.saveEquipment({ type: "edit-model", id, model: { ...modelDetails, name: "Updated extractor" } }), null);
  assert.equal((await publicBooking.loadCatalog()).models.find(item => item.id === id)?.name, "Updated extractor");
  assert.equal(await staff.saveEquipment({ type: "edit-unit", id: "CL-NEW", label: "Workshop spare", modelId: id }), null);
  assert.equal(findUnit((await staff.loadWorkspace()).inventory, "CL-NEW")?.label, "Workshop spare");
  assert.match((await staff.saveEquipment({ type: "remove-unit", id: units[0].id }))?.error ?? "", /reassign or cancel/i);
  assert.equal(await staff.saveEquipment({ type: "remove-unit", id: "CL-NEW" }), null);
  assert.equal((await publicBooking.quote(id, times)).availableUnits, 0);
  assert.match((await staff.saveEquipment({ type: "add-unit", id: "cl-new", label: "", modelId: id }))?.error ?? "", /already been used/);
  assert.equal((await staff.loadWorkspace()).reservations.length, 2);

  assert.equal(await staff.saveEquipment({ type: "add-unit", id: "CL-CUSTOM", label: "", model: { ...modelDetails, name: "Custom extractor" } }), null);
  const custom = (await publicBooking.loadCatalog()).models.find(item => item.name === "Custom extractor");
  assert.ok(custom);
  assert.equal(await staff.saveEquipment({ type: "edit-unit", id: "CL-CUSTOM", label: "", modelId: id }), null);
  assert.equal((await publicBooking.loadCatalog()).models.some(item => item.id === custom.id), false);
  assert.equal((await publicBooking.quote(id, times)).availableUnits, 1);
  await staff.resetDemo();
  const reset = await staff.loadWorkspace();
  assert.equal(findUnit(reset.inventory, "CL-CUSTOM")?.name, "Updated extractor");
  assert.equal(findUnit(reset.inventory, "CL-NEW")?.retired, true);
});
