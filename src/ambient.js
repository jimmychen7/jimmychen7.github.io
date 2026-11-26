/*
 * Ambient background, rendered with three.js.
 *
 * A slowly rolling liquid surface, lit from the pointer's side and tinted with
 * the same four mesh colours the stylesheet defines. This is an enhancement:
 * the CSS background in style.css stays in place until the first frame has
 * drawn, and remains the fallback when WebGL isn't available.
 *
 * Build: npm run build  (bundles this file and three.js into /js/ambient.js)
 */

import {
  Color,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
} from 'three';

const MAX_PIXEL_RATIO = 1.5;

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying float vHeight;

  // Layered, self-warping sine waves: cheap, smooth, and never repeats visibly.
  float height(vec2 p, float t) {
    float h = 0.0;
    h += 0.55 * sin(p.x * 0.42 + t * 0.21 + 1.6 * sin(p.y * 0.31 + t * 0.13));
    h += 0.40 * sin(p.y * 0.55 - t * 0.17 + 1.9 * sin(p.x * 0.36 - t * 0.09));
    h += 0.16 * sin((p.x + p.y) * 0.95 + t * 0.27);
    h += 0.07 * sin((p.x - p.y) * 1.70 - t * 0.33);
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
    float r = 0.62 * max(aspect, 1.0);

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

    gl_FragColor = vec4(colour, 1.0);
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
    renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
  } catch {
    return; // No WebGL: the CSS background stays.
  }

  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  const uniforms = {
    uTime: { value: 0 },
    uResolution: { value: new Vector2(1, 1) },
    uPointer: { value: new Vector2(-0.35, 0.45) },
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

  // Colours come from the stylesheet's tokens, so there is one source of truth.
  const probe = document.createElement('span');
  probe.hidden = true;
  host.append(probe);
  const light = matchMedia('(prefers-color-scheme: light)');
  function readTokens() {
    // WebGL output here is treated as sRGB, so copy the channels untouched.
    const set = (target, token) => {
      target.setRGB(...cssColour(probe, `var(${token})`), 'srgb-linear');
    };
    set(uniforms.uBackground.value, '--bg');
    uniforms.uMesh.value.forEach((c, i) => set(c, `--mesh-${i + 1}`));
    uniforms.uRelief.value = light.matches ? 0.05 : 0.3;
    uniforms.uSheen.value = light.matches ? 0.03 : 0.6;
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
  const started = performance.now() - 40_000; // begin mid-flow, not flat
  let frame = 0;

  function render(now) {
    uniforms.uTime.value = (now - started) / 1000;
    uniforms.uPointer.value.lerp(pointerTarget, 0.04);
    camera.position.set(uniforms.uPointer.value.x * 0.6, uniforms.uPointer.value.y * 0.4, 9);
    camera.lookAt(0, 0, 0);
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
  }, { passive: true });
  addEventListener('resize', () => { resize(); update(); });
  document.addEventListener('visibilitychange', update);
  reducedMotion.addEventListener('change', update);
  light.addEventListener('change', () => { readTokens(); update(); });

  // If the GPU context is lost, hand back to the CSS background.
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    host.classList.remove('ambient--webgl');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    host.classList.add('ambient--webgl');
    update();
  });

  host.prepend(canvas);
  readTokens();
  resize();
  update();
  host.classList.add('ambient--webgl');
}

const host = document.querySelector('.ambient');
if (host) start(host);
