import { useState } from "react";
import type { FormEvent } from "react";
import type { MaintenanceInput } from "../domain/rentals";
import type { InventoryModel } from "../domain/fleet";
import { RentalPeriodFields } from "./ui";

export function MaintenanceForm({ initial, inventory, onSave, onClose }: {
  initial: MaintenanceInput;
  inventory?: InventoryModel[];
  onSave: (input: MaintenanceInput) => Promise<string | null>;
  onClose: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const field = (name: keyof MaintenanceInput, value: string) => setValues(current => ({ ...current, [name]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(await onSave(values) ?? "");
    setSaving(false);
  }

  return <form className="drawer-body form-stack" onSubmit={submit}>
    <RentalPeriodFields values={values} inventory={inventory} onChange={field} startLabel="Starts" endLabel="Ends" />
    <label>Reason<input required maxLength={80} value={values.title} placeholder="e.g. Blade inspection"
      onChange={event => field("title", event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="drawer-actions">
      <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
      <button type="submit" className="button button-primary" disabled={saving}>Save block</button>
    </div>
  </form>;
}
