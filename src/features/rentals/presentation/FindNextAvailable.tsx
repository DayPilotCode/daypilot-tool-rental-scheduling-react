import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import type { StaffRentalService } from "../application/rentalService";
import { dateTime } from "../domain/dates";
import type { Asset } from "../domain/fleet";
import type { NextAvailabilityResult } from "../domain/modelAvailability";
import type { RentalPeriod } from "../domain/rentals";
import { Drawer } from "./ui";

const durationUnits = { minutes: 1, hours: 60, days: 1440 };
type DurationUnit = keyof typeof durationUnits;

export function FindNextAvailable({ model, unitCount, earliestStart, find, onShow, onReserve, onClose }: {
  model: Asset;
  unitCount: number;
  earliestStart: string;
  find: StaffRentalService["findNextAvailable"];
  onShow: (period: RentalPeriod) => void;
  onReserve: (period: RentalPeriod) => void;
  onClose: () => void;
}) {
  const [earliest, setEarliest] = useState(earliestStart);
  const [duration, setDuration] = useState("1");
  const [unit, setUnit] = useState<DurationUnit>("days");
  const [withinOpeningHours, setWithinOpeningHours] = useState(true);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<NextAvailabilityResult | null>(null);
  const period = result && "period" in result ? result.period : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searching) return;
    setSearching(true);
    setResult(null);
    try {
      setResult(await find(model.id, { earliest, durationMinutes: Number(duration) * durationUnits[unit], withinOpeningHours }));
    } catch {
      setResult({ error: "Couldn’t check availability. Try again." });
    } finally {
      setSearching(false);
    }
  }

  return <Drawer title="Find next available" subtitle={`${model.name} · ${unitCount} ${unitCount === 1 ? "unit" : "units"}`} close={onClose}>
    <div className="drawer-body form-stack">
      <form className="form-stack" onSubmit={submit} onChange={() => setResult(null)}>
        <fieldset className="form-stack availability-fields" disabled={searching}>
          <label>Earliest pickup<input type="datetime-local" value={earliest} required onChange={event => setEarliest(event.target.value)} /></label>
          <div className="form-pair">
            <label>Duration<input type="number" value={duration} min={1} step={1} required onChange={event => setDuration(event.target.value)} /></label>
            <label>Duration unit<select value={unit} onChange={event => {
              const value = event.target.value;
              if (value === "minutes" || value === "hours" || value === "days") setUnit(value);
            }}>
              <option value="minutes">Minutes</option><option value="hours">Hours</option><option value="days">Days (24 hours)</option>
            </select></label>
          </div>
          <label className="availability-hours"><input type="checkbox" checked={withinOpeningHours}
            onChange={event => setWithinOpeningHours(event.target.checked)} /> Pickup and return during opening hours</label>
          <div className="inline-actions"><button type="submit" className="button button-outline">
            {searching ? "Checking availability…" : "Search availability"}
          </button></div>
        </fieldset>
      </form>
      {result && "error" in result && <p className="form-error" role="alert">{result.error}</p>}
      {result && "period" in result && !result.period && <p role="status">
        {withinOpeningHours ? "No unit can cover that duration with pickup and return during opening hours."
          : "No unit can cover the requested duration."}
      </p>}
      {period && <>
        <section className="detail-period" aria-label="Available slot" role="status">
          <h3>{model.name} · {period.resource}</h3>
          <dl><div><dt>Pickup</dt><dd>{dateTime(period.start)}</dd></div>
            <div><dt>Return</dt><dd>{dateTime(period.end)}</dd></div></dl>
        </section>
        <div className="drawer-actions">
          <button type="button" className="button button-outline" onClick={() => onShow(period)}>Show on schedule</button>
          <button type="button" className="button button-primary" onClick={() => onReserve(period)}>New reservation <ArrowRight size={16} /></button>
        </div>
      </>}
    </div>
  </Drawer>;
}
