import { categories, demoInventory } from "./fleet.ts";
import type { Asset, InventoryModel, InventoryUnit } from "./fleet.ts";
import type { RentalData } from "./rentals.ts";

type ModelDetails = Omit<Asset, "id">;
type ModelChoice = { modelId: string } | { model: ModelDetails };
export type EquipmentCommand =
  | ({ type: "add-unit"; id: string; label: string } & ModelChoice)
  | { type: "edit-unit"; id: string; label: string; modelId: string }
  | { type: "edit-model"; id: string; model: ModelDetails }
  | { type: "remove-unit"; id: string };

export const equipmentIcons = ["drill", "saw", "compactor", "generator", "mower", "washer", "vacuum", "light"] as const;
export const validUnitCode = (code: string) => /^[\w-]{1,24}$/.test(code);

export function validModel(model: ModelDetails) {
  return model.name.trim().length > 0 && model.name.length <= 60
    && categories.includes(model.category) && equipmentIcons.includes(model.icon)
    && Number.isFinite(model.rate) && model.rate >= 0
    && model.description.length <= 240;
}

export function removalError(data: RentalData, id: string, now: string) {
  if (data.reservations.some(item => item.resource === id && !item.cancelled && !item.returned && item.pickedUp)) {
    return "Record the return before removing this unit.";
  }
  if (data.reservations.some(item => item.resource === id && !item.cancelled && !item.returned && item.end > now)) {
    return "Reassign or cancel this unit’s remaining reservations before removing it.";
  }
  return null;
}

export function unitHasHistory(data: RentalData, id: string) {
  return data.reservations.some(item => item.resource === id) || data.maintenance.some(item => item.resource === id);
}

export function applyEquipmentCommand(
  data: RentalData, command: EquipmentCommand, now: string, newModelId: () => string,
): { data: RentalData } | { error: string } {
  const inventory = data.inventory ?? demoInventory;
  const save = (inventory: InventoryModel[]) => ({ data: { ...data, inventory } });
  const model = "model" in command ? {
    ...command.model, name: command.model.name.trim(), description: command.model.description.trim(),
  } : null;
  if (model) {
    if (!validModel(model)) return { error: "Enter a model name and a valid daily rate." };
    if (inventory.some(group => (command.type !== "edit-model" || group.model.id !== command.id)
      && group.model.category === model.category && group.model.name.toLowerCase() === model.name.toLowerCase())) {
      return { error: "A model with that name already exists in this category." };
    }
  }
  if (command.type === "edit-model") {
    if (!model || !inventory.some(group => group.model.id === command.id)) return { error: "This model is no longer available." };
    return save(inventory.map(group => group.model.id === command.id ? { ...group, model: { ...model, id: command.id } } : group));
  }

  const label = "label" in command ? command.label.trim() : "";
  if (label.length > 60) return { error: "Use up to 60 characters for the unit label." };
  if (command.type === "add-unit") {
    const id = command.id.trim();
    if (!validUnitCode(id)) return { error: "Use up to 24 letters, numbers, hyphens, or underscores for the unit code." };
    if (inventory.some(group => group.units.some(unit => unit.id.toLowerCase() === id.toLowerCase()))) {
      return { error: "This unit code has already been used." };
    }
    const unit = { id, label };
    if (model) {
      const id = newModelId();
      if (inventory.some(group => group.model.id === id)) return { error: "Couldn’t create a model code. Try again." };
      return save([...inventory, { model: { ...model, id }, units: [unit] }]);
    }
    const group = "modelId" in command ? inventory.find(group => group.model.id === command.modelId) : undefined;
    if (!group) return { error: "Choose an equipment model." };
    return save(inventory.map(item => item === group ? { ...item, units: [...item.units, unit] } : item));
  }

  const group = inventory.find(group => group.units.some(unit => unit.id === command.id && !unit.retired));
  if (!group) return { error: "This unit is no longer available." };
  if (command.type === "edit-unit" && command.modelId !== group.model.id) {
    const target = inventory.find(group => group.model.id === command.modelId);
    if (!target) return { error: "Choose an equipment model." };
    if (unitHasHistory(data, command.id)) return { error: "This unit has rental or maintenance records and must stay with its current model." };
    return save(inventory.map(item => {
      if (item === group) return { ...item, units: item.units.filter(unit => unit.id !== command.id) };
      if (item === target) return { ...item, units: [...item.units, { id: command.id, label }] };
      return item;
    }));
  }
  if (command.type === "remove-unit") {
    const error = removalError(data, command.id, now);
    if (error) return { error };
  }
  const changes: Partial<InventoryUnit> = command.type === "remove-unit" ? { retired: true } : { label };
  const units = group.units.map(unit => unit.id === command.id ? { ...unit, ...changes } : unit);
  return save(inventory.map(item => item === group ? { ...group, units } : item));
}
