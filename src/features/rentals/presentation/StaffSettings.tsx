import { useState } from "react";
import type { FormEvent } from "react";
import type { RentalStore } from "../application/useRentals";
import { defaultDailyHours, defaultOpeningHours, weekdays } from "../domain/openingHours";
import type { OpeningHours } from "../domain/openingHours";

type DayDraft = { enabled: boolean; open: string; close: string };

export function StaffSettings({ store }: { store: RentalStore }) {
  const [days, setDays] = useState(() => weekdays.map(weekday => {
    const hours = (store.data.openingHours ?? defaultOpeningHours)[weekday];
    return { enabled: hours !== null, ...(hours ?? defaultDailyHours) };
  }));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  function update(index: number, patch: Partial<DayDraft>) {
    setDays(current => current.map((item, position) => position === index ? { ...item, ...patch } : item));
    setMessage(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const hours = Object.fromEntries(weekdays.map((weekday, index) => {
      const { enabled, open, close } = days[index];
      return [weekday, enabled ? { open, close } : null];
    })) as OpeningHours;
    setSaving(true);
    const error = await store.saveHours(hours);
    setSaving(false);
    setMessage({ text: error ?? "Opening hours saved.", error: Boolean(error) });
  }

  return <section className="panel settings-panel" aria-labelledby="opening-hours">
    <header>
      <h2 id="opening-hours">Opening hours</h2>
      <p>Set when customers can pick up and return equipment. Uncheck a day to close it.</p>
    </header>
    <form className="form-stack settings-form" onSubmit={submit}>
      <div>
        {weekdays.map((weekday, index) => {
          const item = days[index];
          return <div key={weekday} className="opening-day">
            <label className="opening-day-toggle">
              <input type="checkbox" aria-label={`Open on ${weekday}`} checked={item.enabled} disabled={saving}
                onChange={event => update(index, { enabled: event.target.checked })} />
              {weekday}
            </label>
            <label>Opens<input type="time" aria-label={`${weekday} opens`} value={item.open} required={item.enabled} disabled={!item.enabled || saving}
              onChange={event => update(index, { open: event.target.value })} /></label>
            <label>Closes<input type="time" aria-label={`${weekday} closes`} value={item.close} required={item.enabled} disabled={!item.enabled || saving}
              onChange={event => update(index, { close: event.target.value })} /></label>
          </div>;
        })}
      </div>
      {message && <p className={message.error ? "form-error" : "settings-feedback"} role={message.error ? "alert" : "status"}>{message.text}</p>}
      <div className="inline-actions"><button type="submit" className="button button-primary" disabled={saving}>Save opening hours</button></div>
    </form>
  </section>;
}
