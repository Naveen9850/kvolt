export const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const ease = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
export const ramp = (value: number, start: number, end: number) => ease((value - start) / (end - start));
export const driveStart = .738;

export function stationProgress(progress: number, compact: boolean) {
  const revealLength = compact ? .80 / 3.20 : 1.20 / 3.60;
  return {
    reveal: clamp(progress / revealLength),
    camera: .105 + .895 * clamp((progress - revealLength) / (1 - revealLength)),
  };
}

export function createStationTimeline(stage: HTMLElement, story: HTMLElement, updateRenderer: (progress: number, now: number) => void) {
  const compact = matchMedia('(max-width: 820px)');
  const sections = [...stage.querySelectorAll<HTMLElement>('[data-world-chapter]')];
  const phone = stage.querySelector<HTMLElement>('[data-recharge-phone]');
  const copy = stage.querySelector<HTMLElement>('.hero-copy');
  let animation: { show: (index: number) => void; dispose: () => void } | undefined;
  let active = -1;
  let pending = 0;
  let top = 0;
  let span = 1;
  let lastProgress = -1;
  let lastReveal = -1;
  let lastScrim = -1;
  let disposed = false;

  function show(chapter: number) {
    if (animation) {
      animation.show(chapter);
      return;
    }
    sections.forEach((section, i) => {
      section.inert = i !== chapter;
      section.toggleAttribute('data-active', i === chapter);
    });
    if (phone) {
      phone.inert = chapter !== 1;
      phone.toggleAttribute('data-active', chapter === 1);
    }
  }

  function seek(now: number) {
    pending = 0;
    const progress = clamp((window.scrollY - top) / span);
    if (progress === lastProgress) return;
    lastProgress = progress;
    const { reveal, camera } = stationProgress(progress, compact.matches);
    const chapter = camera < .143 ? -1 : camera < .414 ? 0 : camera < driveStart ? 1 : 2;
    if (chapter !== active || !stage.hasAttribute('data-story-chapter')) {
      active = chapter;
      stage.dataset.storyChapter = String(chapter);
      show(chapter);
    }
    if (reveal !== lastReveal) {
      lastReveal = reveal;
      stage.style.setProperty('--film-action-exit', String(ramp(reveal, 0, .17)));
      stage.style.setProperty('--film-detail-exit', String(ramp(reveal, .035, .20)));
      stage.style.setProperty('--film-title-exit', String(ramp(reveal, .078, .276)));
      if (copy) copy.inert = reveal > .15;
    }
    const scrim = Math.max(.18 * ramp(reveal, .76, 1), .43 * ramp(camera, driveStart, .93));
    if (scrim !== lastScrim) {
      lastScrim = scrim;
      stage.style.setProperty('--drive-scrim-lift', String(scrim));
    }
    updateRenderer(progress, now);
  }

  function schedule() {
    if (!pending) pending = requestAnimationFrame(seek);
  }

  function measure() {
    top = story.getBoundingClientRect().top + window.scrollY;
    span = Math.max(1, story.offsetHeight - stage.offsetHeight);
    lastProgress = -1;
    schedule();
  }

  const observer = new ResizeObserver(measure);
  observer.observe(stage);
  observer.observe(story);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure, { passive: true });
  window.addEventListener('pageshow', measure);
  measure();

  void import('./chapterReveals').then(({ createChapterReveals }) => {
    if (disposed) return;
    animation = createChapterReveals(stage);
    animation.show(active);
  }).catch((error) => console.warn('[Kvolt] Chapter copy is available without text animation.', error));

  return () => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(pending);
    window.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', measure);
    window.removeEventListener('pageshow', measure);
    animation?.dispose();
    show(-1);
    delete stage.dataset.storyChapter;
    for (const property of ['--film-action-exit','--film-detail-exit','--film-title-exit','--drive-scrim-lift']) {
      stage.style.removeProperty(property);
    }
    if (copy) copy.inert = false;
  };
}
