import { AlertCircle, ArrowRight, ArrowUpRight, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, Database, LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus, Settings, Wrench, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { addDays, addHours, at, dateTime, day, nextPickup } from "../features/rentals/domain/dates";
import { demoInventory, findUnit } from "../features/rentals/domain/fleet";
import type { EquipmentCommand } from "../features/rentals/domain/equipment";
import type { MaintenanceInput, RentalPeriod, Reservation } from "../features/rentals/domain/rentals";
import type { RentalService } from "../features/rentals/application/rentalService";
import type { BookingFilter } from "../features/rentals/application/reservationFilters";
import { useRentals } from "../features/rentals/application/useRentals";
import { PublicBooking } from "../features/rentals/presentation/PublicBooking";
import { ModelEditor, RemoveEquipment, UnitEditor } from "../features/rentals/presentation/EquipmentForm";
import { MaintenanceForm } from "../features/rentals/presentation/MaintenanceForm";
import { ReservationDetails, ReservationForm } from "../features/rentals/presentation/ReservationForm";
import { EquipmentList, ReservationsList } from "../features/rentals/presentation/StaffLists";
import { StaffSettings } from "../features/rentals/presentation/StaffSettings";
import { defaultTimeline } from "../features/rentals/application/timelineView";
import { appName, AssetLabel, Brand, Drawer } from "../features/rentals/presentation/ui";

const Timeline = lazy(() => import("../features/rentals/presentation/Timeline"));
const narrowSidebarQuery = "(max-width: 755px)";

const tabs = [
  { id: "schedule", label: "Schedule", icon: CalendarDays },
  { id: "reservations", label: "Reservations", icon: ClipboardList },
  { id: "equipment", label: "Equipment", icon: LayoutGrid },
] as const;
type Page = "book" | "settings" | typeof tabs[number]["id"];
type Panel = { kind: "new"; initial: RentalPeriod } | { kind: "new-maintenance"; initial: MaintenanceInput }
  | { kind: "details" | "edit" | "maintenance" | "edit-unit" | "remove-unit" | "edit-model"; id: string }
  | { kind: "reset" | "add-unit" };

function readPage(): Page {
  const path = location.hash.slice(2);
  if (path === "book" || path === "reservations" || path === "equipment" || path === "settings") return path;
  return "schedule";
}

export default function App({ rentalService }: { rentalService: RentalService }) {
  const [page, setPage] = useState(readPage);
  const workspace = useRentals(rentalService.staff, page !== "book");
  const [bookmark, setBookmark] = useState(() => defaultTimeline(workspace.now));
  const [bookingFilter, setBookingFilter] = useState<BookingFilter>("all");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null);
  const [resetError, setResetError] = useState("");
  const [resetting, setResetting] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [narrowSidebar, setNarrowSidebar] = useState(() => matchMedia(narrowSidebarQuery).matches);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const sidebarToggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const media = matchMedia(narrowSidebarQuery);
    function resize() {
      setNarrowSidebar(media.matches);
      setMobileSidebarOpen(false);
    }
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);

  useEffect(() => {
    function route() {
      setPage(readPage());
      setPanel(null);
      setMobileSidebarOpen(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", route);
    return () => window.removeEventListener("hashchange", route);
  }, []);

  useEffect(() => {
    const title = page === "book" ? "Book equipment" : page === "settings" ? "Settings" : tabs.find(tab => tab.id === page)?.label;
    document.title = `${title} · ${appName}`;
  }, [page]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  if (page === "book") return <PublicBooking service={rentalService.publicBooking} now={workspace.now} />;
  if (!workspace.data) return <main className="empty">
    {workspace.failed ? <>
      <p role="alert">Couldn’t load the rental workspace.</p>
      <button type="button" className="button button-outline" onClick={workspace.refresh}>Try again</button>
    </> : <p role="status">Loading rental workspace…</p>}
  </main>;
  const store = { ...workspace, data: workspace.data };

  const notice = (message: string, error = false) => setToast({ message, error });
  const close = () => setPanel(null);
  const open = (id: string) => setPanel({ kind: "details", id });
  function add(initial?: RentalPeriod) {
    const start = nextPickup(store.now);
    setPanel({ kind: "new", initial: initial ?? { resource: "", start, end: addDays(start, 1) } });
  }
  function blockTime() {
    const date = day(bookmark.visibleStart);
    const start = date === day(store.now) ? store.now : at(date, "09:00");
    setPanel({ kind: "new-maintenance", initial: { resource: "", start, end: addHours(start, 1), title: "" } });
  }
  async function move(item: Reservation, period: RentalPeriod) {
    const result = await store.dispatch({ type: "reschedule", id: item.id, input: period, expectedPeriod: item });
    if ("error" in result) notice(result.error ?? "Couldn’t update the reservation.", true);
    else notice("Reservation rescheduled.");
  }

  const isSchedule = page === "schedule";
  const sidebarExpanded = narrowSidebar ? mobileSidebarOpen : !sidebarCollapsed;
  const sidebarOverlay = narrowSidebar && mobileSidebarOpen;
  const sidebarToggleLabel = sidebarExpanded ? "Collapse sidebar" : "Expand sidebar";
  const SidebarToggleIcon = sidebarExpanded ? PanelLeftClose : PanelLeftOpen;
  const title = page === "settings" ? "Settings" : page === "equipment" ? "Equipment" : "Reservations";
  const subtitle = page === "equipment" ? "Manage the units in each rental model and check their availability."
    : page === "reservations" ? "Review bookings and record equipment handovers." : "";
  const selected = panel && (panel.kind === "details" || panel.kind === "edit")
    ? store.data.reservations.find(item => item.id === panel.id) : undefined;
  const maintenance = panel?.kind === "maintenance" ? store.data.maintenance.find(item => item.id === panel.id) : undefined;
  const maintenanceAsset = maintenance ? findUnit(store.data.inventory, maintenance.resource) : undefined;
  const selectedUnit = panel && (panel.kind === "edit-unit" || panel.kind === "remove-unit")
    ? findUnit(store.data.inventory, panel.id) : undefined;
  const selectedModel = panel?.kind === "edit-model"
    ? (store.data.inventory ?? demoInventory).find(group => group.model.id === panel.id) : undefined;
  async function saveEquipment(command: EquipmentCommand) {
    const error = await store.saveEquipment(command);
    if (error) return error;
    close();
    const messages = { "add-unit": "Equipment added.", "edit-unit": "Equipment updated.", "edit-model": "Model updated.", "remove-unit": "Equipment removed." };
    notice(messages[command.type]);
    return null;
  }
  const openDemo = () => {
    setMobileSidebarOpen(false);
    setResetError("");
    setPanel({ kind: "reset" });
  };
  function closeSidebarOverlay() {
    setMobileSidebarOpen(false);
    sidebarToggle.current?.focus();
  }

  const newReservation = <button className="button button-primary new-button" onClick={() => add()}><Plus size={19} /> New reservation</button>;
  const scheduleActions = isSchedule && <div className="schedule-actions">
    <button type="button" className="button button-outline block-time-button" onClick={blockTime} aria-label="Block time" title="Block time">
      <Wrench size={16} /><span>Block time</span>
    </button>
    {newReservation}
  </div>;

  return <div className={isSchedule ? "workspace workspace-schedule" : "workspace"} data-sidebar-collapsed={!sidebarExpanded}>
    {sidebarOverlay && <div className="sidebar-backdrop" aria-hidden="true" onClick={closeSidebarOverlay} />}
    <aside className="sidebar" onKeyDown={event => {
      if (sidebarOverlay && event.key === "Escape") closeSidebarOverlay();
    }}>
      <div className="sidebar-top">
        <a className="sidebar-brand" href="#/schedule" aria-label={`${appName} schedule`} title={`${appName} schedule`}
          onClick={() => setMobileSidebarOpen(false)}><Brand /></a>
        <button type="button" className="sidebar-toggle" ref={sidebarToggle} aria-label={sidebarToggleLabel} title={sidebarToggleLabel}
          aria-expanded={sidebarExpanded} aria-controls="sidebar-navigation" onClick={() => {
            if (narrowSidebar) setMobileSidebarOpen(open => !open);
            else setSidebarCollapsed(collapsed => !collapsed);
          }}><SidebarToggleIcon size={19} strokeWidth={1.8} /></button>
      </div>
      <nav className="sidebar-nav" id="sidebar-navigation" aria-label="Workspace">
        {tabs.map(({ id, icon: Icon, label }) => <a key={id} href={`#/${id}`} aria-current={page === id ? "page" : undefined} aria-label={label} title={label}
          onClick={() => {
            setMobileSidebarOpen(false);
            if (id === "reservations") setBookingFilter("all");
          }}>
          <Icon size={19} strokeWidth={1.8} /><span>{label}</span>
        </a>)}
        <hr className="sidebar-divider" />
        <a className="sidebar-public" href="#/book" aria-label="Public Booking" title="Public Booking">
          <span>Public Booking</span><ArrowUpRight size={19} strokeWidth={1.8} aria-hidden="true" />
        </a>
      </nav>
      <div className="sidebar-bottom">
        <a className="sidebar-settings" href="#/settings" aria-current={page === "settings" ? "page" : undefined} aria-label="Settings" title="Settings"
          onClick={() => setMobileSidebarOpen(false)}><Settings size={18} strokeWidth={1.8} /><span>Settings</span></a>
        <button type="button" className="demo-button" aria-label="Demo data" title="Demo data" onClick={openDemo}>
          <Database size={18} strokeWidth={1.8} /><span>Demo data</span>
        </button>
      </div>
    </aside>
    {isSchedule ? <main className="schedule-main" inert={sidebarOverlay}>
      <h1 className="sr-only">Rental schedule</h1>
      <Suspense fallback={<div className="empty" role="status">Loading fleet timeline…</div>}>
        <Timeline data={store.data} now={store.now} bookmark={bookmark} setBookmark={setBookmark} actions={scheduleActions}
          findNextAvailable={(modelId, request) => rentalService.staff.findNextAvailable(modelId, request)}
          onNew={add} onOpen={open} onMaintenance={id => setPanel({ kind: "maintenance", id })} onMove={move}
          onDropOnActual={() => notice("Drop the reservation on a Planned row.", true)} />
      </Suspense>
    </main> :
      <div className="staff" inert={sidebarOverlay}>
        <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{title}</strong></div></header>
        <main className="staff-main">
          <header className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
            {page === "reservations" && newReservation}
            {page === "equipment" && <button className="button button-primary new-button" onClick={() => setPanel({ kind: "add-unit" })}>
              <Plus size={19} /> Add equipment
            </button>}
          </header>
          {page === "settings" && <StaffSettings store={store} />}
          {page === "reservations" && <ReservationsList data={store.data} now={store.now} filter={bookingFilter} setFilter={setBookingFilter} open={open} />}
          {page === "equipment" && <EquipmentList data={store.data} now={store.now}
            edit={id => setPanel({ kind: "edit-unit", id })} remove={id => setPanel({ kind: "remove-unit", id })} open={id => {
            setBookmark({ ...defaultTimeline(store.now), query: id });
            location.hash = "/schedule";
          }} />}
        </main>
      </div>
    }
    {panel?.kind === "new" && <Drawer key="new" title="New reservation" subtitle="Schedule equipment pickup and return." close={close}>
      <ReservationForm initial={{ ...panel.initial, customer: "", note: "" }} data={store.data} now={store.now} onClose={close} onSave={async input => {
        const result = await store.dispatch({ type: "reserve", input });
        if (!("reservation" in result)) return "error" in result ? result.error : null;
        open(result.reservation.id);
        notice("Reservation created.");
        return null;
      }} />
    </Drawer>}
    {panel?.kind === "new-maintenance" && <Drawer key="new-maintenance" title="Block time" subtitle="Make this equipment unavailable for booking." close={close}>
      <MaintenanceForm initial={panel.initial} inventory={store.data.inventory} onClose={close} onSave={async input => {
        const result = await store.dispatch({ type: "block-time", input });
        if (!("maintenance" in result)) return "error" in result ? result.error : null;
        setPanel({ kind: "maintenance", id: result.maintenance.id });
        notice("Time blocked.");
        return null;
      }} />
    </Drawer>}
    {panel?.kind === "edit" && selected && <Drawer key="edit" title="Edit reservation" subtitle={selected.id} close={close}>
      <ReservationForm initial={selected} data={store.data} now={store.now} onClose={() => open(selected.id)} onSave={async input => {
        const result = await store.dispatch({ type: "reschedule", id: selected.id, input });
        if ("error" in result) return result.error ?? null;
        open(selected.id);
        notice("Reservation updated.");
        return null;
      }} />
    </Drawer>}
    {panel?.kind === "details" && selected && <ReservationDetails key={selected.id} reservation={selected} store={store} close={close}
      edit={() => setPanel({ kind: "edit", id: selected.id })} notify={notice} />}
    {(panel?.kind === "add-unit" || (panel?.kind === "edit-unit" && selectedUnit && !selectedUnit.retired)) &&
      <UnitEditor key={selectedUnit?.id ?? "new-unit"} data={store.data} unit={selectedUnit} onSave={saveEquipment} close={close}
        onEditModel={id => setPanel({ kind: "edit-model", id })} />}
    {selectedModel && <ModelEditor key={selectedModel.model.id} model={selectedModel.model}
      count={selectedModel.units.filter(unit => !unit.retired).length} onSave={saveEquipment} close={close} />}
    {panel?.kind === "remove-unit" && selectedUnit && !selectedUnit.retired && <RemoveEquipment key={selectedUnit.id}
      data={store.data} unit={selectedUnit} now={store.now} onSave={saveEquipment} close={close} />}
    {maintenance && <Drawer key={maintenance.id} title={maintenance.title} subtitle="Scheduled maintenance" close={close}><div className="drawer-body form-stack">
      {maintenanceAsset && <div className="detail-asset"><AssetLabel asset={maintenanceAsset} /></div>}
      <section className="detail-period"><h3><Wrench size={17} /> Equipment unavailable</h3><dl><div><dt>Starts</dt><dd>{dateTime(maintenance.start)}</dd></div><div><dt>Ends</dt><dd>{dateTime(maintenance.end)}</dd></div></dl></section>
    </div></Drawer>}
    {panel?.kind === "reset" && <Drawer title="Demo data" subtitle="Manage the copy saved in this browser." close={close}><div className="drawer-body form-stack">
      <p>Resetting replaces this browser’s reservations, handovers, and maintenance blocks with the sample schedule.</p>
      {resetError && <p className="form-error" role="alert">{resetError}</p>}
      <div className="inline-actions"><button className="button button-outline" onClick={close}>Keep data</button>
        <button className="button button-danger" disabled={resetting} onClick={async () => {
          setResetting(true);
          const error = await store.reset();
          setResetting(false);
          if (error) { setResetError(error); return; }
          setBookmark(defaultTimeline(store.now));
          close();
          notice("Sample data restored.");
        }}>Reset sample data <ArrowRight size={16} /></button></div>
    </div></Drawer>}
    {!toast && workspace.failed && <div className="toast toast-error" role="alert">
      <AlertCircle size={19} /><span>Couldn’t refresh the rental workspace.</span>
      <button type="button" className="button button-outline" onClick={workspace.refresh}>Try again</button>
    </div>}
    {toast && <div className={`toast ${toast.error ? "toast-error" : ""}`} role={toast.error ? "alert" : "status"}>
      {toast.error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}<span>{toast.message}</span>
      <button className="button icon-button" aria-label="Dismiss message" onClick={() => setToast(null)}><X size={16} /></button>
    </div>}
  </div>;
}
