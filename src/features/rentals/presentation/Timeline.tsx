import { DayPilotScheduler } from "@daypilot/daypilot-lite-react";
import type { DayPilot } from "@daypilot/daypilot-lite-react";
import { Activity, ArrowDownLeft, ArrowUpRight, CalendarSearch, ChevronDown, ChevronLeft, ChevronRight, Layers2, Search, Wrench, ZoomIn } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Dispatch, KeyboardEvent, ReactNode, SetStateAction, SyntheticEvent } from "react";
import { timelineStats } from "../application/timelineStats";
import type { HandoverCount } from "../application/timelineStats";
import type { StaffRentalService } from "../application/rentalService";
import { activities, activityOptions, adjacentTimeline, bufferedTimeline, shiftReservation, supportsActivity, timelineActivity, timelineBucket, timelineClosedColumns, timelineSelection, viewportLabel, zoomLevels } from "../application/timelineView";
import type { TimelineBookmark, TimelineViewport, TimelineZoom } from "../application/timelineView";
import { addDays, addHours, asCalendarDate, at, day, formatDate, shortTime } from "../domain/dates";
import { categories, equipmentModels, unitLabel } from "../domain/fleet";
import type { Asset } from "../domain/fleet";
import { openingWindow } from "../domain/openingHours";
import type { RentalData, RentalPeriod, Reservation } from "../domain/rentals";
import { availability, statusOf } from "../domain/rentals";
import { FindNextAvailable } from "./FindNextAvailable";
import { SchedulerFrame } from "./SchedulerFrame";
import { TimelineDatePicker } from "./TimelineDatePicker";
import { AssetIcon, EmptyState } from "./ui";

type Action = {
  onNew: (period: RentalPeriod) => void;
  onOpen: (id: string) => void;
  onMaintenance: (id: string) => void;
  onMove: (reservation: Reservation, period: RentalPeriod) => void;
  onDropOnActual: () => void;
};
type TimelineEvent = DayPilot.EventData & { moveDisabled: boolean; resizeDisabled: boolean };
type EventLabel = {
  kind: "planned" | "actual" | "maintenance";
  id: string;
  title: string;
  label: string;
  tone: string;
  showContinuation?: boolean;
};

const timestamp = (value: DayPilot.Date) => value.toString("yyyy-MM-ddTHH:mm");
const nearestMinute = (value: DayPilot.Date) => timestamp(value.addSeconds(30));
const groupId = (modelId: string) => `model:${modelId}`;
const actualRowPrefix = "actual:";
const actualRowId = (assetId: string) => actualRowPrefix + assetId;

const continuationArea: DayPilot.AreaData = {
  right: 6, top: 0, bottom: 0, width: 12, verticalAlignment: "center",
  visibility: "Visible", action: "None", cssClass: "event-continuation",
  html: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7"/></svg>',
};

function ColumnCounts({ count }: { count: HandoverCount | undefined }) {
  if (!count) return null;
  const label = `${count.pickups} planned pickups, ${count.returns} planned returns`;
  return <span className="header-counts" title={label}>
    <span className="sr-only">{label}</span>
    {count.pickups > 0 && <span className="count-pickup" aria-hidden="true"><ArrowUpRight size={11} />{count.pickups}</span>}
    {count.returns > 0 && <span className="count-return" aria-hidden="true"><ArrowDownLeft size={11} />{count.returns}</span>}
  </span>;
}

function preventActualSelection(event: SyntheticEvent<HTMLDivElement>) {
  if (event.target instanceof Element && event.target.closest(".grid-actual")) event.stopPropagation();
}

