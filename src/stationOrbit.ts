import { BufferGeometry, Line, LineBasicMaterial, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';

const turn = Math.PI * 2;
const shortest = (offset: number) => Math.atan2(Math.sin(offset), Math.cos(offset));
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function mountStationOrbit(stage: HTMLElement, canvas: HTMLCanvasElement, onFallback: () => void) {
  const cards = [...stage.querySelectorAll<HTMLButtonElement>('[data-orbit-card]')];
  const isArc = cards.length < 5;
  const angles = cards.map((_, index) => isArc ? (index - (cards.length - 1) / 2) * .68 : index / cards.length * turn);
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true, powerPreference: 'low-power'});
  const scene = new Scene();
  const camera = new PerspectiveCamera(39, 1, .1, 50);
  camera.position.set(0, 1.0, 10);
  camera.lookAt(0, 0, 0);
  const nodes = cards.map(() => { const point = new Object3D(); scene.add(point); return point; });
  const screen = new Vector3();
  const railColor = () => getComputedStyle(stage).getPropertyValue('--orbit-rail').trim();
  const rail = new Line(new BufferGeometry(), new LineBasicMaterial({color:railColor(), transparent:true, opacity:.50}));
  scene.add(rail);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, radius = 3.2;
  let angle = -angles[0], arcCenter = angle, phase = 0;
  let frame = 0, clock = 0;
  let inView = true, hover = false, focus = false, paused = false, locked = false, disposed = false;
  let moving: { from: number; to: number; start: number; done?: () => void } | undefined;
  let pointer: { id:number; x:number; y:number; angle:number; dragged:boolean } | undefined;
  let suppressClick = false;

  function nearest() {
    return angles.reduce((best, base, index) =>
      Math.abs(shortest(angle + base)) < Math.abs(shortest(angle + angles[best])) ? index : best, 0);
  }

  function render() {
    const closest = nearest();
    nodes.forEach((node, index) => {
      const position = angles[index] + angle;
      const depth = (Math.cos(position) + 1) / 2;
      node.position.set(Math.sin(position) * radius, -.25 + 1.50 * (1 - depth), Math.cos(position) * 2.48);
      screen.copy(node.position).project(camera);
      const scale = .45 + .55 * depth ** 2;
      const card = cards[index];
      card.style.transform = `translate3d(${(screen.x+1)*width/2}px,${(1-screen.y)*height/2}px,0) translate(-50%,-50%) scale(${scale})`;
      card.style.zIndex = String(1 + Math.round(depth * 1000));
      card.style.setProperty('--card-light', String(.52 + .48 * depth));
      card.toggleAttribute('data-front', closest === index);
    });
    renderer.render(scene, camera);
  }

  function canSpin() {
    return cards.length > 1 && !reduced.matches && !hover && !focus && !paused && !locked && !pointer;
  }

  function request() {
    if (!frame && !disposed && inView && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    const dt = clock ? Math.min(.045, (now-clock)/1000) : 0;
    clock = now;
    if (moving) {
      const progress = reduced.matches ? 1 : clamp((now - moving.start)/440,0,1);
      angle = moving.from + (moving.to - moving.from) * (1 - (1-progress)**3);
      if (progress === 1) {
        const done = moving.done;
        moving = undefined;
        arcCenter = angle;
        phase = 0;
        done?.();
      }
    } else if (canSpin()) {
      if (isArc) { phase += dt *.71; angle = arcCenter + Math.sin(phase)*.17; }
      else angle = shortest(angle + dt*.17);
    }
    render();
    if (moving || canSpin()) request();
    else clock = 0;
  }

  function go(index: number, done?: () => void) {
    const destination = -angles[index];
    moving = {from:angle,to:isArc ? destination : angle + shortest(destination-angle), start:performance.now(),done};
    request();
  }

  function step(direction: number) { go((nearest() + direction + cards.length) % cards.length); }
  function resize() {
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (!width || !height) return;
    camera.aspect = width/height;
    camera.position.z = width < 600 ? 10.6 : 10;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    radius = clamp(camera.aspect * 2.15, 2.05, 4.25);
    renderer.setPixelRatio(Math.min(devicePixelRatio, width < 700 ? 1.35 : 2));
    renderer.setSize(width,height,false);
    const span = isArc ? 1.27 : Math.PI;
    rail.geometry.dispose();
    rail.geometry = new BufferGeometry().setFromPoints(Array.from({length:65},(_,i)=>{
      const t = -span + i/64*span*2;
      return new Vector3(Math.sin(t)*radius, -1.62, Math.cos(t)*2.48);
    }));
    request();
  }

  function pointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || locked) return;
    suppressClick = false;
    pointer = {id:event.pointerId,x:event.clientX,y:event.clientY,angle,dragged:false};
    moving = undefined;
  }
  function pointerMove(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    if (!pointer.dragged) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(event.clientY-pointer.y)) return;
      pointer.dragged = true;
      suppressClick = true;
      stage.setPointerCapture(event.pointerId);
    }
    const next = pointer.angle + dx / Math.max(130,width*.42)*1.65;
    angle = isArc ? clamp(next,-angles.at(-1)!-.17,-angles[0]+.17) : shortest(next);
    request();
  }
  function pointerEnd(event: PointerEvent) {
    if (pointer?.id !== event.pointerId) return;
    const dragged = pointer.dragged;
    pointer = undefined;
    if (dragged) {
      go(nearest());
      if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
      window.setTimeout(() => { suppressClick = false; }, 0);
    } else request();
  }

  const events = new AbortController();
  const listener = {signal:events.signal};
  stage.addEventListener('pointerdown',pointerDown,listener);
  stage.addEventListener('pointermove',pointerMove,listener);
  window.addEventListener('pointerup',pointerEnd,listener);
  window.addEventListener('pointercancel',pointerEnd,listener);
  stage.addEventListener('click',(event) => {
    if (suppressClick) { event.preventDefault(); event.stopPropagation(); }
  },{...listener,capture:true});
  stage.addEventListener('pointerenter',(event) => { if(event.pointerType==='mouse') hover=true; },listener);
  stage.addEventListener('pointerleave',() => { hover=false; request(); },listener);
  stage.addEventListener('focusin',() => {focus=stage.matches(':focus-within') && !!stage.querySelector(':focus-visible');},listener);
  stage.addEventListener('focusout',(event)=>{
    if (!stage.contains(event.relatedTarget as Node | null)) {focus=false; request();}
  },listener);
  stage.addEventListener('keydown',(event)=>{
    if(event.key!=='ArrowLeft' && event.key!=='ArrowRight') return;
    event.preventDefault();
    step(event.key==='ArrowRight' ? 1 : -1);
  },listener);
  canvas.addEventListener('webglcontextlost',onFallback,listener);
  document.addEventListener('visibilitychange',()=>{clock=0;request();},listener);
  reduced.addEventListener('change',request,listener);
  const themeObserver = new MutationObserver(() => { rail.material.color.set(railColor()); request(); });
  themeObserver.observe(document.documentElement, {attributes:true, attributeFilter:['data-theme']});
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  const viewport = new IntersectionObserver(([entry])=>{
    inView = entry.isIntersecting;
    if (!inView) { cancelAnimationFrame(frame); frame=0; clock=0; }
    else request();
  });
  viewport.observe(stage);
  stage.dataset.mode = isArc ? 'arc' : 'ring';
  resize();

  return {
    go, step,
    pause(value: boolean) { paused=value; request(); },
    lock(value: boolean) { locked=value; request(); },
    dispose() {
      disposed=true;
      events.abort();
      viewport.disconnect();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      cancelAnimationFrame(frame);
      rail.geometry.dispose();
      rail.material.dispose();
      renderer.dispose();
      delete stage.dataset.mode;
      for(const card of cards) { card.removeAttribute('style'); card.removeAttribute('data-front'); }
    },
  };
}
