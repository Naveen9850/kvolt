import { useEffect, useRef, useState, type RefObject } from 'react';
import './station-world/world.css';

const chapters = [
  {label: 'At the bay', title: 'Connect.', body: 'Find a KVolt station in the app. Pull into a charging bay, then follow the charger instructions to plug in.'},
  {label: 'In the app', title: 'Recharge.', body: 'Select your connector and start a session in the KVolt app. Follow your charge from the active session.'},
  {label: 'Back on the road', title: 'Drive Ahead.', body: 'When your session is complete, disconnect and plan your next stop on the KVolt network.'},
] as const;

function RechargePhone({ appUrl }: { appUrl: string }) {
  const [mode, setMode] = useState<'units' | 'hours'>('units');
  return (
    <aside className="recharge-phone" data-recharge-phone inert aria-label="KVolt app preview">
      <div className="phone-screen">
        <div className="phone-top"><strong>KVolt</strong><span>App preview</span></div>
        <div className="phone-content">
          <h3>Connector details</h3>
          <p>Select how you want to charge in the app.</p>
          <div className="phone-connector"><span className="connector-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-6 6m0 0v4m0-4a6 6 0 0 1-6-6V8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg></span><div><strong>Connector 1</strong><span>DC charging example</span></div></div>
          <div className="phone-modes" role="group" aria-label="Charge by">
            <button type="button" aria-pressed={mode === 'units'} onClick={() => setMode('units')}>Units</button>
            <button type="button" aria-pressed={mode === 'hours'} onClick={() => setMode('hours')}>Hours</button>
          </div>
          <p className="phone-hint">{mode === 'units' ? 'Set energy in kWh in the app.' : 'Set a charging duration in the app.'}</p>
          <a className="phone-start" href={appUrl}>Start in the app <span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </aside>
  );
}

export function StationWorld({ storyRef, appUrl }: { storyRef: RefObject<HTMLDivElement | null>; appUrl: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    const story = storyRef.current;
    const stage = element?.closest<HTMLElement>('.hero');
    if (!element || !story || !stage) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
    let timer: number;
    let controller: AbortController | undefined;

    function configure() {
      clearTimeout(timer);
      controller?.abort();
      if (motion.matches || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) return;
      const attempt = new AbortController();
      controller = attempt;
      timer = window.setTimeout(() => {
        void import('./station-world/createStationWorld').then(({createStationWorld}) => {
          if (!attempt.signal.aborted) return createStationWorld(element!,stage!,story!,attempt.signal);
        }).catch(() => {
          if (!attempt.signal.aborted) delete story!.dataset.world;
        });
      }, 450);
    }
    configure();
    motion.addEventListener('change',configure);
    return () => {
      clearTimeout(timer);
      controller?.abort();
      motion.removeEventListener('change',configure);
    };
  },[storyRef]);
  return (
    <>
      <canvas className="station-webgl" ref={canvas} aria-hidden="true" />
      <div className="station-mask-edge" aria-hidden="true" />
      <div className="world-chapters" aria-label="The KVolt charging experience">
        {chapters.map(({label,title,body},index) => (
          <section key={title} className="world-chapter" data-world-chapter={index} aria-labelledby={`world-chapter-${index}`} inert>
            <p className="world-kicker">{label}</p>
            <h2 id={`world-chapter-${index}`} className="world-headline">{title}</h2>
            <p className="world-detail">{body}</p>
            {index === 2 && <a className="world-link" href="#station-locations">Explore station locations <span aria-hidden="true">↓</span></a>}
          </section>
        ))}
        <RechargePhone appUrl={appUrl} />
      </div>
    </>
  );
}

export function StationWorldFallback() {
  const poster = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = poster.current;
    if (!element || !matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        element.dataset.visible = 'true';
        observer.disconnect();
      }
    }, {threshold:.12});
    element.dataset.visible = 'false';
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="world-summary shell" aria-label="The KVolt charging experience">
      <picture className="world-reduced-poster">
        <source media="(prefers-reduced-motion: reduce)" srcSet={media('reduced-poster.webp')} />
        <img ref={poster} alt="KVolt charging canopy and dispenser after dark" loading="lazy" decoding="async" width={1280} height={725} />
      </picture>
      {chapters.map(({title,body}) => <div key={title}><h2>{title}</h2><p>{body}</p></div>)}
    </section>
  );
}

const media = (path: string) => `${import.meta.env.BASE_URL}media/station-world/${path}`;

