import { gsap } from 'gsap';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(SplitText);

export function createChapterReveals(stage: HTMLElement) {
  const chapters = Array.from(stage.querySelectorAll<HTMLElement>('[data-world-chapter]'));
  const phone = stage.querySelector<HTMLElement>('[data-recharge-phone]');
  let selected = -1;
  let split: SplitText | undefined;

  function show(index: number) {
    if (index === selected) return;
    split?.revert();
    split = undefined;
    selected = index;
    chapters.forEach((chapter, i) => {
      chapter.inert = i !== index;
      chapter.toggleAttribute('data-active', i === index);
    });
    if (phone) {
      phone.inert = index !== 1;
      phone.toggleAttribute('data-active', index === 1);
    }
    const chapter = chapters[index];
    const heading = chapter?.querySelector<HTMLElement>('.world-headline');
    if (!heading || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const label = chapter.querySelector<HTMLElement>('.world-kicker');
    const paragraph = chapter.querySelector<HTMLElement>('.world-detail');
    const link = chapter.querySelector<HTMLElement>('.world-link');
    const supporting = [paragraph, link].filter((node): node is HTMLElement => !!node);
    split = SplitText.create(heading, {
      type: 'lines, words, chars',
      mask: 'lines',
      linesClass: 'chapter-line',
      autoSplit: true,
      onSplit(instance) {
        const entrance = gsap.timeline({ defaults: { ease: 'power2.out' } });
        if (label) entrance.from(label, { x: -14, autoAlpha: 0, duration: .24 }, 0);
        entrance.from(instance.chars, { yPercent: 105, duration: .49, stagger: .022 }, .18);
        entrance.from(supporting, { y: 10, autoAlpha: 0, duration: .34, stagger: .08 }, '>-0.08');
        if (index === 1 && phone) entrance.from(phone, { y: 12, autoAlpha: 0, duration: .35 }, .36);
        return entrance;
      },
    });
  }

  return { show, dispose: () => show(-1) };
}
