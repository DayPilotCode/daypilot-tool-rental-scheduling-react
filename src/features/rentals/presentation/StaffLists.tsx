import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, ChevronDown, Pencil, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { dateTime } from "../domain/dates";
import { categories, equipmentModels, findUnit, unitLabel } from "../domain/fleet";
import { rentalBlocks, statusOf } from "../domain/rentals";
import type { RentalData, Status } from "../domain/rentals";
import { matchesBookingFilter } from "../application/reservationFilters";
import type { BookingFilter } from "../application/reservationFilters";
import { AssetIcon, EmptyState, StatusPill } from "./ui";

type Sort<Column> = { column: Column; direction: "ascending" | "descending" };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const dailyRate = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const compare = (a: string | number, b: string | number) =>
  typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));

function nextSort<Column>(current: Sort<Column> | null, column: Column): Sort<Column> {
  const direction = current?.column === column && current.direction === "ascending" ? "descending" : "ascending";
  return { column, direction };
}

function SortHeader<Column>({ column, sort, onSort, children, defaultOrder }: {
  column: Column; sort: Sort<Column> | null; onSort: (column: Column) => void; children: string; defaultOrder?: boolean;
}) {
  const direction = sort?.column === column ? sort.direction : undefined;
  const Icon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowUpDown;
  return <th scope="col" aria-sort={direction ?? (defaultOrder ? "other" : undefined)}>
    <button className="table-sort" type="button" onClick={() => onSort(column)}>{children}<Icon size={13} aria-hidden="true" /></button>
  </th>;
}

const reservationColumns = {
  customer: "Customer", equipment: "Equipment", start: "Planned pickup", pickedUp: "Actual pickup",
  end: "Planned return", returned: "Actual return", status: "Status",
};
type ReservationColumn = keyof typeof reservationColumns;
const reservationOptions: [BookingFilter, string][] = [["all", "All statuses"], ["Reserved", "Reserved"], ["active", "On rent"],
  ["overdue", "Overdue"], ["pickups", "Pickups today"], ["returns", "Returns today"], ["Returned", "Returned"], ["Cancelled", "Cancelled"]];

function ActualTime({ timestamp }: { timestamp: string | null }) {
  return <td className="table-actual-time">{timestamp
    ? <time dateTime={timestamp}>{dateTime(timestamp)}</time>
    : <><span aria-hidden="true">—</span><span className="sr-only">No time recorded</span></>}
  </td>;
}

