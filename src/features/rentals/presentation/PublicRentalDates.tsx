import { ArrowLeft, ArrowRight, CalendarCheck, CalendarDays, Clock3 } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { BookingConfirmation, CalendarRange, PublicRentalService } from "../application/rentalService";
import { useRentalQuery } from "../application/useRentalQuery";
import { addHours, at, dateTime, day, formatDate, shortTime } from "../domain/dates";
import type { Asset } from "../domain/fleet";
import { defaultDailyHours, openingWindow } from "../domain/openingHours";
import { CustomerFields } from "./ReservationForm";
import { RentalDatePicker } from "./RentalDatePicker";
import { AssetIcon, Drawer } from "./ui";

type SelectedDates = { pickup: string; returnDate: string | null };
const defaultTimes = { pickup: defaultDailyHours.open, returnTime: defaultDailyHours.close };
type RentalTimes = typeof defaultTimes;

function timeChoices(window: ReturnType<typeof openingWindow>, selected: string, notBefore = "") {
  if (!window || window.end < notBefore) return [];
  const choices = new Set([window.end]);
  for (let time = window.start; time < window.end; time = addHours(time, 0.5)) {
    if (time >= notBefore) choices.add(time);
  }
  const chosen = at(window.start, selected);
  if (chosen >= window.start && chosen <= window.end && chosen >= notBefore) choices.add(chosen);
  return [...choices].sort();
}