export default function Timeline({ data, now, bookmark, setBookmark, actions, findNextAvailable, onNew, onOpen, onMaintenance, onMove, onDropOnActual }: Action & {
  data: RentalData; now: string; bookmark: TimelineBookmark; setBookmark: Dispatch<SetStateAction<TimelineBookmark>>; actions: ReactNode;
  findNextAvailable: StaffRentalService["findNextAvailable"];
}) {
  const { navigation, visibleStart, zoom, category, query, layer, activity, collapsed } = bookmark;
  const set = (next: Partial<TimelineBookmark>) => setBookmark(current => ({ ...current, ...next }));
  const container = useRef<HTMLDivElement>(null);
  const scheduler = useRef<DayPilot.Scheduler>(null);
  const viewportTimer = useRef<number | undefined>(undefined);
  const scrollY = useRef<number | undefined>(undefined);
  const revealPeriod = useRef<RentalPeriod | null>(null);
  const highlightedPeriod = useRef<RentalPeriod | null>(null);
  const restorePosition = useRef(visibleStart);
  restorePosition.current = visibleStart;
  const [finder, setFinder] = useState<{ model: Asset; unitCount: number; earliest: string } | null>(null);
  const [measuredViewport, setMeasuredViewport] = useState<{ navigation: TimelineBookmark["navigation"]; range: TimelineViewport }>();
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      const height = Math.floor(entry.contentRect.height);
      setDimensions(current => current.width === width && current.height === height ? current : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const { days, columns, minutes, minCellWidth } = zoomLevels[zoom];
  const overview = minutes === 1440;
  const headerHeight = overview ? 52 : 33;
  // DayPilot's fixed height applies to its scrolling body, below the header and divider.
  const bodyHeight = Math.max(0, dimensions.height - headerHeight * (overview ? 1 : 2) - 1);
  const start = navigation.startDate;
  const end = addDays(start, days);
  const today = day(now);
  const nowBucket = timelineBucket(now, minutes);

  const rowWidth = dimensions.width < 630 ? 170 : 255;
  const timeWidth = Math.max(1, dimensions.width - rowWidth);
  const cellWidth = Math.max(minCellWidth, Math.ceil(timeWidth / columns));
  const viewport = measuredViewport?.navigation === navigation ? measuredViewport.range : {
    start: visibleStart, end: addHours(visibleStart, Math.max(1, timeWidth / cellWidth) * minutes / 60),
  };
  const atStart = viewport.start < addHours(at(start), minutes / 60);
  const atEnd = viewport.end > addHours(at(end), -minutes / 60);
  const headingOffset = Math.round((asCalendarDate(viewport.start).getTime() - asCalendarDate(at(viewport.start)).getTime())
    / (minutes * 60_000) * cellWidth);
  const nowPosition = (asCalendarDate(now).getTime() - asCalendarDate(nowBucket).getTime()) / (minutes * 60_000);
  const gridStyle = { "--now-position": `${nowPosition * 100}%` } as CSSProperties;
  const normalized = query.trim().toLowerCase();
  const models = useMemo(() => equipmentModels(data.inventory), [data.inventory]);
  const units = useMemo(() => models.flatMap(group => group.units), [models]);
  const byId = useMemo(() => new Map(units.map(unit => [unit.id, unit])), [units]);
  const equipmentGroups = useMemo(() => models.filter(({ model }) => !category || model.category === category).map(({ model, units }) => ({
    id: groupId(model.id), model, unitCount: units.length,
    assets: units.filter(asset => `${model.name} ${unitLabel(asset)} ${model.category}`.toLowerCase().includes(normalized))
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })),
  })).filter(group => group.assets.length), [models, category, normalized]);
  const equipmentIds = useMemo(() => new Set(equipmentGroups.flatMap(group => group.assets.map(asset => asset.id))), [equipmentGroups]);
  const { entries, maintenance } = useMemo(
    () => timelineActivity(data, equipmentIds, now, at(start), at(end), layer, activity),
    [data, equipmentIds, now, start, end, layer, activity],
  );
  const { counts } = useMemo(
    () => timelineActivity(data, equipmentIds, now, viewport.start, viewport.end, layer, activity),
    [data, equipmentIds, now, viewport.start, viewport.end, layer, activity],
  );
  const filteredEntries = activity === "all" ? null : entries;
  const maintenanceOnly = activity === "maintenance";
  const { groups, plannedIds, actualIds, shownIds } = useMemo(() => {
    const shownIds = maintenanceOnly ? new Set(maintenance.map(block => block.resource))
      : filteredEntries ? new Set(filteredEntries.map(({ reservation }) => reservation.resource)) : equipmentIds;
    const plannedIds = new Set<string>();
    const actualIds = new Set<string>();
    for (const id of shownIds) {
      if (layer !== "actual") plannedIds.add(id);
      if (layer !== "plan" && !maintenanceOnly) actualIds.add(id);
    }
    const groups = equipmentGroups.map(group => ({ ...group, assets: group.assets.filter(asset => shownIds.has(asset.id)) }))
      .filter(group => group.assets.length);
    return { groups, plannedIds, actualIds, shownIds };
  }, [equipmentGroups, equipmentIds, filteredEntries, layer, maintenance, maintenanceOnly]);
  const resources: DayPilot.ResourceData[] = useMemo(() => groups.map(group => ({
    id: group.id, name: group.model.name, expanded: !collapsed.includes(group.id), cssClass: "fleet-group-row",
    children: group.assets.flatMap(asset => {
      const rows: DayPilot.ResourceData[] = [];
      if (plannedIds.has(asset.id)) rows.push({
        id: asset.id, name: `${unitLabel(asset)} · ${asset.name} · Planned`, cssClass: actualIds.has(asset.id) ? undefined : "fleet-tool-end",
      });
      if (actualIds.has(asset.id)) rows.push({
        id: actualRowId(asset.id), name: `${unitLabel(asset)} · ${asset.name} · Actual`, cssClass: "fleet-tool-end",
      });
      return rows;
    }),
  })), [actualIds, collapsed, groups, plannedIds]);
  const stats = useMemo(() => timelineStats(
    filteredEntries ? filteredEntries.map(entry => entry.reservation) : data.reservations,
    shownIds, at(start), at(end), minutes, plannedIds,
  ), [data.reservations, filteredEntries, shownIds, plannedIds, start, end, minutes]);
  const visibleBookings = useMemo(() => timelineStats(
    filteredEntries ? filteredEntries.map(entry => entry.reservation) : data.reservations,
    shownIds, viewport.start, viewport.end, minutes, plannedIds,
  ).bookings, [data.reservations, filteredEntries, shownIds, plannedIds, viewport.start, viewport.end, minutes]);
  const closedColumns = useMemo(() => {
    const columns = new Map<string, "closed" | DayPilot.AreaData[]>();
    for (const [time, shade] of timelineClosedColumns(start, days, minutes, data.openingHours)) {
      if (shade === "closed") {
        columns.set(time, shade);
      } else {
        const areas: DayPilot.AreaData[] = [];
        if (shade.before) areas.push({ left: 0, width: `${shade.before}%`, top: 0, bottom: 0, cssClass: "closed-time-strip" });
        if (shade.after) areas.push({ right: 0, width: `${shade.after}%`, top: 0, bottom: 0, cssClass: "closed-time-strip" });
        columns.set(time, areas);
      }
    }
    return columns;
  }, [start, days, minutes, data.openingHours]);
  const gridVisible = bodyHeight > 0;

  function readViewport(control: DayPilot.Scheduler, delay = 100) {
    window.clearTimeout(viewportTimer.current);
    viewportTimer.current = window.setTimeout(() => {
      if (scheduler.current !== control || control.disposed()) return;
      if (control.dragInProgress()) {
        readViewport(control);
        return;
      }
      const { start, end } = control.getViewport();
      if (!start || !end) return;
      const range = { start: timestamp(start), end: timestamp(end) };
      setMeasuredViewport(current => current?.navigation === navigation
        && current.range.start === range.start && current.range.end === range.end ? current : { navigation, range });
      setBookmark(current => current.navigation === navigation && current.visibleStart !== range.start
        ? { ...current, visibleStart: range.start } : current);
    }, delay);
  }

  function highlightAvailablePeriod(control: DayPilot.Scheduler) {
    const period = highlightedPeriod.current;
    if (!period || !plannedIds.has(period.resource) || !control.rows.find(period.resource) || control.dragInProgress()) return;
    if (availability(data, period, now)) {
      highlightedPeriod.current = null;
      control.clearSelection();
      return;
    }
    const first = period.start > at(start) ? period.start : at(start);
    const last = period.end < at(end) ? period.end : at(end);
    if (first < last) control.selectTimeRange(`${first}:00`, `${last}:00`, period.resource, true);
  }

  function handleGridPointer(event: SyntheticEvent<HTMLDivElement>) {
    if (highlightedPeriod.current && event.target instanceof Element
      && event.target.closest(".scheduler_default_cell, .scheduler_default_event, .scheduler_default_shadow")) {
      highlightedPeriod.current = null;
      scheduler.current?.clearSelection();
    }
    preventActualSelection(event);
  }

  useLayoutEffect(() => {
    const control = scheduler.current;
    if (!gridVisible || !control) return;
    const top = scrollY.current ?? control.getScrollY();
    scrollY.current = undefined;
    control.scrollTo(`${restorePosition.current}:00`);
    control.setScrollY(top);
    const period = revealPeriod.current;
    if (period) {
      revealPeriod.current = null;
      control.scrollToResource(period.resource);
      highlightAvailablePeriod(control);
    }
    readViewport(control, 0);
    return () => window.clearTimeout(viewportTimer.current);
  }, [cellWidth, end, gridVisible, navigation, zoom]);

  function setGroupExpanded(id: string, expanded: boolean) {
    set({ collapsed: expanded ? collapsed.filter(item => item !== id) : [...new Set([...collapsed, id])] });
  }

  const { events, labels } = useMemo(() => {
    const events: TimelineEvent[] = [];
    const labels = new Map<string, EventLabel>();
    function add(period: RentalPeriod, label: EventLabel, editable = false) {
      if (!shownIds.has(period.resource) || period.start >= at(end) || period.end <= at(start)) return;
      const id = `${label.kind}:${label.id}`;
      labels.set(id, label);
      events.push({
        id, resource: label.kind === "actual" ? actualRowId(period.resource) : period.resource,
        start: period.start + ":00", end: period.end + ":00", text: label.title,
        cssClass: `entry entry-${label.kind} entry-${label.tone}`,
        areas: label.showContinuation ? [continuationArea] : undefined,
        moveDisabled: !editable, resizeDisabled: !editable,
      });
    }
    for (const { reservation: item, planned, actual } of entries) {
      const status = statusOf(item, now);
      if (planned) {
        add(item, {
          kind: "planned", id: item.id, title: item.customer,
          label: `${shortTime(item.start)} pickup`, tone: status === "Returned" ? "history" : "reserved",
        }, status === "Reserved");
      }
      if (actual) {
        add(actual, {
          kind: "actual", id: item.id, title: item.customer,
          label: status === "Returned" ? "Returned" : status,
          tone: status === "Overdue" ? "overdue" : status === "Returned" ? "history" : "active",
          showContinuation: !item.returned && actual.end <= at(end),
        });
      }
    }
    for (const item of maintenance) {
      add(item, { kind: "maintenance", id: item.id, title: item.title, label: "Maintenance", tone: "maintenance" });
    }
    return { events, labels };
  }, [end, entries, maintenance, now, shownIds, start]);

  function open(eventId: string) {
    const label = labels.get(eventId);
    if (!label) return;
    if (label.kind === "maintenance") onMaintenance(label.id);
    else onOpen(label.id);
  }

  function editableReservation(id: string) {
    const label = labels.get(id);
    if (label?.kind === "planned") return data.reservations.find(reservation => reservation.id === label.id);
  }

  function goTo(target: string, nextZoom = zoom, direction?: -1 | 1) {
    const control = scheduler.current;
    if (control?.dragInProgress()) return;
    window.clearTimeout(viewportTimer.current);
    scrollY.current = control?.getScrollY();
    let next = { startDate: start, target };
    if (direction) {
      const current = control?.getViewport();
      const range = current?.start && current.end ? { start: timestamp(current.start), end: timestamp(current.end) } : viewport;
      next = adjacentTimeline(start, zoom, range, direction);
    } else if (nextZoom !== zoom || day(target) < start || day(target) >= end) {
      next = bufferedTimeline(target, nextZoom);
    }
    set({ navigation: next, visibleStart: next.target, zoom: nextZoom });
  }

  function showAvailablePeriod(period: RentalPeriod) {
    if (!finder) return;
    const id = groupId(finder.model.id);
    set({
      activity: "all",
      layer: layer === "actual" ? "both" : layer,
      query: equipmentIds.has(period.resource) ? query : "",
      collapsed: collapsed.filter(item => item !== id),
    });
    revealPeriod.current = period;
    highlightedPeriod.current = period;
    setFinder(null);
    goTo(period.start);
  }

  function dateTarget(date: string, nextZoom = zoom) {
    const level = zoomLevels[nextZoom];
    if (level.minutes === 1440) return at(date);
    if (date !== today) return openingWindow(date, data.openingHours)?.start ?? at(date, "09:00");
    const width = Math.max(level.minCellWidth, Math.ceil(timeWidth / level.columns));
    const visibleHours = timeWidth / width * level.minutes / 60;
    const earlier = addHours(now, -Math.min(1.5, visibleHours / 4));
    return earlier > at(today) ? earlier : at(today);
  }

  function changeZoom(value: string) {
    if (!Object.hasOwn(zoomLevels, value) || value === zoom) return;
    const next = value as TimelineZoom;
    const current = scheduler.current?.getViewport().start;
    const position = current ? timestamp(current) : viewport.start;
    const target = overview || zoomLevels[next].minutes === 1440 ? dateTarget(day(position), next) : position;
    goTo(target, next);
  }

  function scrollGrid(event: KeyboardEvent<HTMLDivElement>) {
    const control = scheduler.current;
    if (event.target !== event.currentTarget || !control) return;
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      control.setScrollX(event.key === "Home" ? 0 : days * 1440 / minutes * cellWidth);
      return;
    }
    const horizontal = { ArrowLeft: -cellWidth, ArrowRight: cellWidth }[event.key];
    const vertical = { ArrowUp: -40, ArrowDown: 40, PageUp: -bodyHeight, PageDown: bodyHeight }[event.key];
    if (horizontal === undefined && vertical === undefined) return;
    event.preventDefault();
    if (horizontal !== undefined) control.setScrollX(control.getScrollX() + horizontal);
    if (vertical !== undefined) control.setScrollY(control.getScrollY() + vertical);
  }

  return <section className="timeline-panel" aria-label="Fleet timeline">
    <div className="timeline-toolbar">
      <div className="timeline-period">
        <button type="button" className="button button-outline" onClick={() => goTo(dateTarget(today))}>Today</button>
        <TimelineDatePicker date={day(viewport.start)} label={viewportLabel(viewport)} onSelect={date => goTo(dateTarget(date))} />
        <label className="select-control view-control"><ZoomIn size={15} /><select aria-label="Timeline zoom" value={zoom} onChange={event => changeZoom(event.target.value)}>
          <optgroup label="Overview"><option value="fortnight">{zoomLevels.fortnight.label}</option><option value="week">{zoomLevels.week.label}</option></optgroup>
          <optgroup label="Operations"><option value="hour">{zoomLevels.hour.label}</option><option value="halfHour">{zoomLevels.halfHour.label}</option></optgroup>
        </select><ChevronDown size={14} /></label>
      </div>
      {actions}
      <div className="timeline-filters">
        <label className="search-control"><Search size={16} /><input type="search" aria-label="Find equipment" placeholder="Find equipment…" value={query} onChange={event => {
          const value = event.target.value;
          set({ query: value, collapsed: value.trim() ? [] : collapsed });
        }} /></label>
        <label className="select-control"><select aria-label="Equipment category" value={category} onChange={event => {
          const value = event.target.value;
          const matching = new Set(models.filter(({ model }) => model.category === value).map(({ model }) => groupId(model.id)));
          set({ category: value, collapsed: collapsed.filter(id => !matching.has(id)) });
        }}><option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={14} /></label>
        <label className="select-control"><Layers2 size={16} /><select aria-label="Timeline layers" value={layer} onChange={event => {
          const value = event.target.value;
          if (value === "both" || value === "plan" || value === "actual") {
            set({ layer: value, activity: supportsActivity(value, activity) ? activity : "all" });
          }
        }}><option value="both">Planned & actual</option><option value="plan">Planned only</option><option value="actual">Actual only</option></select><ChevronDown size={14} /></label>
        <label className="select-control activity-control"><Activity size={16} /><select aria-label="Activity" value={activity} onChange={event => {
          const option = activities.find(item => item === event.target.value);
          if (option && supportsActivity(layer, option)) set({ activity: option, collapsed: option === "all" ? collapsed : [] });
        }}>
          {activities.map(option => {
            const { label, layer: required } = activityOptions[option];
            const enabled = supportsActivity(layer, option);
            const suffix = enabled ? option === "all" ? "" : ` (${counts[option]})`
              : required === "actual" ? " · Actual rows" : " · Planned rows";
            return <option key={option} value={option} disabled={!enabled}>{label}{suffix}</option>;
          })}
        </select><ChevronDown size={14} /></label>
      </div>
    </div>
    <div className="schedule-grid" style={{ "--schedule-row-header": `${rowWidth}px` } as CSSProperties}>
      <SchedulerFrame className="scheduler-frame" ref={container} style={gridStyle} role="region" aria-label="Scrollable equipment schedule"
        tabIndex={gridVisible ? 0 : undefined} onKeyDown={scrollGrid}
        onMouseDownCapture={handleGridPointer} onTouchStartCapture={handleGridPointer}>
        {gridVisible && <DayPilotScheduler
          controlRef={scheduler}
          startDate={start} days={days} scale={overview ? "Day" : "CellDuration"} cellDuration={minutes}
          cellWidth={cellWidth} rowHeaderWidth={rowWidth} eventResizeMargin={7}
          heightSpec="Fixed" height={bodyHeight} eventHeight={26} headerHeight={headerHeight} rowMarginTop={4} rowMarginBottom={4}
          timeHeaders={overview ? [{ groupBy: "Day" }] : [{ groupBy: "Day" }, { groupBy: "Cell" }]}
          resources={resources} events={events} treeEnabled treeIndent={13} treePreventParentUsage progressiveRowRendering
          durationBarVisible={false} showToolTip={false} useEventBoxes="Never" xssProtection="Enabled" snapToGrid={false}
          onScroll={args => readViewport(args.control)}
          onAfterUpdate={() => { if (scheduler.current) highlightAvailablePeriod(scheduler.current); }}
          onBeforeCornerDomAdd={args => {
            args.element = <span className="fleet-corner">Equipment
              {!maintenanceOnly && plannedIds.size > 0 && <span title="Reservations in the selected period">Bookings</span>}
            </span>;
          }}
          onResourceExpand={args => setGroupExpanded(String(args.resource.id), true)}
          onResourceCollapse={args => setGroupExpanded(String(args.resource.id), false)}
          onBeforeRowHeaderDomAdd={args => {
            const id = String(args.row.id);
            const actualRow = id.startsWith(actualRowPrefix);
            const asset = byId.get(actualRow ? id.slice(actualRowPrefix.length) : id);
            if (asset) {
              const unitName = asset.label || asset.id;
              if (actualRow && plannedIds.has(asset.id)) {
                args.element = <span className="fleet-row fleet-row-actual" data-asset={asset.id} title={args.row.name}>
                  <span className="fleet-actual-label"><b>{unitName}</b><span className="fleet-lane fleet-lane-actual">Actual</span></span>
                </span>;
                return;
              }
              const count = visibleBookings.get(asset.id) ?? 0;
              const label = `${count} ${count === 1 ? "reservation" : "reservations"} in this period`;
              const lane = actualRow ? "actual" : "planned";
              args.element = <span className={`fleet-row fleet-row-${lane}`} data-asset={asset.id} title={args.row.name}>
                <span className="asset-label"><AssetIcon asset={asset} /><span><b>{unitName}</b>
                  <span className="fleet-asset-details">{asset.label && <span className="fleet-unit-code">{asset.id}</span>}
                    <span className={`fleet-lane fleet-lane-${lane}`}>{actualRow ? "Actual" : "Planned"}</span>
                  </span>
                </span></span>
                {!actualRow && !maintenanceOnly && <span className={`row-count ${count ? "" : "row-count-empty"}`} title={label} aria-label={label}>{count}</span>}
              </span>;
              return;
            }
            const group = groups.find(item => item.id === id);
            if (!group) return;
            const checkedOut = group.assets.filter(unit => stats.out.has(unit.id)).length;
            const expanded = !collapsed.includes(id);
            const units = group.assets.length === group.unitCount
              ? `${group.unitCount} ${group.unitCount === 1 ? "unit" : "units"}`
              : `${group.assets.length} of ${group.unitCount} units`;
            args.element = <div className="fleet-group-actions">
              <button type="button" className="fleet-group" aria-expanded={expanded} title={group.model.name}
                onClick={() => setGroupExpanded(id, !expanded)}>
                <ChevronRight className="fleet-group-chevron" size={14} aria-hidden="true" />
                <span className="fleet-group-label"><strong>{group.model.name}</strong><small>{units}</small></span>
                {!maintenanceOnly && <span className="group-count">{checkedOut} out</span>}
              </button>
              <button type="button" className="button icon-button find-model-slot" title="Find next available"
                aria-label={`Find next available for ${group.model.name}`} onClick={event => {
                  event.stopPropagation();
                  const position = scheduler.current?.getViewport().start;
                  const earliest = position ? timestamp(position) : viewport.start;
                  setFinder({ model: group.model, unitCount: group.unitCount, earliest: earliest > now ? earliest : now });
                }}><CalendarSearch size={16} aria-hidden="true" /></button>
            </div>;
          }}
          onBeforeTimeHeaderRender={args => {
            const time = timestamp(args.header.start);
            const date = day(time);
            const weekday = asCalendarDate(date).getUTCDay();
            if (!overview && args.header.level === 0) {
              const tone = date === today ? "header-today" : weekday % 6 === 0 ? "header-weekend" : "";
              args.header.cssClass = openingWindow(date, data.openingHours) ? tone : `${tone} closed-time-column`;
              return;
            }
            const shade = closedColumns.get(time);
            const dateClass = time === nowBucket ? "header-today" : weekday % 6 === 0 ? "header-weekend" : "";
            args.header.cssClass = shade === "closed" ? `${dateClass} closed-time-column` : dateClass;
            if (shade && shade !== "closed") args.header.areas = shade;
          }}
          onBeforeTimeHeaderDomAdd={args => {
            const time = timestamp(args.header.start);
            const date = day(time);
            if (!overview && args.header.level === 0) {
              const style = date === day(viewport.start) ? { paddingInlineStart: headingOffset + (atStart ? 42 : 10) } : undefined;
              args.element = <span className="time-day-heading" style={style}>{formatDate(date, { weekday: "short", month: "short", day: "numeric" })}</span>;
              return;
            }
            const shade = closedColumns.get(time);
            const hoursLabel = shade === "closed" ? overview ? "Closed all day" : "Outside opening hours"
              : shade ? "Partly outside opening hours" : undefined;
            const contents = <><span className="time-caption">{overview ? `${formatDate(date, { weekday: "short" })} ${Number(date.slice(8))}` : time.slice(11)}</span>
              {hoursLabel && <span className="sr-only">{hoursLabel}</span>}
              <ColumnCounts count={stats.columns.get(time)} /></>;
            const classes = `time-label ${overview ? "time-overview" : "time-hour"} ${time === nowBucket ? "time-today" : ""}`;
            args.element = overview
              ? <button type="button" className={classes} title={hoursLabel ? `${hoursLabel} · Open day at 30-minute zoom` : "Open day at 30-minute zoom"}
                onClick={() => goTo(dateTarget(date, "halfHour"), "halfHour")}>{contents}</button>
              : <span className={classes} title={hoursLabel}>{contents}</span>;
          }}
          onBeforeCellRender={args => {
            const time = timestamp(args.cell.start);
            const date = day(time);
            const weekday = asCalendarDate(date).getUTCDay();
            const id = String(args.cell.resource);
            const actualRow = id.startsWith(actualRowPrefix);
            const plannedRow = plannedIds.has(id);
            const groupRow = !actualRow && !plannedRow;
            const shade = groupRow ? undefined : closedColumns.get(time);
            args.cell.properties.cssClass = [
              date === today ? "grid-today" : "", weekday % 6 === 0 ? "grid-weekend" : "",
              time === nowBucket ? "grid-now" : "",
              shade === "closed" ? "closed-time-column" : "",
              actualRow ? "grid-actual" : "", groupRow ? "grid-group" : "",
              actualRow || (plannedRow && !actualIds.has(id)) ? "grid-tool-end" : "",
            ].join(" ");
            if (shade && shade !== "closed") args.cell.properties.areas = shade;
          }}
          onBeforeEventDomAdd={args => {
            const id = String(args.e.id());
            const label = labels.get(id);
            if (!label) return;
            args.element = <div className={`event-content${label.showContinuation ? " event-content-ongoing" : ""}`} role="button" tabIndex={0}
              aria-label={`${label.title}, ${label.kind === "planned" ? "planned reservation" : label.label}`}
              title={`${label.title} · ${label.label}${label.showContinuation ? " · Awaiting return" : ""}`}
              onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(id); } }}>
              <span className="event-mark">{label.kind === "maintenance" && <Wrench size={12} />}</span>
              <span className="event-title">{label.kind === "actual" ? label.label : label.title}</span>
              {label.kind === "planned" && <span className="event-time">{shortTime(timestamp(args.e.start()))}</span>}
            </div>;
          }}
          onTimeRangeSelect={args => {
            if (plannedIds.has(String(args.resource))) return;
            args.preventDefault();
            args.control.clearSelection();
          }}
          onTimeRangeSelected={args => {
            args.control.clearSelection();
            const resource = String(args.resource);
            if (plannedIds.has(resource)) onNew({ resource, ...timelineSelection(timestamp(args.start), timestamp(args.end), minutes) });
          }}
          onEventClick={args => { args.preventDefault(); open(String(args.e.id())); }}
          onEventMove={args => {
            args.preventDefault();
            const item = editableReservation(String(args.e.id()));
            const resource = String(args.newResource);
            if (!item) return;
            if (resource.startsWith(actualRowPrefix)) {
              onDropOnActual();
              return;
            }
            if (!plannedIds.has(resource)) return;
            const moved = shiftReservation(item.start, item.end, nearestMinute(args.newStart));
            if (moved.start !== item.start || resource !== item.resource) onMove(item, { resource, ...moved });
          }}
          onEventResize={args => {
            args.preventDefault();
            const item = editableReservation(String(args.e.id()));
            if (!item) return;
            const start = args.what === "start" ? nearestMinute(args.newStart) : item.start;
            const end = args.what === "end" ? nearestMinute(args.newEnd) : item.end;
            if (start !== item.start || end !== item.end) onMove(item, { resource: item.resource, start, end });
          }}
        />}
        {!resources.length && <div className="schedule-empty">{equipmentIds.size
          ? <EmptyState title="No matching activity">Choose another activity or date range.</EmptyState>
          : <EmptyState title="No matching equipment">Clear your search or choose a different category.</EmptyState>}</div>}
      </SchedulerFrame>
      {gridVisible && atStart && <button type="button" className="button button-outline icon-button schedule-edge schedule-edge-earlier"
        aria-label="Load earlier dates" title="Load earlier dates" onClick={() => { container.current?.focus(); goTo(viewport.start, zoom, -1); }}>
        <ChevronLeft size={17} />
      </button>}
      {gridVisible && atEnd && <button type="button" className="button button-outline icon-button schedule-edge schedule-edge-later"
        aria-label="Load later dates" title="Load later dates" onClick={() => { container.current?.focus(); goTo(viewport.start, zoom, 1); }}>
        <ChevronRight size={17} />
      </button>}
    </div>
    <footer className="timeline-footer">
      <div className="legend" aria-label="Schedule legend">
        {!maintenanceOnly && <><span><i className="key-reserved" /> Reserved</span><span><i className="key-active" /> On rent</span>
          <span><i className="key-overdue" /> Overdue</span><span><i className="key-returned" /> Returned</span></>}
        <span><i className="key-maintenance" /> Maintenance</span>
        <span><i className="key-closed-time" /> Outside opening hours</span>
      </div>
      {!maintenanceOnly && plannedIds.size > 0 && <div className="legend handover-legend" aria-label="Time header counts"><span><ArrowUpRight className="count-pickup" size={14} /> Planned pickups</span>
        <span><ArrowDownLeft className="count-return" size={14} /> Planned returns</span></div>}
      <span className="timeline-assets">{shownIds.size} of {units.length} units · {groups.length} {groups.length === 1 ? "model" : "models"}</span>
    </footer>
    {finder && <FindNextAvailable model={finder.model} unitCount={finder.unitCount} earliestStart={finder.earliest} find={findNextAvailable}
      onClose={() => setFinder(null)} onShow={showAvailablePeriod} onReserve={period => {
        showAvailablePeriod(period);
        onNew(period);
      }} />}
  </section>;
}