export function ReservationsList({ data, now, filter, setFilter, open }: {
  data: RentalData; now: string; filter: BookingFilter; setFilter: (filter: BookingFilter) => void; open: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort<ReservationColumn> | null>(null);
  const search = query.trim().toLowerCase();
  const filtered = data.reservations.filter(item => matchesBookingFilter(item, filter, now)).map(item => {
    const unit = findUnit(data.inventory, item.resource);
    const status = statusOf(item, now);
    const handover = item.pickedUp ? item.end : item.start;
    const priority = status === "Overdue" ? 0 : status === "Returned" || status === "Cancelled" ? 3 : handover < now ? 2 : 1;
    return { item, unit, status, handover, priority, columns: {
      customer: item.customer, equipment: `${unit?.name ?? ""} ${item.resource}`, start: item.start, end: item.end,
      pickedUp: item.pickedUp, returned: item.returned, status,
    } };
  }).filter(({ item, unit, columns }) =>
    `${item.id} ${item.customer} ${columns.equipment} ${unit?.label ?? ""}`.toLowerCase().includes(search)
  ).sort((a, b) => {
    if (sort) {
      const left = a.columns[sort.column];
      const right = b.columns[sort.column];
      if (left === null || right === null) {
        if (left !== right) return left === null ? 1 : -1;
      } else {
        const result = compare(left, right);
        if (result) return sort.direction === "ascending" ? result : -result;
      }
    }
    return a.priority - b.priority
      || (a.priority < 2 ? compare(a.handover, b.handover) : compare(b.item.returned ?? b.handover, a.item.returned ?? a.handover))
      || compare(a.item.id, b.item.id);
  });
  return <section className="panel list-panel" aria-label="Reservations">
    <div className="list-toolbar">
      <label className="search-control"><Search size={16} /><input type="search" aria-label="Search reservations"
        placeholder="Search reservations…" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="select-control"><select aria-label="Reservation status" value={filter} onChange={event => {
        const option = reservationOptions.find(([value]) => value === event.target.value);
        if (option) setFilter(option[0]);
      }}>{reservationOptions.map(([value, name]) => <option value={value} key={value}>{name}</option>)}</select><ChevronDown size={14} /></label>
      {sort && <button className="button button-quiet" onClick={() => setSort(null)}>Reset sort</button>}
      <span>{filtered.length} {filtered.length === 1 ? "reservation" : "reservations"}</span>
    </div>
    {filtered.length ? <div className="table-scroll"><table>
      <thead><tr>{(Object.keys(reservationColumns) as ReservationColumn[]).map(column =>
        <SortHeader key={column} column={column} sort={sort} defaultOrder={!sort && column === "status"}
          onSort={column => setSort(nextSort(sort, column))}>{reservationColumns[column]}</SortHeader>
      )}<th><span className="sr-only">Details</span></th></tr></thead>
      <tbody>{filtered.map(({ item, unit, status }) => <tr key={item.id}>
        <td><button className="table-link" onClick={() => open(item.id)}>{item.customer}</button><small>{item.id} · {item.source}</small></td>
        <td>{unit?.name}<small>{unit ? unitLabel(unit) : item.resource}{unit?.retired && " · Removed"}</small></td>
        <td>{dateTime(item.start)}</td><ActualTime timestamp={item.pickedUp} />
        <td>{dateTime(item.end)}</td><ActualTime timestamp={item.returned} />
        <td><StatusPill status={status} /></td>
        <td><button className="button icon-button" aria-label={`Open ${item.customer} reservation`} onClick={() => open(item.id)}><ArrowUpRight size={17} /></button></td>
      </tr>)}</tbody>
    </table></div> : <EmptyState title="No reservations found">Try a different search or status.</EmptyState>}
  </section>;
}

const equipmentColumns = { name: "Model", unit: "Unit", category: "Category", status: "Current availability", rate: "Daily rate" };
type EquipmentColumn = keyof typeof equipmentColumns;

export function EquipmentList({ data, now, open, edit, remove }: {
  data: RentalData; now: string; open: (id: string) => void; edit: (id: string) => void; remove: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<Sort<EquipmentColumn>>({ column: "name", direction: "ascending" });
  const units = equipmentModels(data.inventory).flatMap(group => group.units);
  const search = query.trim().toLowerCase();
  const filtered = units.filter(unit => (!category || category === unit.category)
    && `${unit.name} ${unitLabel(unit)} ${unit.category}`.toLowerCase().includes(search)).map(unit => {
    const active = data.reservations.find(item => item.resource === unit.id && item.pickedUp && !item.returned && !item.cancelled);
    const maintenance = data.maintenance.some(item => item.resource === unit.id && item.start <= now && now < item.end);
    const held = [...rentalBlocks(data, unit.id, now)].some(block => block.start <= now && now < block.end);
    const status: Status | "In maintenance" | "Available" =
      active ? statusOf(active, now) : maintenance ? "In maintenance" : held ? "Reserved" : "Available";
    return { unit, status, columns: { name: unit.name, unit: unit.id, category: unit.category, status, rate: unit.rate } };
  }).sort((a, b) => {
    const result = compare(a.columns[sort.column], b.columns[sort.column]);
    return (sort.direction === "ascending" ? result : -result)
      || compare(a.unit.name, b.unit.name) || compare(a.unit.category, b.unit.category) || compare(a.unit.id, b.unit.id);
  });
  return <section className="panel list-panel" aria-label="Equipment inventory">
    <div className="list-toolbar">
      <label className="search-control"><Search size={16} /><input type="search" aria-label="Search equipment"
        placeholder="Search model or unit…" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="select-control"><select aria-label="Equipment category" value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">All categories</option>{categories.map(value => <option key={value}>{value}</option>)}
      </select><ChevronDown size={14} /></label>
      <span>{filtered.length} {filtered.length === 1 ? "unit" : "units"}</span>
    </div>
    {filtered.length ? <div className="table-scroll"><table>
      <thead><tr>{(Object.keys(equipmentColumns) as EquipmentColumn[]).map(column =>
        <SortHeader key={column} column={column} sort={sort} onSort={column => setSort(nextSort(sort, column))}>{equipmentColumns[column]}</SortHeader>
      )}<th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{filtered.map(({ unit, status }) => <tr key={unit.id}>
        <td><span className="table-model"><AssetIcon asset={unit} />{unit.name}</span></td>
        <td><button className="table-link" onClick={() => edit(unit.id)}>{unit.id}</button>{unit.label && <small>{unit.label}</small>}</td>
        <td>{unit.category}</td>
        <td>{status === "Available" || status === "In maintenance" ?
          <span className={`status-pill status-${status === "Available" ? "active" : "maintenance"}`}><i />{status}</span>
          : <StatusPill status={status} />}</td>
        <td>{dailyRate.format(unit.rate)}</td>
        <td><div className="table-actions">
          <button className="button icon-button" title="View schedule" aria-label={`View schedule for ${unit.id}`} onClick={() => open(unit.id)}><ArrowUpRight size={16} /></button>
          <button className="button icon-button" title="Edit equipment" aria-label={`Edit ${unit.id}`} onClick={() => edit(unit.id)}><Pencil size={15} /></button>
          <button className="button icon-button" title="Remove equipment" aria-label={`Remove ${unit.id}`} onClick={() => remove(unit.id)}><Trash2 size={15} /></button>
        </div></td>
      </tr>)}</tbody>
    </table></div> : <EmptyState title="No equipment found">{units.length ? "Try a different search or category." : "Add equipment to build your rental fleet."}</EmptyState>}
  </section>;
}