function RentalTimeSelect({ label, date, hours, choices, value, onChange }: {
  label: string;
  date: string | null | undefined;
  hours: ReturnType<typeof openingWindow>;
  choices: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  const controlId = useId();
  const hoursId = `${controlId}-hours`;
  const selected = choices.some(time => time.slice(11) === value) ? value : "";
  return <div>
    <label htmlFor={controlId}><span><Clock3 size={13} /> {label}</span></label>
    <select id={controlId} value={selected} disabled={!choices.length} aria-describedby={hours ? hoursId : undefined}
      onChange={event => onChange(event.target.value)}>
      <option value="" disabled>{date ? "Select a time" : "Choose a date"}</option>
      {choices.map(time => <option value={time.slice(11)} key={time}>{shortTime(time)}</option>)}
    </select>
    {hours && <small id={hoursId} className="rental-hours">{shortTime(hours.start)} – {shortTime(hours.end)}</small>}
  </div>;
}

export default function PublicRentalDates({ model, service, now, onBack, onConfirm }: {
  model: Asset;
  service: PublicRentalService;
  now: string;
  onBack: () => void;
  onConfirm: (reservation: BookingConfirmation) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [dates, setDates] = useState<SelectedDates | null>(null);
  const [visible, setVisible] = useState<CalendarRange | null>(null);
  const preferredTimes = useRef(defaultTimes);
  const [times, setTimes] = useState(defaultTimes);
  const selectionVersion = useRef(0);
  const [fitting, setFitting] = useState(false);
  const [adjusted, setAdjusted] = useState(false);
  const [review, setReview] = useState(false);
  const [customer, setCustomer] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const today = day(now);
  const start = dates && at(dates.pickup, times.pickup);
  const end = dates?.returnDate && at(dates.returnDate, times.returnTime);
  const calendarStart = visible && dates && !dates.returnDate && dates.pickup < visible.startDate
    ? dates.pickup : visible?.startDate;
  const calendarEnd = visible?.endDate;
  // The service evaluates availability at its current time. Refresh when the displayed minute changes.
  const loadCalendar = useMemo(() => calendarStart && calendarEnd
    ? () => service.loadCalendar(model.id, { startDate: calendarStart, endDate: calendarEnd }) : null,
  [calendarStart, calendarEnd, model.id, now, service]);
  const loadQuote = useMemo(() => !fitting && start && end
    ? () => service.quote(model.id, { start, end }) : null, [end, fitting, model.id, now, service, start]);
  const calendar = useRentalQuery(loadCalendar);
  const quote = useRentalQuery(loadQuote);
  const refreshCalendar = calendar.refresh;
  const refreshQuote = quote.refresh;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => { selectionVersion.current++; };
  }, []);
  useEffect(() => service.subscribe(() => {
    refreshCalendar();
    refreshQuote();
  }), [refreshCalendar, refreshQuote, service]);

  const dayStatuses = calendar.data?.days;
  const status = useCallback((date: string) => date < today ? "past" : dayStatuses?.[date], [dayStatuses, today]);
  const openingHours = calendar.data?.openingHours;
  const { availableUnits: count = 0, periodError, suggested: alternative } = quote.current ?? {};
  const pickupHours = dates && openingHours ? openingWindow(dates.pickup, openingHours) : null;
  const returnHours = dates?.returnDate && openingHours ? openingWindow(dates.returnDate, openingHours) : null;
  const pickupChoices = timeChoices(pickupHours, times.pickup, now);
  const returnChoices = timeChoices(returnHours, times.returnTime);
  const dateLabel = (value: string | null | undefined) => value ? formatDate(value, { weekday: "short", month: "short", day: "numeric" }) : "Select on calendar";

  async function chooseDates(pickup: string, returnDate: string | null = null) {
    let start = at(pickup, preferredTimes.current.pickup || defaultTimes.pickup);
    const end = at(returnDate ?? pickup, preferredTimes.current.returnTime || defaultTimes.returnTime);
    const later = addHours(now, 0.5);
    if (pickup === today && start < now && day(later) === pickup) start = later;

    const version = ++selectionVersion.current;
    setDates({ pickup, returnDate });
    setTimes({ pickup: start.slice(11), returnTime: end.slice(11) });
    setAdjusted(false);
    setFitting(true);
    try {
      const { suggested } = await service.quote(model.id, { start, end });
      if (version === selectionVersion.current && suggested) {
        setTimes({ pickup: suggested.start.slice(11), returnTime: (returnDate ? suggested.end : end).slice(11) });
        setAdjusted(returnDate !== null);
      }
    } catch {
      // Check the entered times below once fitting is finished.
    } finally {
      if (version === selectionVersion.current) setFitting(false);
    }
  }

  function select(date: string) {
    if (dates && !dates.returnDate && date >= dates.pickup) {
      chooseDates(dates.pickup, date);
    } else {
      chooseDates(date);
    }
  }

  function editTime(field: keyof RentalTimes, value: string) {
    selectionVersion.current++;
    setFitting(false);
    preferredTimes.current = { ...preferredTimes.current, [field]: value };
    setTimes(current => ({ ...current, [field]: value }));
    setAdjusted(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!start || !end || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await service.reserve(model.id, { start, end, customer, note });
      if ("confirmation" in result) onConfirm(result.confirmation);
      else {
        setError(result.error);
        refreshCalendar();
        refreshQuote();
      }
    } catch {
      setError("Couldn’t confirm the reservation. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="public-dates" aria-labelledby="rental-dates-heading">
    <button className="button button-outline back-to-tools" onClick={onBack}><ArrowLeft size={16} /> All equipment</button>
    <header className="public-tool-heading">
      <AssetIcon asset={model} />
      <div><p>{model.category}</p><h1 ref={heading} id="rental-dates-heading" tabIndex={-1}>{model.name}</h1><p>{model.description}</p></div>
      <span className="public-tool-rate"><strong>${model.rate}</strong> / day</span>
    </header>
    <div className="public-dates-grid">
      <section className="panel date-panel" aria-label="Rental date calendar">
        <header><span className="timeline-icon"><CalendarDays size={20} /></span><div>
          <h2>Choose rental dates</h2>
          <p>Drag across available days, or select pickup and return in order. Both times must be during opening hours.</p>
        </div></header>
        <RentalDatePicker today={today} status={status} pickup={dates?.pickup ?? null} returnDate={dates?.returnDate ?? null}
          onVisibleRange={setVisible} onSelect={select} onSelectRange={chooseDates} />
        {calendar.failed && <div className="rental-availability inline-actions">
          <span role="alert">Couldn’t load calendar availability.</span>
          <button type="button" className="button button-outline" onClick={refreshCalendar}>Try again</button>
        </div>}
      </section>
      <section className="panel rental-summary" aria-label="Selected rental">
        <header><span className="timeline-icon"><CalendarCheck size={19} /></span><div><h2>Your rental</h2><p>{model.name}</p></div></header>
        <div className="rental-selection">
          <div className={`rental-selection-day ${!dates ? "awaiting-date" : ""}`}><span>Pickup date</span><strong>{dateLabel(dates?.pickup)}</strong></div>
          <div className={`rental-selection-day ${dates && !dates.returnDate ? "awaiting-date" : ""}`}><span>Return date</span><strong>{dateLabel(dates?.returnDate)}</strong></div>
        </div>
        <div className="form-pair rental-times">
          <RentalTimeSelect label="Pickup time" date={dates?.pickup} hours={pickupHours} choices={pickupChoices}
            value={times.pickup} onChange={value => editTime("pickup", value)} />
          <RentalTimeSelect label="Return time" date={dates?.returnDate} hours={returnHours} choices={returnChoices}
            value={times.returnTime} onChange={value => editTime("returnTime", value)} />
        </div>
        <div className="rental-availability" role="status">
          {!dates?.returnDate ? <span>{dates ? "Select the return date on the calendar." : "Select the pickup date on the calendar."}</span>
            : quote.failed ? <span className="form-error">Couldn’t check availability.</span>
            : !quote.current ? <span>Checking availability…</span>
            : count > 0 ? <>
              <span className="status-pill status-active"><i />{count} {count === 1 ? "unit" : "units"} available for the full rental</span>
              {adjusted && <div className="rental-time-note">Times adjusted to fit one available unit.</div>}
            </>
            : !alternative ? <span className="form-error">No single unit is available across these dates during opening hours. Try different dates.</span>
            : periodError ? <span className="form-error">{periodError}</span>
            : <span className="form-error">These times are unavailable for the full rental.</span>}
        </div>
        <div className="rental-summary-actions">
          <button type="button" className="button button-primary" disabled={!count} onClick={() => { setError(""); setReview(true); }}>
            Continue to reservation <ArrowRight size={16} />
          </button>
          {quote.failed && <button type="button" className="button button-outline" onClick={refreshQuote}>Check availability again</button>}
          {alternative && <button type="button" className="button button-outline" onClick={() => {
            setTimes({ pickup: alternative.start.slice(11), returnTime: alternative.end.slice(11) });
            setAdjusted(true);
          }}>Use available times</button>}
          {dates && <button type="button" className="button button-outline" onClick={() => {
            selectionVersion.current++;
            setFitting(false);
            setDates(null);
            setTimes(preferredTimes.current);
            setAdjusted(false);
          }}>Clear dates</button>}
        </div>
      </section>
    </div>
    {review && start && end && <Drawer title="Reserve equipment" subtitle={model.name} close={() => setReview(false)}>
      <form className="drawer-body form-stack" onSubmit={submit}>
        <section className="detail-period"><dl><div><dt>Pickup</dt><dd>{dateTime(start)}</dd></div><div><dt>Return</dt><dd>{dateTime(end)}</dd></div></dl></section>
        <CustomerFields customer={customer} note={note} onCustomer={setCustomer} onNote={setNote} />
        <p className="form-note">Use a sample name. This reservation is saved in this browser.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="drawer-actions">
          <button type="button" className="button button-outline" onClick={() => setReview(false)}>Back to dates</button>
          <button type="submit" className="button button-primary" disabled={saving}>Confirm reservation</button>
        </div>
      </form>
    </Drawer>}
  </section>;
}
