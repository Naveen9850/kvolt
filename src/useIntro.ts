import { useEffect, useRef, useState } from 'react';

type Phase = 'logo' | 'playing' | 'hold' | 'still';

const sessionKey = 'kvolt-established-intro';
const motionPreference = '(prefers-reduced-motion: reduce)';
const logoDuration = 540;
const startupLimit = 2400;
const stallLimit = 1600;
let introAttempted = false;

function shouldAutoplay() {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (introAttempted || matchMedia(motionPreference).matches || connection?.saveData ||
      ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')) return false;
  try {
    return sessionStorage.getItem(sessionKey) !== '1';
  } catch {
    return true;
  }
}

export function useIntro(visibleFrom: number) {
  const [enabled] = useState(shouldAutoplay);
  const [phase, setPhase] = useState<Phase>(enabled ? 'logo' : 'still');
  const videoRef = useRef<HTMLVideoElement>(null);
  const skipRef = useRef(() => setPhase('still'));

  useEffect(() => {
    const video = videoRef.current;
    if (!enabled || !video) return;
    const film = video;
    const preference = matchMedia(motionPreference);
    const events = new AbortController();
    const options = { signal: events.signal };
    let introTimer: number | undefined;
    let timeout: number | undefined;
    let done = false;
    let started = false;
    let attempt = 0;
    let lastTime = 0;

    introAttempted = true;
    try { sessionStorage.setItem(sessionKey, '1'); } catch { /* In-memory guard covers this document. */ }

    function clearTimers() {
      window.clearTimeout(introTimer);
      window.clearTimeout(timeout);
    }

    function finish(next: 'hold' | 'still') {
      if (done) return;
      done = true;
      clearTimers();
      events.abort();
      film.pause();
      if (next === 'still') {
        film.removeAttribute('src');
        film.load();
      }
      setPhase(next);
    }

    function fallBack() {
      finish('still');
    }

    function watchPlayback(limit: number) {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(fallBack, limit);
    }

    function play() {
      if (done || document.hidden) return;
      const currentAttempt = ++attempt;
      watchPlayback(started ? stallLimit : startupLimit);
      film.play().catch(() => {
        if (currentAttempt === attempt && !document.hidden) fallBack();
      });
    }

    function onPlaybackProgress() {
      if (done || document.hidden || film.currentTime <= lastTime + .01) return;
      lastTime = film.currentTime;
      if (!started && lastTime >= visibleFrom) {
        started = true;
        setPhase('playing');
      }
      watchPlayback(started ? stallLimit : startupLimit);
    }

    function onVisibility() {
      clearTimers();
      if (document.hidden) {
        attempt++;
        film.pause();
      } else if (started) {
        play();
      } else {
        introTimer = window.setTimeout(play, logoDuration);
      }
    }

    skipRef.current = fallBack;
    film.addEventListener('timeupdate', onPlaybackProgress, options);
    film.addEventListener('ended', () => finish('hold'), options);
    film.addEventListener('error', fallBack, options);
    document.addEventListener('visibilitychange', onVisibility, options);
    preference.addEventListener('change', () => { if (preference.matches) fallBack(); }, options);
    if (film.error || preference.matches) fallBack();
    else onVisibility();

    return () => {
      done = true;
      clearTimers();
      events.abort();
      film.pause();
    };
  }, [enabled, visibleFrom]);

  return { phase, videoRef, skip: () => skipRef.current() };
}
