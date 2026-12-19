export const categories = ["Power tools", "Site equipment", "Garden & outdoor", "Cleaning"] as const;
export type Category = typeof categories[number];

export interface Asset {
  id: string;
  name: string;
  category: Category;
  icon: "drill" | "saw" | "compactor" | "generator" | "mower" | "washer" | "vacuum" | "light";
  description: string;
  rate: number;
}

const models: (Asset & { quantity: number })[] = [
  { id: "PT-01", quantity: 6, name: "Rotary Hammer Drill", category: "Power tools", icon: "drill", description: "SDS-plus rotary hammer for drilling and light chiseling in concrete and masonry.", rate: 28 },
  { id: "PT-02", quantity: 5, name: "Circular Saw", category: "Power tools", icon: "saw", description: "Handheld saw with a 7¼-inch blade for straight cuts in lumber and sheet goods.", rate: 24 },
  { id: "PT-03", quantity: 5, name: "Demolition Hammer", category: "Power tools", icon: "drill", description: "Corded hammer for breaking concrete slabs, masonry and tile.", rate: 58 },
  { id: "PT-04", quantity: 4, name: "Miter Saw", category: "Power tools", icon: "saw", description: "Sliding compound saw for trim, framing and angled cuts.", rate: 38 },
  { id: "SE-01", quantity: 5, name: "Plate Compactor", category: "Site equipment", icon: "compactor", description: "Forward plate compactor for gravel, pavers, and small groundwork jobs.", rate: 65 },
  { id: "SE-02", quantity: 5, name: "Portable Generator", category: "Site equipment", icon: "generator", description: "3.5 kW portable generator for temporary power on site.", rate: 52 },
  { id: "SE-03", quantity: 4, name: "LED Work Light", category: "Site equipment", icon: "light", description: "Adjustable twin-head LED work light with a folding tripod.", rate: 18 },
  { id: "SE-04", quantity: 4, name: "Air Compressor", category: "Site equipment", icon: "compactor", description: "Portable compressor for pneumatic tools and inflation.", rate: 39 },
  { id: "GO-01", quantity: 4, name: "Lawn Aerator", category: "Garden & outdoor", icon: "mower", description: "Walk-behind core aerator for compacted lawns and seasonal maintenance.", rate: 48 },
  { id: "GO-02", quantity: 4, name: "Turf Cutter", category: "Garden & outdoor", icon: "mower", description: "Powered sod cutter for removing turf in strips.", rate: 62 },
  { id: "GO-03", quantity: 3, name: "Garden Tiller", category: "Garden & outdoor", icon: "mower", description: "Rear-tine tiller for preparing planting beds and breaking new ground.", rate: 55 },
  { id: "CL-01", quantity: 4, name: "Pressure Washer", category: "Cleaning", icon: "washer", description: "Cold-water pressure washer for patios, driveways, and equipment.", rate: 42 },
  { id: "CL-02", quantity: 3, name: "Wet & Dry Vacuum", category: "Cleaning", icon: "vacuum", description: "Heavy-duty wet and dry vacuum with a 12-gallon tank.", rate: 22 },
  { id: "CL-03", quantity: 3, name: "Carpet Extractor", category: "Cleaning", icon: "vacuum", description: "Hot-water extraction machine for carpets and upholstery.", rate: 45 },
];

const highestUnitNumber = new Map<string, number>();
for (const { id } of models) {
  const [prefix, serial] = id.split("-");
  highestUnitNumber.set(prefix, Math.max(highestUnitNumber.get(prefix) ?? 0, Number(serial)));
}

export const fleetModels = models.map(({ quantity, ...model }) => {
  const prefix = model.id.split("-")[0];
  const units = [model];
  for (let index = 1; index < quantity; index++) {
    const next = (highestUnitNumber.get(prefix) ?? 0) + 1;
    highestUnitNumber.set(prefix, next);
    units.push({ ...model, id: `${prefix}-${String(next).padStart(2, "0")}` });
  }
  return { model, units };
});

export const fleet = fleetModels.flatMap(({ units }) => units);
export interface InventoryUnit {
  id: string;
  label?: string;
  retired?: boolean;
}

export interface InventoryModel {
  model: Asset;
  units: InventoryUnit[];
}

export type EquipmentUnit = Asset & InventoryUnit;
export type EquipmentModel = { model: Asset; units: EquipmentUnit[] };
export const modelsById = new Map(fleetModels.map(item => [item.model.id, item]));

export const demoInventory: InventoryModel[] = fleetModels.map(({ model, units }) => ({
  model,
  units: units.map(({ id }) => ({ id })),
}));

export function equipmentModels(inventory = demoInventory): EquipmentModel[] {
  return inventory.map(({ model, units }) => ({
    model,
    units: units.filter(unit => !unit.retired).map(unit => ({ ...model, ...unit })),
  }));
}

export function findUnit(inventory = demoInventory, id: string) {
  for (const { model, units } of inventory) {
    const unit = units.find(unit => unit.id === id);
    if (unit) return { ...model, ...unit };
  }
}

export function unitLabel(unit: InventoryUnit) {
  return unit.label ? `${unit.id} · ${unit.label}` : unit.id;
}
