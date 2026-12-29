import { useLayoutEffect, useRef, useState } from 'react';
import { StationWorld } from './StationWorld';
import { StationLocations } from './StationLocations';
import { useIntro } from './useIntro';

import { contact, mailHref, telHref, whatsappHref } from './stationData';

const appUrl = contact.playStoreUrl;
const media = (file: string) => `${import.meta.env.BASE_URL}media/${file}`;
const mark = media('kvolt-mark.webp');

function Arrow({ up = false }: { up?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d={up ? 'M8 14V2M4 6l4-4 4 4' : 'M4 12 12 4M5 4h7v7'} stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} mode`;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    const browserColor = getComputedStyle(root).getPropertyValue('--page-bg').trim();
    if (browserColor) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', browserColor);
  }, [theme]);

  function toggle() {
    setTheme(next);
    try { localStorage.setItem('kvolt-theme', next); } catch { /* The session toggle works without storage. */ }
  }

  return (
    <button type="button" className="theme-toggle" aria-label={label} title={label} onClick={toggle}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {theme === 'dark'
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4" /></>
          : <path d="M20.8 15.1A9 9 0 0 1 8.9 3.2 9 9 0 1 0 20.8 15.1Z" />}
      </svg>
    </button>
  );
}

export function App() {
  const storyRef = useRef<HTMLDivElement>(null);
  // Select once so a resize cannot reload the video during the intro.
  const [film] = useState(() => {
    if (window.matchMedia('(max-width: 820px) and (orientation: portrait)').matches) {
      return { video: 'station-buildup-mobile.mp4', still: 'station-buildup-mobile-final.webp', width: 480, height: 864, portrait: true };
    }
    if (window.matchMedia('(min-width: 1024px)').matches) {
      return { video: 'station-buildup_2x_upscaled_2x_upscaled.mp4', still: 'station-intro-final-4x.webp', width: 3392, height: 1920, portrait: false };
    }
    return { video: 'station-intro.mp4?v=2x', still: 'station-intro-final.webp?v=2x', width: 1696, height: 960, portrait: false };
  });
  const { video, still, width, height } = film;
  const [desktopIntro] = useState(() => !matchMedia('(max-width: 820px)').matches);
  const { phase, videoRef, skip } = useIntro(film.portrait ? .5 : 1.085);
  const ready = phase === 'hold' || phase === 'still';
  const worldEnabled = ready || (phase === 'playing' && desktopIntro);

  function skipFromButton() {
    skip();
    requestAnimationFrame(() => document.getElementById('hero-title')?.focus({ preventScroll: true }));
  }

  return (
    <div id="top" className="opening" data-intro={phase}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <nav className="hero-nav flex items-center justify-between" aria-label="Main navigation">
          <a className="brand" href="#top" aria-label="Kvolt home">
            <img src={mark} alt="" width={38} height={38} />
            <span>Kvolt</span>
          </a>
          <a className="header-cta" href={appUrl} aria-label="Find charging in the Kvolt app">Find charging <Arrow /></a>
          <ThemeToggle />
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        <div ref={storyRef} className="station-story" data-world-open={ready ? "true" : undefined}>
          <section className="hero" data-portrait-film={film.portrait ? "" : undefined} aria-label="Kvolt EV charging network">
            <div className="film-world">
              {(phase === 'still' || phase === 'logo') && (
                <img src={media(still)} alt="An EV parked under the illuminated Kvolt canopy" width={width} height={height} fetchPriority="high" />
              )}
              {phase !== 'still' && (
                <video
                  ref={videoRef}
                  src={media(video)}
                  width={width}
                  height={height}
                  preload="auto"
                  muted
                  playsInline
                  disablePictureInPicture
                  disableRemotePlayback
                  aria-label="A Kvolt charging station is assembled and illuminated as an electric vehicle arrives and connects"
                />
              )}
            </div>
            <StationWorld storyRef={storyRef} appUrl={appUrl} enabled={worldEnabled} ready={ready} />
            {!ready && (
              <>
                <div className="logo-intro" aria-hidden="true">
                  <span className="intro-lockup">
                    <img src={mark} alt="" width={72} height={72} fetchPriority="high" />
                    <span>Kvolt</span>
                  </span>
                </div>
                <button className="skip-intro" onClick={skipFromButton}>Skip intro <span aria-hidden="true">↵</span></button>
              </>
            )}
            {ready && (
              <div className="hero-copy">
                <div>
                  <p className="eyebrow"><span aria-hidden="true" />EV charging network</p>
                  <h1 id="hero-title" className="hero-title" tabIndex={-1} aria-label="Power for the road ahead.">
                    <span className="title-mask" aria-hidden="true"><span><span className="hero-scrub-line">Power for<br className="mobile-title-break" /> the road <em>ahead.</em></span></span></span>
                  </h1>
                </div>
                <div className="hero-meta">
                  <p className="hero-description">Explore charging in Andhra Pradesh and Telangana with the <span className="whitespace-nowrap">Kvolt app.</span> Hyderabad is coming soon.</p>
                  <a className="action" href={appUrl} aria-label="Find charging in the Kvolt app">Find charging <span className="action-icon"><Arrow /></span></a>
                </div>
              </div>
            )}
          </section>
        </div>
        {ready && <StationLocations appUrl={appUrl} />}
      </main>
      {ready && (
        <footer className="site-footer" aria-label="Contact and support">
          <div className="shell">
            <div className="footer-directory">
              <div className="footer-identity">
                <a className="brand" href="#top" aria-label="Kvolt home"><img src={mark} alt="" width={38} height={38} />Kvolt</a>
                <p>EV charging network in Andhra Pradesh and Telangana. Hyderabad is coming soon.</p>
              </div>
              <div id="support">
                <h2>Contact &amp; support</h2>
                <ul className="footer-links">
                  <li><a href={telHref}>{contact.supportPhoneDisplay}</a></li>
                  <li><a href={mailHref}>{contact.supportEmail}</a></li>
                  <li><a href={whatsappHref}>WhatsApp support <Arrow /></a></li>
                  <li>Support hours <span>{contact.supportHours}</span></li>
                </ul>
              </div>
              <div>
                <h2>Get the app</h2>
                <ul className="footer-links">
                  <li><a href={appUrl}>Google Play <Arrow /></a></li>
                  <li>{contact.appStoreUrl ? <a href={contact.appStoreUrl}>App Store <Arrow /></a> : <>App Store <span>To be confirmed</span></>}</li>
                </ul>
              </div>
              <div>
                <h2>Legal</h2>
                <ul className="footer-links">
                  <li>{contact.privacyUrl ? <a href={contact.privacyUrl}>Privacy</a> : <>Privacy <span>To be confirmed</span></>}</li>
                  <li>{contact.termsUrl ? <a href={contact.termsUrl}>Terms</a> : <>Terms <span>To be confirmed</span></>}</li>
                </ul>
              </div>
            </div>
            <div className="footer-base">
              <a className="footer-top" href="https://poly.pizza/m/5zUWP5UsLg-" aria-label="Car model by Ignition Labs, Creative Commons Attribution, adapted geometry and materials">3D car credit</a>
              <a className="footer-top" href="#top">Back to top <Arrow up /></a>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
