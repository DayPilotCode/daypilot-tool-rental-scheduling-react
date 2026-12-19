import { ArrowDownLeft, ArrowUpRight, CalendarDays, Check, Clock3, Pencil, XCircle } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { dateTime } from "../domain/dates";
import { findUnit } from "../domain/fleet";
import type { RentalData, Reservation, ReservationInput } from "../domain/rentals";
import { statusOf } from "../domain/rentals";
import type { RentalStore } from "../application/useRentals";
import { AssetLabel, Drawer, RentalPeriodFields, StatusPill } from "./ui";

export function CustomerFields({ customer, note, onCustomer, onNote }: {
  customer: string;
  note: string;
  onCustomer: (value: string) => void;
  onNote: (value: string) => void;
}) {
  return <>
    <label>Customer name<input required autoComplete="off" maxLength={80} value={customer} placeholder="e.g. Morgan Lee" onChange={event => onCustomer(event.target.value)} /></label>
    <label>Job reference <span className="optional">(optional)</span><textarea rows={3} maxLength={180} value={note} placeholder="Add a reference or pickup note" onChange={event => onNote(event.target.value)} /></label>
  </>;
}

export function ReservationForm({ initial, data, now, onSave, onClose }: {
  initial: ReservationInput;
  data: RentalData;
  now: string;
  onSave: (input: ReservationInput) => Promise<string | null>;
  onClose: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const overdue = data.reservations.some(item => item.resource === values.resource && statusOf(item, now) === "Overdue");
  const field = (name: keyof ReservationInput, value: string) => setValues(current => ({ ...current, [name]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(await onSave(values) ?? "");
    setSaving(false);
  }
  return <form className="drawer-body form-stack" onSubmit={submit}>
    <RentalPeriodFields values={values} inventory={data.inventory} onChange={field} />
    {overdue && <p className="form-note">This unit is overdue. Record the current rental’s return before handing it out again.</p>}
    <CustomerFields customer={values.customer} note={values.note} onCustomer={value => field("customer", value)} onNote={value => field("note", value)} />
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="drawer-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>Save reservation</button></div>
  </form>;
}

export function ReservationDetails({ reservation, store, close, edit, notify }: {
  reservation: Reservation;
  store: RentalStore;
  close: () => void;
  edit: () => void;
  notify: (message: string) => void;
}) {
  const [action, setAction] = useState<"pickup" | "return" | "cancel" | null>(null);
  const [timestamp, setTimestamp] = useState(store.now);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const asset = findUnit(store.data.inventory, reservation.resource);
  const status = statusOf(reservation, store.now);
  async function confirm(event: FormEvent) {
    event.preventDefault();
    if (!action || saving) return;
    setSaving(true);
    const result = await store.dispatch(action === "cancel"
      ? { type: "cancel", id: reservation.id }
      : { type: action, id: reservation.id, timestamp });
    setSaving(false);
    if ("error" in result) {
      setError(result.error ?? "");
      return;
    }
    notify(action === "cancel" ? "Reservation cancelled." : action === "pickup" ? "Pickup recorded." : "Return recorded.");
    setAction(null);
  }
  function select(next: typeof action) {
    setTimestamp(store.now);
    setError("");
    setAction(next);
  }
  return <Drawer title={reservation.customer} subtitle={`${reservation.id} · ${reservation.source} booking`} close={close}>
    <div className="drawer-body form-stack">
      <div className="detail-asset">{asset && <AssetLabel asset={asset} />}<StatusPill status={status} /></div>
      <section className="detail-period">
        <h3><CalendarDays size={17} /> Planned reservation</h3>
        <dl><div><dt>Pickup</dt><dd>{dateTime(reservation.start)}</dd></div><div><dt>Return</dt><dd>{dateTime(reservation.end)}</dd></div></dl>
      </section>
      <section className="detail-period actual-detail">
        <h3><Clock3 size={17} /> Actual rental</h3>
        <dl><div><dt>Picked up</dt><dd>{reservation.pickedUp ? dateTime(reservation.pickedUp) : "Awaiting pickup"}</dd></div>
          <div><dt>Returned</dt><dd>{reservation.returned ? dateTime(reservation.returned) : "Awaiting return"}</dd></div></dl>
      </section>
      {reservation.note && <div className="detail-note"><h3>Job reference</h3><p>{reservation.note}</p></div>}
      {action ? <form className="detail-period form-stack" onSubmit={confirm}>
        {action === "cancel" ? <p>Cancel this reservation and release its scheduled time?</p> :
          <label>{action === "pickup" ? "Actual pickup time" : "Actual return time"}
            <input required type="datetime-local" max={store.now} value={timestamp} onChange={event => setTimestamp(event.target.value)} />
          </label>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="inline-actions"><button type="button" className="button button-outline" onClick={() => select(null)}>Back</button>
          <button type="submit" className={`button ${action === "cancel" ? "button-danger" : "button-primary"}`} disabled={saving}><Check size={16} />{action === "cancel" ? "Cancel reservation" : "Confirm time"}</button></div>
      </form> : <div className="detail-actions">
        {status === "Reserved" && <>
          {!asset?.retired && <button className="button button-primary" onClick={() => select("pickup")}><ArrowUpRight size={17} /> Record pickup</button>}
          <button className="button button-outline" onClick={edit}><Pencil size={15} /> Edit reservation</button>
          <button className="button button-quiet" onClick={() => select("cancel")}><XCircle size={16} /> Cancel reservation</button>
        </>}
        {(status === "On rent" || status === "Overdue") &&
          <button className="button button-primary" onClick={() => select("return")}><ArrowDownLeft size={17} /> Record return</button>}
      </div>}
    </div>
  </Drawer>;
}
