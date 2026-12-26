import { useEffect, useRef, useState } from 'react';
import { directionsUrl, stations, type Station } from './stationData';
import type { mountStationOrbit } from './stationOrbit';
import './station-locations.css';

const filters = ['All', 'Andhra Pradesh', 'Telangana'] as const;
const media = (file: string) => `${import.meta.env.BASE_URL}media/station-world/${file}`;
const missing = 'To be added';

function connectorSummary(station: Station) {
  const types = new Map<string, number>();
  for (const connector of station.connectors) types.set(connector.type, (types.get(connector.type) ?? 0) + 1);
  return Array.from(types, ([type, count]) => `${count} × ${type}`).join(', ') || missing;
}

function StationDetails({ station, appUrl }: { station: Station; appUrl: string }) {
  const open = station.status === 'Open';
  const map = open ? directionsUrl(station) : null;
  const power = open
    ? [...new Set(station.connectors.map(({ maxKw }) =>
      maxKw === null ? missing : `Up to ${maxKw} kW per connector`))].join(', ') || missing
    : station.chargerPowerKw === null ? missing : `${station.chargerPowerKw} kW`;
  return (
    <>
      <p className="station-status" data-status={station.status}>{station.status}</p>
      <h3 id="station-details-title">{station.name}</h3>
      {open && station.photo && <img className="station-dialog-photo" src={media(station.photo)} alt={`Charging station at ${station.name}`} width={960} height={540} />}
      <dl className="station-panel-details">
        <div><dt>Address</dt><dd>{station.address || missing}</dd></div>
        {open && <div><dt>Connectors</dt><dd>{connectorSummary(station)}</dd></div>}
        <div><dt>Power</dt><dd>{power}</dd></div>
        {open && <>
          <div><dt>Price</dt><dd>{station.price ?? missing}</dd></div>
          <div><dt>Hours</dt><dd>{station.hours ?? missing}</dd></div>
          <div><dt>Access</dt><dd>{station.access ?? missing}</dd></div>
        </>}
      </dl>
      {station.note && <p className="station-panel-note">{station.note}</p>}
      {open && <div className="station-panel-actions">
        {map && <a href={map} aria-label={`Directions to ${station.name}`}>Directions <span aria-hidden="true">↗</span></a>}
        <a href={appUrl}>Open KVolt app <span aria-hidden="true">↗</span></a>
      </div>}
    </>
  );
}

export function StationLocations({ appUrl }: { appUrl: string }) {
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [paused, setPaused] = useState(false);
  const [enhanced, setEnhanced] = useState(false);
  const [selected, setSelected] = useState<Station | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const orbit = useRef<ReturnType<typeof mountStationOrbit> | null>(null);
  const pausedRef = useRef(false);
  const locations = stations.filter((station) => filter === 'All' || station.state === filter);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    setEnhanced(false);
    let cancelled = false;
    const start = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      start.disconnect();
      void import('./stationOrbit').then(({ mountStationOrbit }) => {
        if (cancelled) return;
        orbit.current = mountStationOrbit(stage, canvas, () => {
          orbit.current?.dispose();
          orbit.current = null;
          setEnhanced(false);
        });
        orbit.current.pause(pausedRef.current);
        setEnhanced(true);
      }).catch(() => {
        if (!cancelled) setEnhanced(false);
      });
    }, { rootMargin:'160px' });
    start.observe(stage);
    return () => {
      cancelled = true;
      start.disconnect();
      orbit.current?.dispose();
      orbit.current = null;
    };
  }, [filter]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (selected && dialog && !dialog.open) dialog.showModal();
  }, [selected]);

  function select(station: Station, index: number, opener: HTMLButtonElement) {
    openerRef.current = opener;
    if (orbit.current) {
      orbit.current.lock(true);
      orbit.current.go(index, () => setSelected(station));
    } else setSelected(station);
  }

  function close() {
    setSelected(null);
    orbit.current?.lock(false);
    openerRef.current?.focus({ preventScroll:true });
  }

  function togglePause() {
    const next = !pausedRef.current;
    pausedRef.current = next;
    orbit.current?.pause(next);
    setPaused(next);
  }

  return (
    <section id="station-locations" className="station-locations" aria-labelledby="locations-title">
      <div className="shell">
        <div className="station-carousel-header">
          <div>
            <p className="world-kicker">Andhra Pradesh and Telangana</p>
            <h2 id="locations-title">Charging stations</h2>
            <p className="station-region-note">Hyderabad is coming soon.</p>
          </div>
          <div className="station-filters" role="group" aria-label="Filter stations by state">
            {filters.map((name) => <button type="button" key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>)}
          </div>
        </div>
        <div className="station-orbit" ref={stageRef} aria-label="Station carousel">
          <canvas key={filter} ref={canvasRef} aria-hidden="true" />
          <ul key={`${filter}-list`} className="station-orbit-list">
            {locations.map((station, index) => (
              <li key={station.slug}>
                <button type="button" className="station-orbit-card" data-orbit-card data-status={station.status} aria-haspopup="dialog"
                  onClick={(event) => select(station, index, event.currentTarget)}>
                  {station.photo && <img src={media(station.photo)} alt="" width={960} height={540} draggable={false} />}
                  <span className="station-status" data-status={station.status}>{station.status}</span>
                  <span className="station-card-copy"><strong>{station.name}</strong><span>{station.city === station.name ? station.state : station.city}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {enhanced && <div className="station-carousel-controls" role="group" aria-label="Station carousel controls">
          <button type="button" aria-label="Previous station" onClick={() => orbit.current?.step(-1)}>←</button>
          <button className="station-pause" type="button" onClick={togglePause} aria-pressed={paused}>Pause motion</button>
          <button type="button" aria-label="Next station" onClick={() => orbit.current?.step(1)}>→</button>
        </div>}
      </div>
      <dialog className="station-dialog" ref={dialogRef} aria-labelledby="station-details-title" onClose={close}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="station-dialog-inner">
          <button type="button" className="station-dialog-close" aria-label="Close station details" autoFocus onClick={() => dialogRef.current?.close()}>×</button>
          {selected && <StationDetails station={selected} appUrl={appUrl} />}
        </div>
      </dialog>
    </section>
  );
}
