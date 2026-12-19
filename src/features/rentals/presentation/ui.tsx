import { Aperture, Drill, Gauge, Lightbulb, Package, Shovel, WashingMachine, Wrench, X, Zap } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { equipmentModels, findUnit, unitLabel } from "../domain/fleet";
import type { Asset, EquipmentUnit, InventoryModel } from "../domain/fleet";
import type { RentalPeriod, Status } from "../domain/rentals";

const brandName = "DayPilot";
const productName = "Rental App";
export const appName = `${brandName} ${productName}`;

export function Brand() {
  return <span className="brand">
    <span className="brand-mark"><Wrench size={20} strokeWidth={2.5} aria-hidden="true" /></span>
    <span>{brandName} <span className="brand-product">{productName}</span></span>
  </span>;
}

const assetIcons = { drill: Drill, saw: Aperture, compactor: Package, generator: Zap, mower: Shovel, washer: Gauge, vacuum: WashingMachine, light: Lightbulb };
const assetTones = { "Power tools": "teal", "Site equipment": "blue", "Garden & outdoor": "green", Cleaning: "orange" };

export function AssetIcon({ asset }: { asset: Asset }) {
  const Icon = assetIcons[asset.icon];
  return <span className={`asset-icon tone-${assetTones[asset.category]}`}><Icon size={17} strokeWidth={1.8} /></span>;
}

export function AssetLabel({ asset }: { asset: EquipmentUnit }) {
  return <span className="asset-label"><AssetIcon asset={asset} /><span><b>{asset.name}</b>
    <small>{unitLabel(asset)} · {asset.retired ? "Removed from fleet" : asset.category}</small></span></span>;
}

export const statusClass: Record<Status, string> = {
  Reserved: "reserved", "On rent": "active", Overdue: "overdue", Returned: "returned", Cancelled: "cancelled",
};

export function StatusPill({ status }: { status: Status }) {
  return <span className={`status-pill status-${statusClass[status]}`}><i />{status}</span>;
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><Package size={23} /><strong>{title}</strong><p>{children}</p></div>;
}

export function RentalPeriodFields({ values, inventory, onChange, startLabel = "Pickup", endLabel = "Return" }: {
  values: RentalPeriod;
  inventory?: InventoryModel[];
  onChange: (field: keyof RentalPeriod, value: string) => void;
  startLabel?: string;
  endLabel?: string;
}) {
  const removed = values.resource && findUnit(inventory, values.resource)?.retired;
  const groups = equipmentModels(inventory).filter(group => group.units.length)
    .sort((a, b) => a.model.name.localeCompare(b.model.name));
  return <>
    <label>Equipment unit
      <select required value={values.resource} onChange={event => onChange("resource", event.target.value)}>
        <option value="">Select equipment</option>
        {removed && <option value={values.resource} disabled>{values.resource} (removed)</option>}
        {groups.map(({ model, units }) => <optgroup label={model.name} key={model.id}>
          {units.map(asset => <option value={asset.id} key={asset.id}>{unitLabel(asset)}</option>)}
        </optgroup>)}
      </select>
    </label>
    <div className="form-pair">
      <label>{startLabel}<input type="datetime-local" required value={values.start} onChange={event => onChange("start", event.target.value)} /></label>
      <label>{endLabel}<input type="datetime-local" required value={values.end} onChange={event => onChange("end", event.target.value)} /></label>
    </div>
  </>;
}

export function Drawer({ title, subtitle, close, children }: { title: string; subtitle?: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} className="drawer" aria-label={title} onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="drawer-inner">
      <header className="drawer-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="button icon-button" onClick={close} aria-label="Close dialog"><X size={20} /></button>
      </header>
      {children}
    </div>
  </dialog>;
}
