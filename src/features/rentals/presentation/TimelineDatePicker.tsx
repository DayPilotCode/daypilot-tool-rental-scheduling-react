import { DayPilot, DayPilotNavigator } from "@daypilot/daypilot-lite-react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, formatDate } from "../domain/dates";

const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
const offsetKeys: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export function TimelineDatePicker({ date, label, onSelect }: {
  date: string; label: string; onSelect: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => firstOfMonth(date));
  const [activeDate, setActiveDate] = useState(date);
  const [selectedDate, setSelectedDate] = useState(date);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);
  const onSelectDate = useRef(onSelect);
  onSelectDate.current = onSelect;
  const popupId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !focusDay.current) return;
    focusDay.current = false;
    const frame = requestAnimationFrame(() => {
      container.current?.querySelector<HTMLButtonElement>(`[data-schedule-date="${activeDate}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [activeDate, month, open]);

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  const select = useCallback((value: string) => {
    close();
    onSelectDate.current(value);
  }, [close]);

  function stepMonth(offset: number) {
    const next = new DayPilot.Date(month).addMonths(offset).toString("yyyy-MM-dd");
    setMonth(next);
    setActiveDate(next);
  }

  // Keep the focused Navigator cell when the Scheduler reports a new viewport.
  const calendar = useMemo(() => <DayPilotNavigator startDate={month} showMonths={1}
    cellWidth={29} cellHeight={29} dayHeaderHeight={24} titleHeight={0} showToday={false}
    weekStarts={1} selectMode="None" timeRangeSelectedHandling="None"
    onBeforeCellDomAdd={args => {
      if (!args.cell.isCurrentMonth) return;
      const value = args.cell.day.toString("yyyy-MM-dd");
      args.element = <button type="button" className="timeline-date-cell" data-schedule-date={value}
        tabIndex={value === activeDate ? 0 : -1} aria-pressed={value === selectedDate} aria-current={args.cell.isToday ? "date" : undefined}
        aria-label={formatDate(value, { dateStyle: "full" })} onClick={() => select(value)}
        onKeyDown={event => {
          const offset = offsetKeys[event.key];
          if (!offset) return;
          event.preventDefault();
          focusDay.current = true;
          const next = addDays(value, offset);
          setActiveDate(next);
          setMonth(firstOfMonth(next));
        }}>{Number(value.slice(8))}</button>;
    }}
  />, [activeDate, month, select, selectedDate]);

  return <div ref={container} className="timeline-date-picker" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={event => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      close();
    }
  }}>
    <button ref={trigger} type="button" className="button date-jump" aria-label="Jump to date"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
      title={`Jump to date · ${label}`} onClick={() => {
        if (open) { close(); return; }
        focusDay.current = true;
        setMonth(firstOfMonth(date));
        setActiveDate(date);
        setSelectedDate(date);
        setOpen(true);
      }}><CalendarDays size={15} /><strong>{label}</strong><ChevronDown size={14} /></button>
    {open && <div id={popupId} className="timeline-date-popover panel" role="dialog" aria-label="Choose schedule date">
      <div className="picker-navigation">
        <button type="button" className="button button-outline icon-button" aria-label="Previous month" onClick={() => stepMonth(-1)}><ChevronLeft size={17} /></button>
        <span aria-live="polite">{formatDate(month, { month: "long", year: "numeric" })}</span>
        <button type="button" className="button button-outline icon-button" aria-label="Next month" onClick={() => stepMonth(1)}><ChevronRight size={17} /></button>
      </div>
      {calendar}
    </div>}
  </div>;
}
