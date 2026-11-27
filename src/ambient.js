/*
 * Ambient background, rendered with three.js.
 *
 * A slowly rolling liquid surface, lit from the pointer's side and tinted with
 * the same four mesh colours the stylesheet defines; it ripples where the
 * pointer moves. Glass droplets drift around the page. The card is a slab of
 * liquid glass in the same scene: a real 3D object, placed exactly behind the
 * HTML card, that bends the surface at its rounded edges and picks up soft
 * highlights. The text and links stay HTML on top. This is an enhancement:
 * the CSS background in style.css stays in place until the first frame has
 * drawn, and remains the fallback when WebGL isn't available.
 *
 * Build: npm run build  (bundles this file and three.js into /js/ambient.js)
 */

import {
  Color,
  ExtrudeGeometry,
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const MAX_PIXEL_RATIO = 1.5;
const CAMERA_Z = 9;
const GLASS_Z = 2;
const EDGE = 12; // px: how far the glass's rounded edge curves in
const HALF_FOV_TAN = Math.tan((50 * Math.PI) / 360);

// Droplets: [x, y, radius, depth]. x and y are fractions of the viewport from
// its centre (y up), chosen to sit around the card rather than over its text;
// radius is in px for an 800px-tall view; depth is distance towards the camera.
const DROPLETS_WIDE = [
  [-0.36, 0.27, 64, 1.2], [0.37, -0.29, 88, 2.6], [0.3, 0.35, 34, 0.4], [-0.29, -0.36, 48, 3.2],
  [-0.45, -0.06, 22, 2.0], [0.46, 0.1, 26, 1.0], [0.2, 0.31, 16, 3.4],
];
const DROPLETS_NARROW = [
  [-0.27, 0.37, 46, 1.5], [0.3, 0.41, 22, 2.8], [0.27, -0.38, 54, 2.2], [-0.31, -0.43, 20, 0.8],
  [0.05, 0.45, 12, 3.2],
];

/** A rounded rectangle with a curved rim, centred on the origin. */
function slabGeometry(width, height, radius, edge) {
  const w = width - 2 * edge;
  const h = height - 2 * edge;
  const r = Math.max(Math.min(radius - edge, w / 2, h / 2), 0.0001);
  const x = -w / 2;
  const y = -h / 2;
  const shape = new Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  shape.lineTo(x + w, y + h - r);
  shape.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  shape.lineTo(x + r, y + h);
  shape.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
  shape.lineTo(x, y + r);
  shape.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  const geometry = new ExtrudeGeometry(shape, {
    depth: edge * 0.5,
    bevelEnabled: true,
    bevelSize: edge,
    bevelThickness: edge,
    bevelSegments: 12,
    curveSegments: 24,
  });
  geometry.translate(0, 0, -edge * 0.25);
  return geometry;
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uRippleAt;
  uniform float uRipple;
  varying vec3 vNormal;
  varying float vHeight;

  // Layered, self-warping sine waves: cheap, smooth, and never repeats visibly.
  float height(vec2 p, float t) {
    float h = 0.0;
    h += 0.55 * sin(p.x * 0.42 + t * 0.21 + 1.6 * sin(p.y * 0.31 + t * 0.13));
    h += 0.40 * sin(p.y * 0.55 - t * 0.17 + 1.9 * sin(p.x * 0.36 - t * 0.09));
    h += 0.16 * sin((p.x + p.y) * 0.95 + t * 0.27);
    h += 0.07 * sin((p.x - p.y) * 1.70 - t * 0.33);
    // Rings spreading from wherever the pointer last moved.
    float d = distance(p, uRippleAt);
    h += uRipple * 0.16 * sin(d * 3.2 - t * 2.6) * exp(-d * 0.6);
    return h;
  }

  void main() {
    vec3 p = position;
    float e = 0.08;
    float h = height(p.xy, uTime);
    float hx = height(p.xy + vec2(e, 0.0), uTime);
    float hy = height(p.xy + vec2(0.0, e), uTime);

    p.z += h;
    vHeight = h;
    vNormal = normalize(vec3(h - hx, h - hy, e));

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec2 uResolution;
  uniform vec2 uPointer;
  uniform vec3 uBackground;
  uniform vec3 uMesh[4];
  uniform float uRelief;
  uniform float uSheen;
  varying vec3 vNormal;
  varying float vHeight;

  // One soft blob of colour, like radial-gradient(closest-side, c, transparent).
  vec3 blob(vec3 base, vec3 colour, vec2 uv, vec2 centre, float radius) {
    float d = distance(uv, centre) / radius;
    return mix(base, colour, smoothstep(1.0, 0.0, d));
  }

  void main() {
    vec3 n = normalize(vNormal);
    float aspect = uResolution.x / uResolution.y;

    // Screen-anchored colour, pushed around by the surface so it flows.
    vec2 uv = gl_FragCoord.xy / uResolution;
    uv += n.xy * 0.22;
    vec2 p = vec2(uv.x * aspect, uv.y);
    float r = 0.74 * max(aspect, 1.0);

    vec3 colour = uBackground;
    colour = blob(colour, uMesh[0], p, vec2(0.20 * aspect, 0.70), r);
    colour = blob(colour, uMesh[1], p, vec2(0.80 * aspect, 0.30), r);
    colour = blob(colour, uMesh[2], p, vec2(0.70 * aspect, 0.80), r);
    colour = blob(colour, uMesh[3], p, vec2(0.30 * aspect, 0.20), r);

    // Light follows the pointer; crests catch it, troughs fall away.
    vec3 light = normalize(vec3(uPointer * 0.9, 1.0));
    float diffuse = dot(n, light);
    float crest = pow(max(diffuse, 0.0), 24.0);
    float slope = 1.0 - n.z;

    colour *= 1.0 + uRelief * (diffuse - 0.94) * 4.0;
    colour += (colour + 0.04) * uSheen * (crest * 0.35 + slope * 1.6);

    // The maths above is in display (sRGB) space. Hand three.js linear light so
    // the glass, which samples this surface, refracts the right values.
    colour = pow(max(colour, 0.0), vec3(2.2));
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Resolve any CSS colour (oklch, light-dark(), …) to sRGB channels in 0–1. */
const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function cssColour(probe, value) {
  probe.style.color = value;
  pixel.fillStyle = getComputedStyle(probe).color;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function start(host) {
  const canvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  } catch {
    return; // No WebGL: the CSS background stays.
  }

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.z = CAMERA_Z;
  const uniforms = {
    uTime: { value: 0 },
    uResolution: { value: new Vector2(1, 1) },
    uPointer: { value: new Vector2(-0.35, 0.45) },
    uRippleAt: { value: new Vector2(0, 0) },
    uRipple: { value: 0 },
    uBackground: { value: new Color() },
    uMesh: { value: [new Color(), new Color(), new Color(), new Color()] },
    uRelief: { value: 0 },
    uSheen: { value: 0 },
  };

  const surface = new Mesh(
    new PlaneGeometry(60, 60, 220, 220),
    new ShaderMaterial({ uniforms, vertexShader, fragmentShader }),
  );
  surface.rotation.x = -0.5;
  scene.add(surface);

  // Soft studio reflections for the glass.
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  // The glass slab. Its geometry is rebuilt to match the HTML card's size and
  // corner radius; each frame it is moved to sit exactly behind the card.
  const card = document.querySelector('.card');
  const glass = new Mesh(
    undefined,
    new MeshPhysicalMaterial({
      roughness: 0.2,
      metalness: 0,
      transmission: 1,
      thickness: 0.9,
      ior: 1.5,
      dispersion: 5,
      specularIntensity: 1,
    }),
  );
  glass.position.z = GLASS_Z;
  glass.visible = false;
  scene.add(glass);

  // Clear glass for the droplets and for the bead behind the monogram.
  const clearGlass = new MeshPhysicalMaterial({
    roughness: 0.03,
    metalness: 0,
    transmission: 1,
    thickness: 1.6,
    ior: 1.33,
    dispersion: 6,
    iridescence: 0.3,
    iridescenceIOR: 1.3,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  const sphere = new SphereGeometry(1, 48, 32);
  const droplets = DROPLETS_WIDE.map(() => {
    const mesh = new Mesh(sphere, clearGlass);
    scene.add(mesh);
    return mesh;
  });
  const avatar = document.querySelector('.avatar');
  const bead = new Mesh(sphere, clearGlass);
  bead.visible = false;
  scene.add(bead);

  /** World units per CSS pixel for something `depth` units towards the camera. */
  const unitsPerPixelAt = (depth) => (2 * (CAMERA_Z - depth) * HALF_FOV_TAN) / host.clientHeight;

  function layoutDroplets(time) {
    const { clientWidth: vw, clientHeight: vh } = host;
    const set = vw >= 700 ? DROPLETS_WIDE : DROPLETS_NARROW;
    const size = Math.min(Math.max(Math.min(vw, vh) / 800, 0.7), 1.25);
    const pointer = uniforms.uPointer.value;
    droplets.forEach((mesh, i) => {
      const spec = set[i];
      mesh.visible = Boolean(spec);
      if (!spec) return;
      const [fx, fy, radius, depth] = spec;
      const upp = unitsPerPixelAt(depth);
      // Drift on slow loops, lean away from the pointer by depth, and wobble
      // slightly out of round so they read as liquid.
      const x = fx * vw + Math.cos(time * 0.23 + i * 2.1) * 9 - pointer.x * (depth + 1) * 7;
      const y = fy * vh + Math.sin(time * 0.31 + i * 1.7) * 12 - pointer.y * (depth + 1) * 5;
      const wobble = Math.sin(time * 0.7 + i * 1.3) * 0.045;
      const r = radius * size * upp;
      mesh.position.set(x * upp, y * upp, depth);
      mesh.scale.set(r * (1 + wobble), r * (1 - wobble), r);
    });
  }

  let slabKey = '';
  function layoutGlass() {
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const { clientWidth: vw, clientHeight: vh } = host;
    const unitsPerPixel = unitsPerPixelAt(GLASS_Z);

    // offsetWidth/Height ignore CSS transforms, so the slab is built once at
    // the card's resting size and scaled to follow its entrance animation.
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const radius = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
    const key = [w, h, radius, vh].join();
    if (key !== slabKey) {
      slabKey = key;
      glass.geometry?.dispose();
      glass.geometry = slabGeometry(w * unitsPerPixel, h * unitsPerPixel, radius * unitsPerPixel, EDGE * unitsPerPixel);
    }

    glass.visible = w > 0 && h > 0;
    glass.scale.setScalar(w ? rect.width / w : 1);
    glass.position.x = (rect.left + rect.width / 2 - vw / 2) * unitsPerPixel;
    glass.position.y = (vh / 2 - rect.top - rect.height / 2) * unitsPerPixel;

    // The bead: a flattened sphere resting on the slab, under the monogram.
    bead.visible = Boolean(avatar) && glass.visible;
    if (avatar) {
      const a = avatar.getBoundingClientRect();
      const upp = unitsPerPixelAt(GLASS_Z + 0.2);
      const radius = (a.width / 2) * upp;
      bead.position.set((a.left + a.width / 2 - vw / 2) * upp, (vh / 2 - a.top - a.height / 2) * upp, GLASS_Z + 0.2);
      bead.scale.set(radius, radius, radius * 0.45);
    }
  }

  // Colours come from the stylesheet's tokens, so there is one source of truth.
  const probe = document.createElement('span');
  probe.hidden = true;
  host.append(probe);
  const systemLight = matchMedia('(prefers-color-scheme: light)');
  // The page picks its theme from the visitor's clock and records it on <html>.
  const isLight = () => {
    const theme = document.documentElement.dataset.theme;
    return theme ? theme === 'light' : systemLight.matches;
  };
  function readTokens() {
    // WebGL output here is treated as sRGB, so copy the channels untouched.
    const set = (target, token) => {
      target.setRGB(...cssColour(probe, `var(${token})`), 'srgb-linear');
    };
    set(uniforms.uBackground.value, '--bg');
    uniforms.uMesh.value.forEach((c, i) => set(c, `--mesh-${i + 1}`));
    const light = isLight();
    uniforms.uRelief.value = light ? 0.05 : 0.3;
    uniforms.uSheen.value = light ? 0.03 : 0.6;
    scene.environmentIntensity = light ? 0.6 : 0.3;
    glass.material.specularIntensity = light ? 1 : 0.15; // keep the dark card's face clear
    // At night the droplets would only refract darkness, so they carry a
    // faint glow in the page's own violet to stay readable as glass.
    clearGlass.emissive.setRGB(...cssColour(probe, 'var(--mesh-2)'), 'srgb');
    clearGlass.emissiveIntensity = light ? 0 : 0.55;
    glass.material.color.set(light ? 0xffffff : 0xd4d6e0);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(uniforms.uResolution.value);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pointerTarget = uniforms.uPointer.value.clone();
  let rippleTarget = 0;
  const started = performance.now() - 40_000; // begin mid-flow, not flat
  let frame = 0;

  function render(now) {
    uniforms.uTime.value = (now - started) / 1000;
    uniforms.uPointer.value.lerp(pointerTarget, 0.04);
    // The camera stays put so the glass lines up with the HTML card; the
    // surface slides a little instead, which reads as the same parallax.
    surface.position.set(uniforms.uPointer.value.x * -0.5, uniforms.uPointer.value.y * -0.35, 0);
    uniforms.uRipple.value += (rippleTarget - uniforms.uRipple.value) * 0.05;
    rippleTarget *= 0.985; // ripples die away once the pointer rests
    layoutGlass();
    layoutDroplets(uniforms.uTime.value);
    renderer.render(scene, camera);
  }

  function loop(now) {
    render(now);
    frame = requestAnimationFrame(loop);
  }

  // Animate only while visible, and not at all for reduced motion.
  function update() {
    cancelAnimationFrame(frame);
    if (reducedMotion.matches || document.hidden) {
      render(started + 40_000);
    } else {
      frame = requestAnimationFrame(loop);
    }
  }

  addEventListener('pointermove', (event) => {
    if (reducedMotion.matches) return;
    pointerTarget.set((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
    // Where the pointer meets the surface, in the surface's own coordinates.
    const halfHeight = CAMERA_Z * HALF_FOV_TAN;
    uniforms.uRippleAt.value.set(
      pointerTarget.x * halfHeight * camera.aspect - surface.position.x,
      (pointerTarget.y * halfHeight - surface.position.y) / Math.cos(surface.rotation.x),
    );
    rippleTarget = 1;
  }, { passive: true });
  addEventListener('resize', () => { resize(); update(); });
  document.addEventListener('visibilitychange', update);
  reducedMotion.addEventListener('change', update);
  const retheme = () => { readTokens(); update(); };
  systemLight.addEventListener('change', retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // Keep the glass on the card when the page scrolls or the card changes size
  // (matters when nothing is animating, e.g. reduced motion).
  addEventListener('scroll', update, { passive: true });
  if (card) new ResizeObserver(update).observe(card);

  // If the GPU context is lost, hand back to the CSS background.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    document.documentElement.classList.remove('webgl');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    document.documentElement.classList.add('webgl');
    update();
  });

  host.prepend(canvas);
  readTokens();
  resize();
  update();
  document.documentElement.classList.add('webgl');
}

const host = document.querySelector('.ambient');
if (host) start(host);
