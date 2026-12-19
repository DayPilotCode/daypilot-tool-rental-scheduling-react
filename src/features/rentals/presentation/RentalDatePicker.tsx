import { DayPilotNavigator } from "@daypilot/daypilot-lite-react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { CalendarRange } from "../application/rentalService";
import { addDays, asCalendarDate, formatDate } from "../domain/dates";
import { isSelectableDate, lastSelectableDate } from "../domain/modelAvailability";
import type { DateAvailability } from "../domain/modelAvailability";

const firstOfMonth = (date: string) => date.slice(0, 7) + "-01";
const availabilityLabel: Record<DateAvailability, string> = {
  available: "Available during all opening hours",
  "busy-early": "Available later in the day",
  "busy-late": "Available earlier in the day",
  partial: "Limited times available",
  unavailable: "Unavailable",
  closed: "Closed",
  past: "Past date",
};

function offsetMonth(value: string, offset: number) {
  const date = asCalendarDate(firstOfMonth(value));
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

type DateDrag = {
  pointer: number;
  anchor: string;
  target: string;
  x: number;
  y: number;
};

function dateButton(element: EventTarget | null) {
  return element instanceof Element ? element.closest<HTMLButtonElement>("[data-rental-date]") : null;
}

function underPointer(event: PointerEvent<HTMLDivElement>) {
  const button = dateButton(document.elementFromPoint(event.clientX, event.clientY));
  return button && event.currentTarget.contains(button) ? button.dataset.rentalDate : undefined;
}

function clearDragPreview(grid: HTMLDivElement) {
  grid.removeAttribute("data-dragging");
  grid.querySelectorAll("[data-drag-preview]").forEach(button => button.removeAttribute("data-drag-preview"));
}

export function RentalDatePicker({ today, status, pickup, returnDate, onVisibleRange, onSelect, onSelectRange }: {
  today: string;
  status: (date: string) => DateAvailability | undefined;
  pickup: string | null;
  returnDate: string | null;
  onVisibleRange: (range: CalendarRange) => void;
  onSelect: (date: string) => void;
  onSelectRange: (start: string, end: string) => void;
}) {
  const [month, setMonth] = useState(() => firstOfMonth(today));
  const [focusedDate, setFocusedDate] = useState(today);
  const [width, setWidth] = useState(650);
  const container = useRef<HTMLDivElement>(null);
  const focusOnRender = useRef(false);
  const dragged = useRef(false);
  const drag = useRef<DateDrag | null>(null);
  const columns = width >= 580 ? 2 : 1;
  const cellWidth = Math.max(30, Math.min(51, Math.floor((width - (columns === 2 ? 52 : 15)) / (columns * 7))));
  const dates = columns === 2 ? [month, offsetMonth(month, 1)] : [month];
  const finalMonth = offsetMonth(month, columns);
  const inRange = (date: string) => Boolean(pickup && date >= pickup && date <= (returnDate ?? pickup));
  const tabDate = focusedDate >= month && focusedDate < finalMonth ? focusedDate : month;
  const selectionStatus = (date: string) => status(date) ?? "unavailable";

  useEffect(() => {
    onVisibleRange({ startDate: month, endDate: finalMonth });
  }, [month, finalMonth, onVisibleRange]);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    const clearPendingDrag = (event: globalThis.PointerEvent) => {
      if (!dragged.current && event.pointerId === drag.current?.pointer) drag.current = null;
    };
    observer.observe(element);
    window.addEventListener("pointerup", clearPendingDrag, true);
    window.addEventListener("pointercancel", clearPendingDrag, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("pointerup", clearPendingDrag, true);
      window.removeEventListener("pointercancel", clearPendingDrag, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!focusOnRender.current) return;
    focusOnRender.current = false;
    const frame = requestAnimationFrame(() => {
      container.current?.querySelector<HTMLButtonElement>(`[data-rental-date="${focusedDate}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [focusedDate, month, pickup, returnDate]);

  function navigate(offset: number) {
    const next = offsetMonth(month, offset);
    setMonth(next);
    setFocusedDate(next > today ? next : today);
  }

  function focusDate(date: string) {
    if (date === focusedDate || date < today) return;
    focusOnRender.current = true;
    if (date < month || date >= finalMonth) setMonth(firstOfMonth(date));
    setFocusedDate(date);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    dragged.current = false;
    const date = dateButton(event.target)?.dataset.rentalDate;
    drag.current = date && event.pointerType !== "touch" && isSelectableDate(selectionStatus(date))
      ? { pointer: event.pointerId, anchor: date, target: date, x: event.clientX, y: event.clientY }
      : null;
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId || !(event.buttons & 1)) return;
    const hit = underPointer(event);
    if (!dragged.current) {
      if (!hit || Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <= 4) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragged.current = true;
    }
    if (hit) gesture.target = hit;
    const reached = lastSelectableDate(gesture.anchor, gesture.target, selectionStatus);
    if (!reached) {
      clearDragPreview(event.currentTarget);
      return;
    }
    const [start, end] = [gesture.anchor, reached].sort();
    event.currentTarget.setAttribute("data-dragging", "");
    // Keep the preview on the existing Navigator cells while the pointer moves.
    event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-rental-date]").forEach(button => {
      const date = button.dataset.rentalDate ?? "";
      button.toggleAttribute("data-drag-preview", date >= start && date <= end);
    });
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== drag.current?.pointer) return;
    drag.current = null;
    clearDragPreview(event.currentTarget);
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const reached = dragged.current && lastSelectableDate(gesture.anchor, underPointer(event) ?? gesture.target, selectionStatus);
    cancelDrag(event);
    if (!reached) return;
    const [start, end] = [gesture.anchor, reached].sort();
    focusOnRender.current = true;
    setFocusedDate(reached);
    onSelectRange(start, end);
  }

  return <div ref={container} className="rental-picker">
    <div className="picker-navigation">
      <button type="button" className="button button-outline icon-button" aria-label="Previous month"
        disabled={month <= firstOfMonth(today)} onClick={() => navigate(-1)}><ChevronLeft size={17} /></button>
      <span aria-live="polite">{dates.map(date => formatDate(date, { month: "long", year: "numeric" })).join(" · ")}</span>
      <button type="button" className="button button-outline icon-button" aria-label="Next month" onClick={() => navigate(1)}><ChevronRight size={17} /></button>
    </div>
    <div className="rental-month" onPointerDownCapture={startDrag} onPointerMove={moveDrag} onPointerUp={finishDrag}
      onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}>
      <div className="rental-month-headings" style={{ width: 7 * cellWidth * columns }}>
        {dates.map(date => <h3 key={date}>{formatDate(date, { month: "long", year: "numeric" })}</h3>)}
      </div>
      <DayPilotNavigator startDate={month} showToday={false} showMonths={columns} orientation="Horizontal"
          rowsPerMonth="Six" selectMode="None" timeRangeSelectedHandling="None"
          weekStarts={1} cellWidth={cellWidth} cellHeight={Math.max(33, cellWidth - 4)} dayHeaderHeight={27} titleHeight={0}
          onBeforeCellRender={args => {
            if (!args.cell.isCurrentMonth) {
              args.cell.cssClass = "rental-day-outside";
              return;
            }
            const value = args.cell.day.toString("yyyy-MM-dd");
            const state = status(value);
            args.cell.cssClass = `rental-day rental-day-${state ?? "pending"} ${inRange(value) ? "rental-day-in-range" : ""}`;
          }}
          onBeforeCellDomAdd={args => {
            if (!args.cell.isCurrentMonth) return;
            const value = args.cell.day.toString("yyyy-MM-dd");
            const state = status(value);
            const selectable = state !== undefined && isSelectableDate(state);
            const acrossBlockedDate = selectable && pickup !== null && !returnDate && value >= pickup
              && lastSelectableDate(pickup, value, selectionStatus) !== value;
            const disabled = !selectable || acrossBlockedDate;
            const edge = value === pickup && value === returnDate ? "Pickup and return"
              : value === pickup ? "Pickup" : value === returnDate ? "Return" : "";
            const keyOffset: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
            args.element = <button type="button" className={`rental-day-button ${edge ? "rental-day-edge" : ""}`} data-rental-date={value}
              aria-label={`${formatDate(value, { dateStyle: "full" })}, ${state ? availabilityLabel[state] : "Availability pending"}${edge ? `, ${edge}` : ""}${acrossBlockedDate ? ", separated from pickup by an unavailable date" : ""}`}
              aria-disabled={disabled} aria-pressed={inRange(value)} tabIndex={value === tabDate ? 0 : -1}
              onClick={event => {
                if (disabled || (event.detail > 0 && dragged.current)) return;
                focusOnRender.current = true;
                setFocusedDate(value);
                onSelect(value);
              }}
              onKeyDown={event => {
                const offset = keyOffset[event.key];
                if (!offset) return;
                event.preventDefault();
                focusDate(addDays(value, offset));
              }}>{Number(value.slice(8))}</button>;
          }}
        />
    </div>
    <div className="picker-legend" aria-label="Calendar legend">
      <span><i className="legend-available" />Available during all opening hours</span>
      <span><i className="legend-partial" />Some times available</span>
      <span><i className="legend-unavailable" />Unavailable</span>
      <span><i className="legend-closed" />Closed</span>
      <span><i className="legend-past" />Past date</span>
    </div>
  </div>;
}
