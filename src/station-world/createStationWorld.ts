import {
  ACESFilmicToneMapping, CatmullRomCurve3, Color, DirectionalLight, FogExp2, Group,
  HemisphereLight, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PerspectiveCamera, PointLight, Quaternion, Scene, SphereGeometry,
  SRGBColorSpace, TubeGeometry, Vector3,
  WebGLRenderer, PCFShadowMap,
} from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PMREMGenerator, type Object3D, type Material, Texture } from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { createChapterReveals } from './chapterReveals';
import decoder from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import wrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

const media = (path: string) => `${import.meta.env.BASE_URL}media/${path}`;
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const ease = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };
export const ramp = (time: number, start: number, end: number) => ease((time - start) / (end - start));
const mix = (a: number,b: number,t: number) => a + (b-a)*t;
const filmWidth = 3392;
const filmHeight = 1920;
const chargerScreen = [2772,1060] as const;
const canopyLight = [2708,530] as const;
const portraitFilmWidth = 480;
const portraitFilmHeight = 864;
// The mobile film crops out the dispenser. Start the reveal on the lit pier.
const portraitRevealPoint = [414, 395] as const;
const portraitCanopyLight = [270, 285] as const;
const entryFov = 2 * Math.atan(filmHeight / 6400) * 180 / Math.PI;
const fromBlender = (x: number, y: number, z: number) => new Vector3(x,z,-y);
const entryRotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  fromBlender(.708109,.703597,.059432), fromBlender(.003029,-.087195,.996187),
  fromBlender(.706096,-.705229,-.063875),
));
const entry = fromBlender(17.503269,-17.902066,.95);
const cameraStops = [
  { at: .105, position: entry, target: new Vector3(), fov: entryFov, key: 2.25, glow: .34 },
  { at: .35, position: new Vector3(15.2,2.03,9.75), target: new Vector3(11.1,1.40,5.27), fov: 45, key: 1.75, glow: .58 },
  { at: .65, position: new Vector3(17.05,1.79,10.95), target: new Vector3(13.08,1.10,10.60), fov: 47, key: 1.5, glow: .85 },
  { at: .94, position: new Vector3(19.9,4.30,17.25), target: new Vector3(2.05,2.16,1.28), fov: 45, key: 2.05, glow: .43 },
];

function disposeModel(root: Object3D) {
  const disposed = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const mat of (Array.isArray(object.material) ? object.material : [object.material])) {
      if (disposed.has(mat)) continue;
      for (const val of Object.values(mat)) if (val instanceof Texture) textures.add(val);
      mat.dispose();
      disposed.add(mat);
    }
  });
  for (const texture of textures) texture.dispose();
}

