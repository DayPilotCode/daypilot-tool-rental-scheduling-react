import { ArrowDown, ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { dateTime } from "../domain/dates";
import type { BookingConfirmation, PublicRentalService } from "../application/rentalService";
import { useRentalQuery } from "../application/useRentalQuery";
import { appName, AssetIcon, Brand, Drawer } from "./ui";
import hero from "../../../assets/workshop.webp";

const PublicRentalDates = lazy(() => import("./PublicRentalDates"));

export function PublicBooking({ service, now }: { service: PublicRentalService; now: string }) {
  const [category, setCategory] = useState("");
  const [modelId, setModelId] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<BookingConfirmation | null>(null);
  const loadCatalog = useCallback(() => service.loadCatalog(), [service]);
  const catalog = useRentalQuery(loadCatalog);
  const refreshCatalog = catalog.refresh;
  useEffect(() => service.subscribe(refreshCatalog), [service, refreshCatalog]);
  const model = catalog.data?.models.find(item => item.id === modelId);
  const models = catalog.data?.models.filter(item => !category || item.category === category) ?? [];

  function backToEquipment() {
    setModelId(null);
    const previous = modelId;
    requestAnimationFrame(() => {
      const button = previous && document.getElementById(`choose-${previous}`);
      if (button) button.focus();
    });
  }

  return <div className="public-page">
    <header className="public-header"><div className="public-wrap"><a href="#/book" aria-label={`${appName} booking home`} onClick={() => {
      setModelId(null);
      window.scrollTo(0, 0);
    }}><Brand /></a>
      <a className="button button-outline" href="#/schedule"><ArrowLeft size={16} /> Staff workspace</a></div></header>
    <main className="public-wrap">
      {model ? <Suspense fallback={<div className="panel empty" role="status">Loading rental calendar…</div>}>
        <PublicRentalDates key={model.id} model={model} service={service} now={now} onBack={backToEquipment} onConfirm={reservation => {
          setModelId(null);
          setConfirmed(reservation);
        }} />
      </Suspense> : <>
        <section className="public-hero">
          <div className="public-hero-copy"><h1>Find the right tool.<br /><span>Book it by the day.</span></h1>
            <p>Choose your equipment, then check the calendar for pickup and return dates.</p>
            <button type="button" className="button button-primary" onClick={() => {
              document.getElementById("rental-equipment")?.scrollIntoView();
              document.getElementById("rental-equipment-heading")?.focus({ preventScroll: true });
            }}>Browse equipment <ArrowDown size={16} /></button>
          </div>
          <img src={hero} alt="Professional power tools arranged in a rental workshop" />
        </section>
        <section id="rental-equipment" className="public-catalog" aria-labelledby="rental-equipment-heading">
          <div className="catalog-heading"><div><h2 id="rental-equipment-heading" tabIndex={-1}>Rental equipment</h2><p>Select a tool to see its available dates.</p></div>
            <label className="select-control"><select aria-label="Filter equipment category" value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{catalog.data?.categories.map(value => <option key={value}>{value}</option>)}</select><ChevronDown size={15} /></label>
          </div>
          {catalog.loading && <p role="status">Loading equipment…</p>}
          {catalog.failed && <div className="inline-actions">
            <p role="alert">Couldn’t load the equipment catalog.</p>
            <button type="button" className="button button-outline" onClick={catalog.refresh}>Try again</button>
          </div>}
          {catalog.data && !models.length && <p>No equipment is available in this category.</p>}
          <div className="catalog-grid">{models.map(model =>
            <article className="catalog-card panel" key={model.id}>
              <AssetIcon asset={model} />
              <span className="catalog-category">{model.category}</span><h3>{model.name}</h3><p>{model.description}</p>
              <div className="catalog-card-footer"><span><strong>${model.rate}</strong> / day</span>
                <button id={`choose-${model.id}`} type="button" className="button button-outline" aria-label={`Choose dates for ${model.name}`} onClick={() => {
                  setModelId(model.id);
                  window.scrollTo(0, 0);
                }}>Choose dates <ArrowRight size={15} /></button></div>
            </article>
          )}</div>
        </section>
      </>}
      <footer className="public-footer"><span>{appName}</span><span>Reservations are saved in this browser.</span></footer>
    </main>
    {confirmed && <Drawer title="Reservation confirmed" subtitle={confirmed.id} close={() => setConfirmed(null)}>
      <div className="drawer-body form-stack">
        <span className="confirmation-icon"><Check size={26} /></span>
        <p><strong>{confirmed.equipmentName}</strong> is reserved for {confirmed.customer}.</p>
        <section className="detail-period"><dl><div><dt>Pickup</dt><dd>{dateTime(confirmed.start)}</dd></div><div><dt>Return</dt><dd>{dateTime(confirmed.end)}</dd></div></dl></section>
        <button className="button button-primary" onClick={() => setConfirmed(null)}>Continue browsing</button>
      </div>
    </Drawer>}
  </div>;
}
