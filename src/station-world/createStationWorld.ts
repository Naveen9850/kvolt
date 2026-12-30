import {
  ACESFilmicToneMapping, BackSide, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry,
  DirectionalLight, DoubleSide, Float32BufferAttribute, FogExp2, Group,
  HemisphereLight, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  MeshPhysicalMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Quaternion, Raycaster, Scene, ShaderMaterial, SphereGeometry,
  SRGBColorSpace, TextureLoader, TubeGeometry, Uint8BufferAttribute, Vector2, Vector3,
  WebGLRenderer, PCFShadowMap,
} from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PMREMGenerator, type Object3D, type Material, Texture } from 'three';
import { clamp, driveStart, ramp, stationProgress } from './stationTimeline';
import { createPullback, smoothCarNormals, stationPixelRatio } from './wideShot';
import { optimizeStationLighting, type PavementLighting } from './stationLighting';
import decoder from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import wrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

const media = (path: string) => `${import.meta.env.BASE_URL}media/${path}`;
const profile = import.meta.env.DEV || import.meta.env.MODE === 'profile';
const mix = (a: number,b: number,t: number) => a + (b-a)*t;
const filmWidth = 3392;
const filmHeight = 1920;
const chargerScreen = [2772,1060] as const;
const portraitFilmWidth = 480;
const portraitFilmHeight = 864;
// The mobile film crops out the dispenser. Start the reveal on the lit pier.
const portraitRevealPoint = [414, 395] as const;
const entryFov = 2 * Math.atan(filmHeight / 6400) * 180 / Math.PI;
const fromBlender = (x: number, y: number, z: number) => new Vector3(x,z,-y);
const entryRotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  fromBlender(.708109,.703597,.059432), fromBlender(.003029,-.087195,.996187),
  fromBlender(.706096,-.705229,-.063875),
));
const entry = fromBlender(17.503269,-17.902066,.95);
const foliageDetailEnd = .19;
const cameraStops = [
  { at: .105, position: entry, target: new Vector3(), fov: entryFov, key: 2.25, glow: .34 },
  { at: .35, position: new Vector3(15.2,2.03,9.75), target: new Vector3(11.1,1.40,5.27), fov: 45, key: 1.75, glow: .58 },
  { at: .65, position: new Vector3(17.05,1.79,10.95), target: new Vector3(13.08,1.10,10.60), fov: 47, key: 1.5, glow: .85 },
];

function referenceRay() {
  const reference = new PerspectiveCamera(entryFov, filmWidth / filmHeight);
  reference.position.copy(entry);
  reference.quaternion.copy(entryRotation);
  reference.updateMatrixWorld();
  const ray = new Raycaster();
  const ndc = new Vector2();
  // Restore the uncropped film coordinates from the 1440 × 900 reference capture.
  const filmFit = 900 / filmHeight;
  const crop = (filmWidth * filmFit - 1440) * .95;
  return (x: number, y: number) => {
    ndc.set(2 * (x + crop) / (filmWidth * filmFit) - 1, 1 - y / 450);
    ray.setFromCamera(ndc, reference);
    return ray;
  };
}

function fitHeadlamps(model: Object3D) {
  const body = model.getObjectByName('Sourced_car_Body');
  if (!body) return;
  model.updateMatrixWorld(true);
  const rayAt = referenceRay();
  const surface = (x: number, y: number) => {
    const ray = rayAt(x, y);
    const hit = ray.intersectObject(body, true)[0];
    return hit && hit.point.addScaledVector(ray.ray.direction, -.024);
  };
  const paths = [
    [[288, 635], [303, 630], [320, 617]],
    [[565, 643], [583, 645], [618, 642], [648, 633], [669, 623]],
  ];
  const vertices: number[] = [];
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [x0, y0] = path[i - 1];
      const [x1, y1] = path[i];
      const steps = Math.ceil((x1 - x0) / 3);
      let previous: ReturnType<typeof surface>[] = [];
      for (let step = 0; step <= steps; step++) {
        const t = step / steps;
        const x = mix(x0, x1, t);
        const y = mix(y0, y1, t);
        const next = [surface(x, y - 2.5), surface(x, y + 2.5)];
        const [a, b] = previous;
        const [c, d] = next;
        if (a && b && c && d && a.distanceTo(c) < .12 && b.distanceTo(d) < .12) {
          for (const point of [a, b, c, b, d, c]) vertices.push(point.x, point.y, point.z);
        }
        previous = next;
      }
    }
  }
  if (!vertices.length) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  const lamp = new Mesh(geometry, new MeshBasicMaterial({
    color: new Color('#effbff').multiplyScalar(2.7),
    side: DoubleSide,
  }));
  model.add(lamp);
}

