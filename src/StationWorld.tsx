import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createStationTimeline } from './station-world/stationTimeline';
import './station-world/world.css';

const chapters = [
  {label: 'At the bay', title: 'Connect.', body: 'Find a Kvolt station in the app. Pull into a charging bay, then follow the charger instructions to plug in.'},
  {label: 'In the app', title: 'Recharge.', body: 'Select your connector and start a session in the Kvolt app. Follow your charge from the active session.'},
  {label: 'Back on the road', title: 'Drive Ahead.', body: 'When your session is complete, disconnect and plan your next stop on the Kvolt network.'},
] as const;

function RechargePhone({ appUrl }: { appUrl: string }) {
  const [mode, setMode] = useState<'units' | 'hours'>('units');
  return (
    <aside className="recharge-phone" data-recharge-phone inert aria-label="Kvolt app preview">
      <div className="phone-screen">
        <div className="phone-top"><strong>Kvolt</strong><span>App preview</span></div>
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

type WorldStatus = 'loading' | 'active' | 'recovering' | 'fallback';
const fallbackFrames = ['connect', 'recharge', 'drive'] as const;

export function StationWorld({ storyRef, appUrl, enabled, ready }: {
  storyRef: RefObject<HTMLDivElement | null>;
  appUrl: string;
  enabled: boolean;
  ready: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const progress = useRef(0);
  const seek = useRef<((value: number, now?: number) => void) | undefined>(undefined);
  const [status, setStatus] = useState<WorldStatus>('loading');
  const [retry, setRetry] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  const [showLoading, setShowLoading] = useState(false);

  useLayoutEffect(() => {
    const stage = canvas.current?.closest<HTMLElement>('.hero');
    const story = stage?.closest<HTMLElement>('.station-story');
    if (!ready || !story || !stage) return;
    return createStationTimeline(stage, story, (value, now) => {
      progress.current = value;
      seek.current?.(value, now);
    });
  }, [storyRef, ready]);

  useEffect(() => {
    if (!ready || status !== 'loading') return;
    const timer = window.setTimeout(() => setShowLoading(true), 400);
    return () => clearTimeout(timer);
  }, [ready, status]);

  useEffect(() => {
    const element = canvas.current;
    const story = storyRef.current;
    const stage = element?.closest<HTMLElement>('.hero');
    if (!enabled || !element || !story || !stage) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
    let deadline: number | undefined;
    let controller: AbortController | undefined;
    let run = 0;

    function report(next: WorldStatus, reason: string, retryable = false) {
      story!.dataset.world = next;
      story!.dataset.worldReason = reason;
      performance.mark(`kvolt:world:${reason}`);
      setStatus(next);
      setCanRetry(retryable);
      if (next !== 'loading') setShowLoading(false);
    }

    function configure() {
      const id = ++run;
      clearTimeout(deadline);
      controller?.abort();
      seek.current = undefined;
      if (motion.matches || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '')) {
        report('fallback', motion.matches ? 'reduced-motion' : 'data-saver');
        return;
      }
      const attempt = new AbortController();
      controller = attempt;
      const current = () => id === run && !attempt.signal.aborted;
      report('loading', 'loading');
      function timeout() {
        if (!current()) return;
        if (document.hidden) {
          deadline = window.setTimeout(timeout, 4000);
          return;
        }
        console.warn('[Kvolt 3D] Initialization timed out. Showing the charging walkthrough.');
        attempt.abort();
        seek.current = undefined;
        report('fallback', 'timeout', true);
      }
      deadline = window.setTimeout(timeout, 16000);

      function fail(error: unknown, reason: string) {
        if (!current()) return;
        clearTimeout(deadline);
        console.warn(`[Kvolt 3D] ${reason}. Showing the charging walkthrough.`, error);
        attempt.abort();
        seek.current = undefined;
        report('fallback', reason, true);
      }

      void import('./station-world/createStationWorld').then(async ({createStationWorld}) => {
        if (!current()) return;
        const update = await createStationWorld(element!,stage!,story!,attempt.signal, {
          progress: () => progress.current,
          ready: () => {
            if (!current()) return;
            const restored = story!.dataset.world === 'recovering' || story!.dataset.worldReason === 'restore-timeout';
            clearTimeout(deadline);
            report('active', restored ? 'context-restored' : 'first-frame');
          },
          lost: () => {
            if (!current()) return;
            clearTimeout(deadline);
            report('recovering', 'context-lost');
            deadline = window.setTimeout(() => {
              if (current()) report('fallback', 'restore-timeout', true);
            }, 4000);
          },
          failed: (error) => fail(error, 'render-failed'),
        });
        if (current() && update) {
          seek.current = update;
          update(progress.current);
        }
      }).catch((error) => fail(error, 'init-failed'));
    }
    configure();
    motion.addEventListener('change',configure);
    return () => {
      run++;
      clearTimeout(deadline);
      controller?.abort();
      seek.current = undefined;
      motion.removeEventListener('change',configure);
    };
  },[storyRef, enabled, retry]);
  return (
    <>
      {ready && (
        <div className="station-fallback" aria-hidden="true">
          {fallbackFrames.map((frame, index) => (
            <picture className="station-fallback-frame" data-frame={index} key={frame}>
              <source media="(orientation: portrait)" srcSet={media(`walkthrough-${frame}-portrait.webp`)} />
              <img src={media(`walkthrough-${frame}-wide.webp`)} alt="" decoding="async" fetchPriority="low" />
            </picture>
          ))}
        </div>
      )}
      <canvas key={retry} className="station-webgl" ref={canvas} aria-hidden="true" />
      <div className="world-chapters" aria-label="The Kvolt charging experience">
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
      {ready && ((status === 'loading' && showLoading) || status === 'recovering' || canRetry) && (
        <div className="world-status">
          <span role="status">{status === 'loading' ? 'Loading the 3D station…'
            : status === 'recovering' ? 'Restoring 3D view…' : 'Showing the station walkthrough'}</span>
          {canRetry && <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry 3D</button>}
        </div>
      )}
    </>
  );
}

const media = (path: string) => `${import.meta.env.BASE_URL}media/station-world/${path}`;

