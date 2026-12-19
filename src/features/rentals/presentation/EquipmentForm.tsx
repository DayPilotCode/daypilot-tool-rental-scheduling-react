import { useState } from "react";
import type { FormEvent } from "react";
import { removalError, unitHasHistory } from "../domain/equipment";
import type { EquipmentCommand } from "../domain/equipment";
import { categories, demoInventory, unitLabel } from "../domain/fleet";
import type { Asset, Category, EquipmentUnit } from "../domain/fleet";
import type { RentalData } from "../domain/rentals";
import { Drawer } from "./ui";

type Save = (command: EquipmentCommand) => Promise<string | null>;
const newModel = "new-model";
const defaultIcons: Record<Category, Asset["icon"]> = {
  "Power tools": "drill", "Site equipment": "compactor", "Garden & outdoor": "mower", Cleaning: "vacuum",
};

function readModelFields(fields: FormData, original?: Asset): Omit<Asset, "id"> {
  const category = String(fields.get("category")) as Category;
  return {
    name: String(fields.get("modelName")), category, rate: Number(fields.get("rate")),
    description: String(fields.get("description")), icon: original?.icon ?? defaultIcons[category],
  };
}

function ModelFields({ model }: { model?: Asset }) {
  return <>
    <label>Model name<input name="modelName" required maxLength={60} defaultValue={model?.name} /></label>
    <div className="form-pair">
      <label>Category<select name="category" defaultValue={model?.category ?? categories[0]}>
        {categories.map(category => <option key={category}>{category}</option>)}
      </select></label>
      <label>Daily rate ($)<input name="rate" type="number" step="0.01" min="0" required defaultValue={model?.rate} /></label>
    </div>
    <label>Public description<textarea name="description" rows={3} maxLength={240} defaultValue={model?.description} /></label>
  </>;
}

function EquipmentEditor({ commandFor, onSave, onClose, children, submitLabel }: {
  commandFor: (fields: FormData) => EquipmentCommand; onSave: Save; onClose: () => void;
  children: React.ReactNode; submitLabel: string;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const command = commandFor(new FormData(event.currentTarget));
    setSaving(true);
    setError(await onSave(command) ?? "");
    setSaving(false);
  }
  return <form className="form-stack drawer-body" onSubmit={submit}>
    {children}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="drawer-actions">
      <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={saving}>{submitLabel}</button>
    </div>
  </form>;
}

export function UnitEditor({ data, unit, onEditModel, onSave, close }: {
  data: RentalData; unit?: EquipmentUnit; onEditModel: (id: string) => void; onSave: Save; close: () => void;
}) {
  const inventory = data.inventory ?? demoInventory;
  const group = unit && inventory.find(group => group.units.some(item => item.id === unit.id));
  const models = inventory.map(({ model }) => model).sort((a, b) => a.name.localeCompare(b.name) || a.category.localeCompare(b.category));
  const [modelId, setModelId] = useState(group?.model.id ?? (models.length ? "" : newModel));
  const fixedModel = Boolean(unit && unitHasHistory(data, unit.id));

  function commandFor(fields: FormData): EquipmentCommand {
    const label = String(fields.get("unitLabel"));
    if (unit) return { type: "edit-unit", id: unit.id, label, modelId };
    const id = String(fields.get("unitCode"));
    return modelId === newModel ? { type: "add-unit", id, label, model: readModelFields(fields) }
      : { type: "add-unit", id, label, modelId };
  }

  return <Drawer title={unit ? "Edit equipment" : "Add equipment"} subtitle={unit && unitLabel(unit)} close={close}>
    <EquipmentEditor commandFor={commandFor} onSave={onSave} onClose={close} submitLabel={unit ? "Save equipment" : "Add equipment"}>
      <label>Equipment model<select required value={modelId} disabled={fixedModel} onChange={event => setModelId(event.target.value)}>
        <option value="">Select a model</option>
        {!unit && <option value={newModel}>Create a new model…</option>}
        {models.map(model => <option key={model.id} value={model.id}>{model.name} · {model.category}</option>)}
      </select></label>
      {fixedModel && <p className="form-note">The model is fixed for units with rental or maintenance records.</p>}
      {group && modelId === group.model.id && <div>
        <button type="button" className="button button-outline" onClick={() => onEditModel(group.model.id)}>Edit model</button>
      </div>}
      {modelId === newModel && <fieldset className="form-stack model-fields"><legend>New model</legend><ModelFields /></fieldset>}
      <label>Unit code<input name="unitCode" required pattern="[\w\-]{1,24}" maxLength={24} readOnly={!!unit}
        defaultValue={unit?.id} placeholder="e.g. AC-05" /></label>
      <label>Unit label (optional)<input name="unitLabel" maxLength={60} defaultValue={unit?.label} placeholder="e.g. Workshop unit" /></label>
    </EquipmentEditor>
  </Drawer>;
}

export function ModelEditor({ model, count, onSave, close }: { model: Asset; count: number; onSave: Save; close: () => void }) {
  return <Drawer title="Edit model" subtitle={model.name} close={close}>
    <EquipmentEditor commandFor={fields => ({ type: "edit-model", id: model.id, model: readModelFields(fields, model) })}
      onSave={onSave} onClose={close} submitLabel="Save model">
      <p>These details are shared by all {count} {count === 1 ? "unit" : "units"} in this model and appear in public booking.</p>
      <ModelFields model={model} />
    </EquipmentEditor>
  </Drawer>;
}

export function RemoveEquipment({ data, unit, now, onSave, close }: {
  data: RentalData; unit: EquipmentUnit; now: string; onSave: Save; close: () => void;
}) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const blocked = removalError(data, unit.id, now);
  async function remove() {
    setSaving(true);
    setError(await onSave({ type: "remove-unit", id: unit.id }) ?? "");
    setSaving(false);
  }
  return <Drawer title="Remove equipment" subtitle={`${unit.name} · ${unitLabel(unit)}`} close={close}>
    <div className="drawer-body form-stack">
      <p>Remove this unit from the schedule and public availability? Its reservation history will still be available.</p>
      {(blocked || error) && <p className="form-error" role="alert">{blocked ?? error}</p>}
      <div className="drawer-actions">
        <button type="button" className="button button-outline" onClick={close}>Cancel</button>
        <button type="button" className="button button-danger" disabled={saving || !!blocked} onClick={remove}>Remove unit</button>
      </div>
    </div>
  </Drawer>;
}