function addCanopyLights(model: Object3D) {
  const rayAt = referenceRay();
  const landmarks = [
    [585, 365], [680, 333], [738, 360], [787, 367], [825, 363],
    [721, 407], [602, 429], [684, 434], [629, 467], [668, 467],
    [718, 465], [802, 444], [819, 398], [858, 407], [911, 392],
    [966, 399], [973, 348],
  ];
  const lamps = new InstancedMesh(
    new SphereGeometry(.027, 8, 6),
    new MeshBasicMaterial({color: new Color('#cceff2').multiplyScalar(3.6)}),
    landmarks.length,
  );
  const leads = new InstancedMesh(
    new CylinderGeometry(.003, .003, .42, 4),
    new MeshBasicMaterial({color: '#61827c', transparent: true, opacity: .35, depthWrite: false}),
    landmarks.length,
  );
  const transform = new Matrix4();
  const point = new Vector3();
  landmarks.forEach(([x, y], index) => {
    const {ray} = rayAt(x, y);
    const depth = 4.15 + (index % 3) * .26;
    ray.at((depth - ray.origin.z) / ray.direction.z, point);
    lamps.setMatrixAt(index, transform.makeTranslation(point.x, point.y, point.z));
    leads.setMatrixAt(index, transform.makeTranslation(point.x, point.y + .21, point.z));
  });
  model.add(lamps, leads);
}

function addLeafTones(mesh: Mesh) {
  const position = mesh.geometry.getAttribute('position');
  const shades = new Uint8Array(position.count * 3);
  // Modulate the existing leaf pigments with a stable, neutral variation.
  // Vertex colours keep the detail inexpensive on both foliage meshes.
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const cluster = Math.sin(.63 * x + .31 * z) * Math.cos(.74 * y - .42 * z);
    const spray = Math.cos(1.42 * x + 1.17 * y - .68 * z);
    const shade = Math.round(238 + cluster * 12 + spray * 5);
    shades.fill(shade, i * 3, i * 3 + 3);
  }
  mesh.geometry.setAttribute('color', new Uint8BufferAttribute(shades, 3, true));
}

function disposeModel(root: Object3D) {
  const disposed = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    if (object instanceof InstancedMesh) object.dispose();
    object.geometry.dispose();
    for (const mat of (Array.isArray(object.material) ? object.material : [object.material])) {
      if (disposed.has(mat)) continue;
      for (const [slot, val] of Object.entries(mat)) {
        if (slot !== 'envMap' && val instanceof Texture) textures.add(val);
      }
      mat.dispose();
      disposed.add(mat);
    }
  });
  for (const texture of textures) texture.dispose();
}

type WorldHooks = {
  progress: () => number;
  ready: () => void;
  lost: () => void;
  failed: (error: unknown) => void;
};