export async function createStationWorld(canvas: HTMLCanvasElement, stage: HTMLElement, story: HTMLElement, signal: AbortSignal) {
  const styles = getComputedStyle(stage);
  const sceneColor = (name: string) => styles.getPropertyValue(`--scene-${name}`).trim();
  const renderer = new WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  const scene = new Scene();
  const background = new Color(sceneColor('sky'));
  const stationBlue = new Color(sceneColor('station-blue'));
  const bayBlue = new Color(sceneColor('bay-blue'));
  scene.background = background;
  scene.fog = new FogExp2(sceneColor('fog'), .012);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const camera = new PerspectiveCamera(entryFov, filmWidth / filmHeight, .08, 215);
  const portrait = matchMedia('(orientation: portrait)');
  const mobile = matchMedia('(max-width: 820px)');
  const light = new DirectionalLight(sceneColor('key'), 2.25);
  light.position.set(15,11,19);
  light.target.position.set(7,0,6);
  light.castShadow = true;
  Object.assign(light.shadow.camera, {left:-26,right:26,top:22,bottom:-22,near:.25,far:59});
  light.shadow.mapSize.set(1024,1024);
  light.shadow.normalBias = .032;
  light.shadow.bias = -.00022;
  scene.add(light, light.target, new HemisphereLight(sceneColor('hemi-sky'),sceneColor('hemi-ground'),1.22));
  const bays = [new PointLight(sceneColor('bay-green'),46,13,2), new PointLight(sceneColor('bay-white'),74,14,2)];
  bays[0].position.set(10.56,3.2,4.60);
  bays[1].position.set(10.5,3.65,9.5);
  scene.add(...bays);
  const reflected = new DirectionalLight(sceneColor('reflection'),.54);
  reflected.position.set(3,4,11);
  scene.add(reflected);

  const path = new CatmullRomCurve3([
    new Vector3(11.04,.78,5.04), new Vector3(10.83,.21,5.85),
    new Vector3(11.38,.145,7.3), new Vector3(13.08,.16,10.63),
    new Vector3(13.80,.42,11.69), new Vector3(13.40,.84,11.80),
  ]);
  const line = new Mesh(
    new TubeGeometry(path, 48, .028, 8),
    new MeshStandardMaterial({color: sceneColor('cable'), roughness: .65}),
  );
  line.receiveShadow = true;
  const activeWire = new Mesh(
    new TubeGeometry(path, 48, .033, 8),
    new MeshBasicMaterial({color:sceneColor('charge'), transparent:true, opacity:0}),
  );
  const tip = new Mesh(new SphereGeometry(.045,12,8), new MeshBasicMaterial({color:sceneColor('connector'), transparent:true, opacity:0}));
  tip.position.copy(path.getPoint(1));
  const effects = new Group();
  effects.add(line, activeWire, tip);
  scene.add(effects);
  activeWire.visible = tip.visible = false;

  const draco = new DRACOLoader().setDecoderPath({js: wrapper, wasm: decoder});
  draco.setWorkerLimit(2);
  const pmrem = new PMREMGenerator(renderer);
  let backgroundTarget: ReturnType<PMREMGenerator['fromEquirectangular']> | undefined;
  let model: Object3D | undefined;
  let observer: ResizeObserver | undefined;
  let view: IntersectionObserver | undefined;
  let trigger: ScrollTrigger | undefined;
  let scrub: gsap.core.Tween | undefined;
  let pending = 0;
  let dead = false;
  let inView = true;
  let width = 0;
  let height = 0;
  let ratio = 0;
  let current = 0;
  let lastRendered = -1;
  const copy = stage.querySelector<HTMLElement>('.hero-copy');
  const chapters = createChapterReveals(stage);
  const target = new Vector3();
  const aimCamera = new PerspectiveCamera();
  const rotations = cameraStops.map((stop,index) => {
    if (!index) return entryRotation;
    aimCamera.position.copy(stop.position);
    aimCamera.lookAt(stop.target);
    return aimCamera.quaternion.clone();
  });

  function pose(p: number) {
    const index = Math.max(1, cameraStops.findIndex((stop) => p <= stop.at));
    const endIndex = p >= cameraStops.at(-1)!.at ? cameraStops.length - 1 : index;
    const a = cameraStops[endIndex - 1];
    const b = cameraStops[endIndex];
    const t = ramp(p,a.at,b.at);
    camera.position.lerpVectors(a.position,b.position,t);
    camera.quaternion.slerpQuaternions(rotations[endIndex - 1],rotations[endIndex],t);
    camera.fov = mix(a.fov,b.fov,t) + (portrait.matches ? 13*ramp(p,.105,.23) + 17*ramp(p,.72,.91) : 0);

    if (p <= .16) {
      const film = filmFraming();
      const scale = film.portrait ? film.fit * portraitFilmHeight / filmHeight : film.fit;
      const fullWidth = filmWidth * scale, fullHeight = filmHeight * scale;
      const left = film.portrait ? film.left + (fullWidth - portraitFilmWidth * film.fit) / 2 : film.left;
      const top = film.top;
      const entryBlend = 1-ramp(p,.105,.16);
      camera.setViewOffset(mix(width,fullWidth,entryBlend),mix(height,fullHeight,entryBlend),
        left*entryBlend,top*entryBlend,width,height);
    } else {
      camera.clearViewOffset();
      camera.aspect = width/height;
      if (portrait.matches) {
        if(p > .72) {
          target.copy(camera.position).addScaledVector(new Vector3(0,0,-1).applyQuaternion(camera.quaternion),15);
          target.x += 1.3*ramp(p,.72,.90);
          camera.lookAt(target);
        }
      }
      camera.updateProjectionMatrix();
    }
    light.intensity = mix(a.key,b.key,t);
    const focus = mix(a.glow,b.glow,t);
    bays[0].intensity = 12+focus*51;
    bays[1].intensity = 30+focus*60;
    background.copy(stationBlue).lerp(bayBlue,1-t*.2);
  }

  function filmFraming() {
    const usesPortrait = stage.hasAttribute('data-portrait-film');
    const sourceWidth = usesPortrait ? portraitFilmWidth : filmWidth;
    const sourceHeight = usesPortrait ? portraitFilmHeight : filmHeight;
    const fit = Math.max(width / sourceWidth, height / sourceHeight);
    const xAnchor = usesPortrait ? .5 : portrait.matches || width / height <= 4 / 3 ? .82 : .95;
    const yAnchor = usesPortrait ? .5 : width / height >= 2 ? .28 : .55;
    return {
      portrait: usesPortrait,
      fit,
      left: (sourceWidth * fit - width) * xAnchor,
      top: (sourceHeight * fit - height) * yAnchor,
    };
  }

  function setReveal(progress: number) {
    const travel = clamp((progress - .29) / .71);
    const film = filmFraming();
    const origin = film.portrait ? portraitRevealPoint : chargerScreen;
    const light = film.portrait ? portraitCanopyLight : canopyLight;
    const x = Math.min(width - 7, Math.max(7, origin[0] * film.fit - film.left));
    const y = Math.min(height - 7, Math.max(7, origin[1] * film.fit - film.top));
    const lightX = light[0] * film.fit - film.left;
    const lightY = light[1] * film.fit - film.top;
    const maxRadius = Math.hypot(Math.max(x,width-x),Math.max(y,height-y))+12;
    const radius = maxRadius * travel;
    const canopyDistance = Math.hypot(x-lightX,y-lightY);
    const edge = ramp(travel,0,.026)*(1-ramp(travel,.96,1));
    const bloom = edge * Math.max(0, 1-Math.abs(radius-canopyDistance)/42)**2;
    // The aperture extends beyond the viewport at completion. Remove the film
    // as soon as the feather clears the farthest corner, including subpixel scroll rounding.
    const coversViewport = radius >= maxRadius - 8;
    stage.dataset.handoff = travel === 0 ? 'film' : coversViewport ? 'world' : 'mask';
    stage.dataset.revealProgress = progress.toFixed(4);
    const values = {
      '--reveal-x': `${x}px`, '--reveal-y': `${y}px`,
      '--reveal-radius': `${radius}px`, '--edge-alpha': String(edge), '--edge-bloom': String(bloom),
      '--canopy-x': `${lightX}px`, '--canopy-y': `${lightY}px`,
      '--film-scale': String(1+.023*ease(travel)), '--film-brightness': String(1-.19*ease(travel)),
    };
    for (const [property,value] of Object.entries(values)) stage.style.setProperty(property,value);
  }

  function draw() {
    pending = 0;
    if (dead || !inView || document.hidden) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio,mobile.matches ? 1 : 1.2);
    const resized = w !== width || h !== height || dpr !== ratio;
    if (resized) {
      width=w; height=h; ratio=dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(width,height,false);
    }
    const open = story.dataset.worldOpen === 'true';
    const revealLength = mobile.matches ? .80/3.20 : 1.20/3.60;
    const revealProgress = open ? clamp(current/revealLength) : 0;
    setReveal(revealProgress);
    const p = open ? .105 + .895 * clamp((current-revealLength)/(1-revealLength)) : 0;
    if (!resized && p === lastRendered) return;
    lastRendered = p;
    pose(p);
    const energy = ramp(p,.47,.59)*(1-ramp(p,.69,.78));
    const pulse = 1+.09*Math.sin(p*60);
    activeWire.visible = tip.visible = energy > .01;
    activeWire.material.opacity = energy*.68*pulse;
    activeWire.geometry.setDrawRange(0,Math.max(0,Math.floor(ramp(p,.47,.65)*48))*48);
    tip.material.opacity = energy*.88*ramp(p,.61,.65);
    renderer.render(scene,camera);
    stage.dataset.worldProgress = p.toFixed(4);
    stage.dataset.drawCalls = String(renderer.info.render.calls);
    stage.dataset.worldTriangles = String(renderer.info.render.triangles);
  }

  function requestDraw() {
    if (!dead && !pending && inView && !document.hidden) pending = requestAnimationFrame(draw);
  }

  function seek(progress: number) {
    current = progress;
    const revealLength = mobile.matches ? .80/3.20 : 1.20/3.60;
    const open = story.dataset.worldOpen === 'true';
    const reveal = open ? clamp(progress/revealLength) : 0;
    const p = open ? .105 + .895*clamp((progress-revealLength)/(1-revealLength)) : 0;
    const introCopy = stage.querySelector<HTMLElement>('.hero-copy') ?? copy;
    stage.style.setProperty('--film-action-exit', String(ramp(reveal,0,.17)));
    stage.style.setProperty('--film-detail-exit', String(ramp(reveal,.035,.20)));
    stage.style.setProperty('--film-title-exit', String(ramp(reveal,.078,.276)));
    if (introCopy) introCopy.inert = reveal > .15;
    const chapter = p < .143 ? -1 : p < .414 ? 0 : p < .738 ? 1 : 2;
    chapters.show(open ? chapter : -1);
    requestDraw();
  }

  function onContextLost(event: Event) { event.preventDefault(); cleanup(); }
  function cleanup() {
    if (dead) return;
    dead = true;
    observer?.disconnect();
    view?.disconnect();
    trigger?.kill();
    scrub?.kill();
    cancelAnimationFrame(pending);
    document.removeEventListener('visibilitychange',requestDraw);
    canvas.removeEventListener('webglcontextlost',onContextLost);
    if (model) disposeModel(model);
    disposeModel(effects);
    chapters.dispose();
    backgroundTarget?.dispose();
    pmrem.dispose();
    light.shadow.map?.dispose();
    renderer.dispose();
    delete story.dataset.world;
    delete stage.dataset.handoff;
    delete stage.dataset.revealProgress;
    const introCopy = stage.querySelector<HTMLElement>('.hero-copy');
    if (introCopy) introCopy.inert = false;
  }

  signal.addEventListener('abort',cleanup,{once:true});
  try {
    const [station, hdr] = await Promise.all([
      new GLTFLoader().setDRACOLoader(draco).loadAsync(media('station-world/kvolt-station.glb')),
      new EXRLoader().loadAsync(media('station-world/night-reflections.exr')).catch(() => undefined),
    ]);
    if (dead) {
      disposeModel(station.scene);
      hdr?.dispose();
      return cleanup;
    }
    model = station.scene;
    model.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const name = obj.name + (obj.parent?.name ?? '');
      obj.castShadow = !/Forecourt|Plants/.test(name);
      obj.receiveShadow = true;
      for (const mat of (Array.isArray(obj.material) ? obj.material : [obj.material])) {
        if (!(mat instanceof MeshStandardMaterial)) continue;
        if (mat.name.startsWith('Desaturated local foliage')) {
          mat.color.set(sceneColor(`foliage-${Number(mat.name.at(-1)) || 0}`));
          mat.roughness = .94;
        }
        if (/concrete forecourt|approach tarmac/.test(mat.name)) {
          mat.color.set(mat.name.includes('tarmac') ? sceneColor('tarmac') : sceneColor('concrete'));
          mat.envMapIntensity = .46;
        }
      }
    });
    scene.add(model);
    if (hdr) {
      backgroundTarget = pmrem.fromEquirectangular(hdr);
      scene.environment = backgroundTarget.texture;
      scene.environmentIntensity = .34;
      scene.environmentRotation.y = 2.06;
      hdr.dispose();
    }
    camera.position.copy(entry);
    camera.quaternion.copy(entryRotation);
    await renderer.compileAsync(scene,camera);
    if (dead) return cleanup;
    draw();
    gsap.registerPlugin(ScrollTrigger);
    story.dataset.world = 'active';
    const scroll = {progress:0};
    scrub = gsap.to(scroll, {
      progress:1, duration:1, ease:'none', paused:true,
      onUpdate: () => seek(scroll.progress),
    });
    trigger = ScrollTrigger.create({
      trigger: story, start:'top top', end:'bottom bottom',
      scrub:true, animation:scrub,
      onRefresh: ({progress}) => seek(progress),
    });
    observer = new ResizeObserver(() => {trigger?.refresh();requestDraw();});
    observer.observe(stage);
    observer.observe(story);
    view = new IntersectionObserver(([entry]) => {
      inView=entry.isIntersecting;
      if(inView) requestDraw();
    },{rootMargin:'50px'});
    view.observe(story);
    document.addEventListener('visibilitychange',requestDraw);
    canvas.addEventListener('webglcontextlost',onContextLost);
    seek(trigger.progress);
    return cleanup;
  } catch (error) {
    cleanup();
    throw error;
  } finally {
    draco.dispose();
  }
}