export async function createStationWorld(canvas: HTMLCanvasElement, stage: HTMLElement, story: HTMLElement, signal: AbortSignal, hooks: WorldHooks) {
  const startedAt = profile ? performance.now() : 0;
  const styles = getComputedStyle(stage);
  const sceneColor = (name: string) => styles.getPropertyValue(`--scene-${name}`).trim();
  const renderer = new WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
  const scene = new Scene();
  scene.fog = new FogExp2('#101d29', .010);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.info.autoReset = !profile;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const camera = new PerspectiveCamera(entryFov, filmWidth / filmHeight, .08, 215);
  // These scene-linear stops are calibrated after the same display transform as the station.
  const sky = new Mesh(new SphereGeometry(165, 24, 16), new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      zenith: {value: new Color(.0073, .0207, .0346)},
      horizon: {value: new Color(.0327, .0670, .0935)},
      groundHaze: {value: scene.fog.color},
      pullback: {value: 0},
    },
    vertexShader: `
      varying vec3 skyDirection;
      void main() {
        skyDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 zenith;
      uniform vec3 horizon;
      uniform vec3 groundHaze;
      uniform float pullback;
      varying vec3 skyDirection;
      void main() {
        vec3 direction = normalize(skyDirection);
        float band = sin(12.0 * direction.x + 4.0 * direction.z) * sin(8.0 * direction.y + 7.0 * direction.z);
        float elevation = direction.y + pullback * (.055 + .019 * band);
        vec3 sky = mix(horizon, zenith, smoothstep(.035, .30, elevation));
        float haze = 1.0 - smoothstep(-.01, .085, direction.y);
        gl_FragColor = vec4(mix(sky, groundHaze, .72 * pullback * haze), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  // Keep native antialiasing on devices that cannot multisample an HDR buffer.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const hdrSamples: Int32Array = renderer.extensions.has('EXT_color_buffer_float')
    ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
    : new Int32Array();
  const hdrMultisampling = [...hdrSamples].filter((count) => count >= 2).sort((a,b) => a-b)[0] ?? 0;
  const nativeMultisampling: number = gl.getParameter(gl.SAMPLES);
  const nativeHasAntialiasing = nativeMultisampling >= 2;
  const composer = hdrMultisampling ? new EffectComposer(renderer) : undefined;
  const bloom = composer && new UnrealBloomPass(new Vector2(1,1), .048, .09, 1.18);
  const output = composer && new OutputPass();
  if (composer && bloom && output) {
    composer.renderTarget1.samples = composer.renderTarget2.samples = hdrMultisampling;
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(bloom);
    composer.addPass(output);
  }

  const portrait = matchMedia('(orientation: portrait)');
  const mobile = matchMedia('(max-width: 820px)');
  const light = new DirectionalLight('#fffae9', 2.25);
  light.position.set(15,11,19);
  light.target.position.set(7,0,6);
  light.castShadow = true;
  Object.assign(light.shadow.camera, {left:-26,right:26,top:22,bottom:-22,near:.25,far:59});
  light.shadow.mapSize.set(2048,2048);
  light.shadow.normalBias = .032;
  light.shadow.bias = -.00022;
  light.shadow.intensity = .70;
  const ambient = new HemisphereLight('#b1c5da','#787565',1.05);
  scene.add(light, light.target, ambient);
  const bays = [new PointLight('#a4e397',46,13,2), new PointLight('#f5f0dc',74,14,2)];
  bays[0].position.set(10.56,3.2,4.60);
  bays[1].position.set(10.5,3.65,9.5);
  scene.add(...bays);
  const reflected = new DirectionalLight('#c4d9ef',.65);
  reflected.position.set(12,6,26);
  scene.add(reflected);
  const soffitWash = new PointLight('#eeefce', 11, 7, 2);
  soffitWash.position.set(1.5, 3.2, 3.2);
  const edgeWash = new PointLight('#9ce98b', 10, 8, 2);
  edgeWash.position.set(9.4, 3.6, 3.8);
  const forecourtWash = new PointLight('#f6f2e3', 13, 7, 2);
  forecourtWash.position.set(8.9, 1.9, 12.5);
  scene.add(soffitWash, edgeWash, forecourtWash);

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
  const contactShadow = new Mesh(new PlaneGeometry(3.15, 5.3), new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { strength: { value: 0 } },
    vertexShader: `
      varying vec2 contactUv;
      void main() {
        contactUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float strength;
      varying vec2 contactUv;
      void main() {
        vec2 p = abs(contactUv * 2.0 - 1.0);
        float footprint = length(p * p);
        gl_FragColor = vec4(0.0, 0.0, 0.0, strength * (1.0 - smoothstep(.16, .96, footprint)));
      }
    `,
  }));
  contactShadow.position.set(12.89, .115, 12.87);
  contactShadow.rotation.set(-Math.PI / 2, .272, 0, 'YXZ');
  contactShadow.visible = false;
  effects.add(contactShadow);
  scene.add(effects);
  activeWire.visible = tip.visible = false;

  const draco = new DRACOLoader().setDecoderPath({js: wrapper, wasm: decoder});
  draco.setWorkerLimit(2);
  const stationLoader = new GLTFLoader().setDRACOLoader(draco);
  let pmrem = new PMREMGenerator(renderer);
  let reflectionSource: Texture | undefined;
  let pavementLighting: PavementLighting | undefined;
  let reflectionDirty = false;
  const reflectionMaterials: MeshStandardMaterial[] = [];
  let backgroundTarget: ReturnType<PMREMGenerator['fromEquirectangular']> | undefined;
  let model: Object3D | undefined;
  let foliage: Object3D | undefined;
  let wideFoliage: Object3D | undefined;
  let foliageTask: Promise<void> | undefined;
  let carPaint: MeshPhysicalMaterial | undefined;
  let pavement: MeshStandardMaterial | undefined;
  const nightFinishes: {
    material: MeshStandardMaterial;
    base: Color;
    finish: Color;
    emission: number;
    lift: number;
  }[] = [];
  const finishGrades: Record<string, [string, number]> = {
    'KVolt deep green steel': ['#188752', .12],
    'KVolt emerald enamel': ['#218857', .08],
    'Porcelain enamel white': ['#f5f6ef', .13],
    'Satin pearl soffit': ['#c2c8bc', .21],
    'Warm white overhead diffuser': ['#fffef8', .35],
    'Dark fine-grain approach tarmac': ['#747b77', 0],
    'Honed concrete forecourt': ['#c2c4b9', 0],
  };
  let ridge: MeshStandardMaterial | undefined;
  let observer: ResizeObserver | undefined;
  let view: IntersectionObserver | undefined;
  let pending = 0;
  let dead = false;
  let initialized = false;
  let contextLost = false;
  let presented = false;
  let inView = true;
  let width = 0;
  let height = 0;
  let layoutWidth = 0;
  let layoutHeight = 0;
  let ratio = 0;
  let current = 0;
  let lastRendered = -1;
  let lastReveal = -1;
  let presentedFrames = 0;
  let bloomIsWide = false;
  let settleTimer = 0;
  let lastMotionFrame = 0;
  let frameAverage = 16.7;
  let qualityTier = 0;
  let slowFrames = 0;
  let fastFrames = 0;
  let lastQualityChange = 0;
  let lastRenderMode: 'hdr-bloom' | 'hdr' | 'native' | undefined;
  const aimCamera = new PerspectiveCamera();
  const rotations = cameraStops.map((stop,index) => {
    if (!index) return entryRotation;
    aimCamera.position.copy(stop.position);
    aimCamera.lookAt(stop.target);
    return aimCamera.quaternion.clone();
  });
  const close = cameraStops[cameraStops.length - 1];
  const pullback = createPullback(close.position, rotations[rotations.length - 1]);

  function pose(p: number) {
    const pull = ramp(p, close.at, .94);
    let focus: number;
    if (p > close.at) {
      camera.clearViewOffset();
      camera.aspect = width / height;
      pullback(camera, pull, portrait.matches);
      light.intensity = mix(close.key, 2.05, pull);
      focus = mix(close.glow, .43, pull);
    } else {
      const endIndex = Math.max(1, cameraStops.findIndex((stop) => p <= stop.at));
      const a = cameraStops[endIndex - 1];
      const b = cameraStops[endIndex];
      const t = ramp(p,a.at,b.at);
      camera.position.lerpVectors(a.position,b.position,t);
      camera.quaternion.slerpQuaternions(rotations[endIndex - 1],rotations[endIndex],t);
      camera.fov = mix(a.fov,b.fov,t) + (portrait.matches ? 13*ramp(p,.105,.23) : 0);
      light.intensity = mix(a.key,b.key,t);
      focus = mix(a.glow,b.glow,t);
    }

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
      if (camera.view?.enabled) camera.clearViewOffset();
      camera.aspect = width/height;
      camera.updateProjectionMatrix();
    }
    bays[0].intensity = 12+focus*51;
    bays[1].intensity = 30+focus*60;
    // Blend out of the hero's matched lighting after the circular reveal.
    const grade = ramp(p, .115, .57);
    ambient.intensity = 1.05 + .37 * grade;
    reflected.intensity = mix(.65, .87, pull) + .26 * grade;
    for (const { material, base, finish, emission, lift } of nightFinishes) {
      material.color.copy(base).lerp(finish, grade);
      material.emissiveIntensity = emission + lift * grade;
    }
    soffitWash.position.set(mix(1.5, -4.8, pull), mix(3.2, 3.95, pull), mix(3.2, 3.8, pull));
    soffitWash.intensity = mix(11, 23, pull);
    soffitWash.distance = mix(7, 10, pull);
    forecourtWash.intensity = mix(13, 9, pull);
    if (pavementLighting) pavementLighting.frame.value = pull > 0 ? 1 + pull : clamp((focus - .34) / .51);
    if (pavement) {
      pavement.roughness = mix(.51, .68, pull);
      if (pavement instanceof MeshPhysicalMaterial) {
        pavement.clearcoat = mix(.05, .015, pull);
        pavement.specularIntensity = mix(1, .62, pull);
      }
    }
    if (ridge) ridge.opacity = 1 - ramp(p, close.at, driveStart);
    contactShadow.visible = p >= .105;
    contactShadow.material.uniforms.strength.value = mix(.18, .34, pull);
    if (carPaint) {
      carPaint.roughness = mix(.39, .45, pull);
      carPaint.clearcoatRoughness = mix(.26, .36, pull);
      carPaint.envMapIntensity = mix(.39, .53, pull) + .10 * grade;
    }
    if (foliage && wideFoliage) {
      wideFoliage.visible = p >= foliageDetailEnd;
      foliage.visible = !wideFoliage.visible;
    }
    sky.position.copy(camera.position);
    sky.material.uniforms.pullback.value = pull;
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
    const x = Math.min(width - 7, Math.max(7, origin[0] * film.fit - film.left));
    const y = Math.min(height - 7, Math.max(7, origin[1] * film.fit - film.top));
    const maxRadius = Math.hypot(Math.max(x,width-x),Math.max(y,height-y))+12;
    const radius = maxRadius * travel;
    // The aperture extends beyond the viewport at completion. Remove the film
    // as soon as the feather clears the farthest corner, including subpixel scroll rounding.
    const coversViewport = radius >= maxRadius - 8;
    stage.dataset.handoff = travel === 0 ? 'film' : coversViewport ? 'world' : 'mask';
    if (profile) stage.dataset.revealProgress = progress.toFixed(4);
    const values = {
      '--reveal-x': `${x}px`, '--reveal-y': `${y}px`,
      '--reveal-radius': `${radius}px`,
    };
    for (const [property,value] of Object.entries(values)) stage.style.setProperty(property,value);
  }

  function prepareReflections() {
    if (reflectionDirty && reflectionSource) {
      reflectionDirty = false;
      backgroundTarget?.dispose();
      backgroundTarget = pmrem.fromEquirectangular(reflectionSource);
      scene.environment = backgroundTarget.texture;
      scene.environmentIntensity = .34;
      scene.environmentRotation.y = 2.06;
      for (const mat of reflectionMaterials) {
        mat.envMap = backgroundTarget.texture;
        mat.envMapRotation.copy(scene.environmentRotation);
      }
    }
  }

  function draw(now = performance.now()) {
    pending = 0;
    if (dead || contextLost || !inView || document.hidden) return;
    prepareReflections();
    const w = layoutWidth, h = layoutHeight;
    if (!w || !h) return;
    const open = story.dataset.worldOpen === 'true';
    const { reveal, camera: cameraProgress } = stationProgress(current, mobile.matches);
    const revealProgress = open ? reveal : 0;
    const p = open ? cameraProgress : 0;
    const poseProgress = Math.min(p, .94);
    const wide = p >= driveStart;
    const visible = revealProgress > .29;
    const settled = settleTimer === 0;
    // A resolved HDR framebuffer costs substantially more than native MSAA on
    // mobile tile renderers. Keep edge antialiasing and the existing display transform.
    const useHdr = Boolean(composer) && (!mobile.matches || !nativeHasAntialiasing);
    const rasterTier = useHdr ? (nativeHasAntialiasing ? 3 : 2) : 1;
    if (visible && !settled && poseProgress !== lastRendered) {
      const interval = now - lastMotionFrame;
      if (lastMotionFrame) {
        frameAverage = mix(frameAverage, Math.min(interval, 120), .16);
        const frameBudget = useHdr && qualityTier === 0 ? 18 : 22;
        slowFrames = interval > 60 ? slowFrames + 2 : frameAverage > frameBudget ? slowFrames + 1 : 0;
        fastFrames = frameAverage < 18 ? fastFrames + 1 : 0;
        const reduce = slowFrames >= 4 && qualityTier < rasterTier && now - lastQualityChange > 240;
        const recover = fastFrames >= 28 && qualityTier > 0 && now - lastQualityChange > 1000;
        if (reduce || recover) {
          qualityTier += reduce ? 1 : -1;
          lastQualityChange = now;
          slowFrames = fastFrames = 0;
          frameAverage = 16.7;
        }
      }
      lastMotionFrame = now;
    }
    const renderMode = !useHdr || (!settled && nativeHasAntialiasing && qualityTier >= 2)
      ? 'native' : settled || qualityTier === 0 ? 'hdr-bloom' : 'hdr';
    const dpr = visible ? stationPixelRatio(w, h, mobile.matches, settled, qualityTier >= rasterTier)
      : Math.min(devicePixelRatio,mobile.matches ? 1 : 1.2);
    const resized = w !== width || h !== height || dpr !== ratio;
    const revealChanged = resized || revealProgress !== lastReveal;
    if (resized) {
      if (ratio !== dpr) {
        ratio = dpr;
        renderer.setPixelRatio(dpr);
        composer?.setPixelRatio(dpr);
      }
      width=w; height=h;
      renderer.setSize(width,height,false);
      composer?.setSize(width,height);
    }
    if (bloom && (resized || bloomIsWide !== wide)) {
      // The wide shot needs sharp scene edges; the soft halo can use fewer samples.
      const bloomScale = wide ? .62 : .71;
      bloom.setSize(width * ratio * bloomScale, height * ratio * bloomScale);
      bloomIsWide = wide;
    }
    if (bloom) bloom.enabled = renderMode === 'hdr-bloom';
    if (!resized && poseProgress === lastRendered && renderMode === lastRenderMode) {
      if (revealChanged) {
        setReveal(revealProgress);
        lastReveal = revealProgress;
      }
      if (profile) {
        const progress = p.toFixed(4);
        if (stage.dataset.worldProgress !== progress) stage.dataset.worldProgress = progress;
      }
      return;
    }
    lastRendered = poseProgress;
    lastRenderMode = renderMode;
    pose(poseProgress);
    const energy = ramp(p,.47,.59)*(1-ramp(p,.69,.78));
    const pulse = 1+.09*Math.sin(p*60);
    activeWire.visible = tip.visible = energy > .01;
    activeWire.material.opacity = energy*.68*pulse;
    activeWire.geometry.setDrawRange(0,Math.max(0,Math.floor(ramp(p,.47,.65)*48))*48);
    tip.material.opacity = energy*.88*ramp(p,.61,.65);
    if (profile) renderer.info.reset();
    if (composer && renderMode !== 'native') composer.render();
    else renderer.render(scene,camera);
    if (revealChanged) {
      setReveal(revealProgress);
      lastReveal = revealProgress;
    }
    if (profile) {
      stage.dataset.worldProgress = p.toFixed(4);
      stage.dataset.worldFrame = String(++presentedFrames);
      if (resized || !presented) stage.dataset.renderScale = ratio.toFixed(3);
      if (stage.dataset.renderMode !== renderMode) {
        stage.dataset.renderMode = renderMode;
        stage.dataset.renderSamples = String(renderMode === 'native' ? nativeMultisampling : hdrMultisampling);
      }
      const calls = String(renderer.info.render.calls);
      const triangles = String(renderer.info.render.triangles);
      if (stage.dataset.drawCalls !== calls) stage.dataset.drawCalls = calls;
      if (stage.dataset.worldTriangles !== triangles) stage.dataset.worldTriangles = triangles;
    }
    if (!presented) {
      presented = true;
      if (profile) {
        stage.dataset.worldInitMs = String(Math.round(performance.now() - startedAt));
        stage.dataset.worldTextures = String(renderer.info.memory.textures);
        stage.dataset.worldGeometries = String(renderer.info.memory.geometries);
      }
      hooks.ready();
    }
  }

  function renderFrame(now?: number) {
    try { draw(now); }
    catch (error) { cleanup(); hooks.failed(error); }
  }

  function requestDraw() {
    if (initialized && !dead && !contextLost && !pending && inView && !document.hidden) {
      pending = requestAnimationFrame(renderFrame);
    }
  }

  function seek(progress: number, now?: number) {
    const moving = progress !== current;
    current = progress;
    const open = story.dataset.worldOpen === 'true';
    const reveal = open ? stationProgress(progress, mobile.matches).reveal : 0;
    if (reveal > .29 && moving) {
      clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = 0;
        lastMotionFrame = 0;
        frameAverage = 16.7;
        slowFrames = fastFrames = 0;
        requestDraw();
      }, 220);
    }
    // The scroll timeline is already running in the display callback. Draw the
    // current pose there instead of scheduling it one refresh later.
    if (now !== undefined && initialized && !dead && !contextLost && inView && !document.hidden) {
      cancelAnimationFrame(pending);
      renderFrame(now);
    } else requestDraw();
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    contextLost = true;
    presented = false;
    cancelAnimationFrame(pending);
    pending = 0;
    hooks.lost();
  }

  function onContextRestored() {
    contextLost = false;
    lastRendered = -1;
    if (reflectionSource) {
      pmrem.dispose();
      pmrem = new PMREMGenerator(renderer);
      reflectionDirty = true;
    }
    renderer.shadowMap.needsUpdate = true;
    requestDraw();
  }

  function cleanup() {
    if (dead) return;
    dead = true;
    observer?.disconnect();
    view?.disconnect();
    cancelAnimationFrame(pending);
    clearTimeout(settleTimer);
    document.removeEventListener('visibilitychange',requestDraw);
    window.visualViewport?.removeEventListener('resize', requestDraw);
    canvas.removeEventListener('webglcontextlost',onContextLost);
    canvas.removeEventListener('webglcontextrestored',onContextRestored);
    signal.removeEventListener('abort', cleanup);
    draco.dispose();
    if (model) disposeModel(model);
    disposeModel(effects);
    disposeModel(sky);
    backgroundTarget?.dispose();
    reflectionSource?.dispose();
    pavementLighting?.atlas.dispose();
    pmrem.dispose();
    light.shadow.map?.dispose();
    bloom?.dispose();
    output?.dispose();
    composer?.dispose();
    renderer.dispose();
    delete stage.dataset.handoff;
    if (profile) {
      delete stage.dataset.revealProgress;
      delete stage.dataset.renderScale;
      delete stage.dataset.renderMode;
      delete stage.dataset.renderSamples;
      delete stage.dataset.worldProgress;
      delete stage.dataset.worldFrame;
      delete stage.dataset.worldInitMs;
      delete stage.dataset.worldAssetMs;
      delete stage.dataset.worldDecodeMs;
      delete stage.dataset.worldCompileMs;
      delete stage.dataset.drawCalls;
      delete stage.dataset.worldTriangles;
      delete stage.dataset.worldTextures;
      delete stage.dataset.worldGeometries;
    }
  }

  async function loadStation(path: string) {
    const url = media(`station-world/${path}`);
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`Station asset returned HTTP ${response.status} (${path})`);
    const bytes = await response.arrayBuffer();
    if (profile) stage.dataset.worldAssetMs = String(Math.round(performance.now() - startedAt));
    if (signal.aborted) throw signal.reason;
    const startDecode = profile ? performance.now() : 0;
    const result = await stationLoader.parseAsync(bytes, url.slice(0, url.lastIndexOf('/') + 1));
    if (profile && !dead) stage.dataset.worldDecodeMs = String(Math.round(performance.now() - startDecode));
    return result;
  }

  function loadOptionalTexture(task: Promise<Texture>) {
    return new Promise<Texture | undefined>((resolve) => {
      let closed = false;
      const finish = (texture?: Texture) => {
        if (closed) { texture?.dispose(); return; }
        closed = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(texture);
      };
      const abort = () => finish();
      const timer = window.setTimeout(abort, 2200);
      signal.addEventListener('abort', abort, { once: true });
      task.then(finish, abort);
    });
  }

  signal.addEventListener('abort',cleanup,{once:true});
  canvas.addEventListener('webglcontextlost',onContextLost);
  canvas.addEventListener('webglcontextrestored',onContextRestored);
  try {
    const reflectionTask = loadOptionalTexture(new EXRLoader().loadAsync(media('station-world/night-reflections.exr'))).then((texture) => {
      if (dead) texture?.dispose();
      else reflectionSource = texture;
    });
    const pavementTask = loadOptionalTexture(new TextureLoader().loadAsync(media('station-world/pavement-lighting.png'))).then((texture) => {
      if (dead) { texture?.dispose(); return; }
      if (!texture) return;
      texture.flipY = false;
      texture.minFilter = texture.magFilter = LinearFilter;
      texture.generateMipmaps = false;
      pavementLighting = { atlas: texture, frame: { value: 0 } };
    });
    let compactModel = mobile.matches;
    const station = await loadStation(compactModel ? 'kvolt-station-mobile.glb' : 'kvolt-station.glb').catch((error) => {
      if (!compactModel || dead) throw error;
      compactModel = false;
      if (import.meta.env.DEV) console.warn('[Kvolt 3D] Mobile model failed; loading the shared model.', error);
      return loadStation('kvolt-station.glb');
    });
    if (dead) {
      disposeModel(station.scene);
      return;
    }
    model = station.scene;
    await Promise.all([reflectionTask, pavementTask]);
    if (dead) return;
    foliage = model.getObjectByName('Plants');
    const calibrated = new Set<Material>();
    optimizeStationLighting(line.material, false);
    const anisotropy = renderer.capabilities.getMaxAnisotropy();
    const filter = (texture: Texture | null, samples: number) => {
      if (!texture) return;
      texture.anisotropy = Math.max(1, Math.min(anisotropy, samples));
      texture.minFilter = LinearMipmapLinearFilter;
    };
    model.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      const name = obj.name + (obj.parent?.name ?? '');
      obj.castShadow = !/Forecourt|Plants/.test(name);
      obj.receiveShadow = true;
      for (const mat of (Array.isArray(obj.material) ? obj.material : [obj.material])) {
        if (!(mat instanceof MeshStandardMaterial) || calibrated.has(mat)) continue;
        calibrated.add(mat);
        const ground = /concrete forecourt|approach tarmac/.test(mat.name);
        const highlight = /graphite clearcoat|tinted glazing|display glass|polycarbonate|stainless steel/.test(mat.name);
        optimizeStationLighting(mat, highlight, ground ? pavementLighting : undefined);
        if (mat.name.startsWith('Desaturated local foliage')) {
          mat.color.set(sceneColor(`foliage-${Number(mat.name.at(-1)) || 0}`));
          mat.roughness = .94;
          mat.vertexColors = true;
          addLeafTones(obj);
        }
        if (ground) {
          const tarmac = mat.name.includes('tarmac');
          mat.color.set(tarmac ? '#626862' : '#b7b8aa');
          mat.roughness = tarmac ? .51 : .54;
          if (tarmac) pavement = mat;
          mat.envMapIntensity = tarmac ? .14 : .30;
          filter(mat.map, 8);
          filter(mat.normalMap, 8);
          if (mat instanceof MeshPhysicalMaterial) mat.clearcoat = tarmac ? .05 : .10;
        }
        switch (mat.name) {
          case 'Far ridge at dusk':
            // Fade the close-up ridge card into the trees before the foliage LOD switches.
            mat.transparent = true;
            mat.depthWrite = false;
            ridge = mat;
            break;
          case 'Official KVolt emblem, color':
          case 'Official KVolt emblem, pearl':
            filter(mat.map, 4);
            break;
          case 'Satin pearl soffit':
            mat.color.set('#a4a997');
            mat.emissive.set('#555d4e');
            mat.emissiveIntensity = .68;
            break;
          case 'Anthracite structural steel':
            mat.emissive.set('#555a48');
            mat.emissiveIntensity = .32;
            break;
          case 'Porcelain enamel white':
            mat.color.set('#e5e4d8');
            mat.emissive.set('#c4c4bf');
            mat.emissiveIntensity = .33;
            break;
          case 'KVolt deep green steel':
            mat.color.set('#0e4124');
            mat.emissive.set('#1f5224');
            mat.emissiveIntensity = .13;
            break;
          case 'Emerald LED diffuser':
            // Scene-linear emission, fitted to the green core after the ACES shoulder.
            mat.emissive.setRGB(.015, 1.50, .335);
            mat.emissiveIntensity = 1;
            break;
          case 'Warm white overhead diffuser':
            mat.emissive.set('#fffef8');
            mat.emissiveIntensity = 3.1;
            break;
          case 'Charge status glass':
            mat.emissive.set('#8cefa5');
            mat.emissiveIntensity = 3.0;
            break;
          case 'KVolt graphite clearcoat':
            mat.color.set('#c6e0f8');
            mat.metalness = .33;
            mat.roughness = .39;
            mat.emissiveIntensity = 1.4;
            mat.envMapIntensity = .39;
            if (mat instanceof MeshPhysicalMaterial) {
              mat.clearcoat = .32;
              mat.clearcoatRoughness = .26;
              carPaint = mat;
            }
            break;
          case 'Sourced car tinted glazing':
            mat.color.set('#202936');
            mat.envMapIntensity = .24;
            mat.roughness = .29;
            break;
        }
        const finish = finishGrades[mat.name];
        if (finish) {
          const [color, lift] = finish;
          nightFinishes.push({ material: mat, base: mat.color.clone(),
            finish: new Color(color), emission: mat.emissiveIntensity, lift });
        }
        if (mat.envMapIntensity !== 1) reflectionMaterials.push(mat);
      }
    });
    smoothCarNormals(model);
    fitHeadlamps(model);
    addCanopyLights(model);
    scene.add(model);
    reflectionDirty = Boolean(reflectionSource);
    camera.position.copy(entry);
    camera.quaternion.copy(entryRotation);
    const startCompile = profile ? performance.now() : 0;
    if (!contextLost) {
      prepareReflections();
      renderer.compile(scene,camera);
    }
    if (profile) stage.dataset.worldCompileMs = String(Math.round(performance.now() - startCompile));
    initialized = true;
    current = hooks.progress();
    layoutWidth = stage.clientWidth;
    layoutHeight = stage.clientHeight;
    renderFrame();
    if (dead) return;
    observer = new ResizeObserver(([{contentRect}]) => {
      layoutWidth = Math.round(contentRect.width);
      layoutHeight = Math.round(contentRect.height);
      requestDraw();
    });
    observer.observe(stage);
    view = new IntersectionObserver(([entry]) => {
      inView=entry.isIntersecting;
      if(inView) requestDraw();
    },{rootMargin:'50px'});
    view.observe(story);
    document.addEventListener('visibilitychange',requestDraw);
    window.visualViewport?.addEventListener('resize', requestDraw);
    if (foliage && !compactModel) {
      const originalMaterials = new Map([...calibrated].map((mat) => [mat.name, mat]));
      foliageTask = stationLoader.loadAsync(media('station-world/foliage-wide.glb')).then(({scene: detail}) => {
        if (!model || dead) {
          disposeModel(detail);
          return;
        }
        detail.traverse((obj) => {
          if (!(obj instanceof Mesh) || Array.isArray(obj.material)) return;
          obj.receiveShadow = true;
          if (obj.material.name.startsWith('Desaturated local foliage')) addLeafTones(obj);
          const original = originalMaterials.get(obj.material.name);
          if (original) {
            obj.material.dispose();
            obj.material = original;
          }
        });
        wideFoliage = detail;
        wideFoliage.visible = false;
        model.add(wideFoliage);
        lastRendered = -1;
        requestDraw();
      }).catch(() => { /* The full-detail foliage remains a valid fallback. */ }).finally(() => draco.dispose());
    }
    return seek;
  } catch (error) {
    cleanup();
    throw error;
  } finally {
    if (!foliageTask) draco.dispose();
  }
}

