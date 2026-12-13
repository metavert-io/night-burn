// The sky and the light over the valley, from golden evening into a moonlit night (and the dawn after the fire): one number,
// the time (0 golden hour, 0.5 dusk, 1 night; 2 dawn), sets the sun and the moon, the sky's colours, the haze, the stars and
// the strength and colour of every light. The sky is a dome round the camera: a gradient from the horizon's haze to the
// zenith, the sun's disc and glow (or the moon's, with its halo), high thin cloud catching the last light, the stars coming
// out (the Milky Way a faint band). The haze is the same colour the sky has at the horizon, warmer toward the sun.
import * as THREE from 'three/webgpu';
import { Fn, positionLocal, normalize, vec2, vec3, float, mix, max, min, dot, pow, smoothstep, uniform, time, mx_fractal_noise_float, mx_noise_float, hash, floor, fract, length, exp, abs, clamp, sin, cross } from 'three/tsl';

const dirFrom = (azDeg, elDeg) => { const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180; return new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)); };
const C = (r, g, b) => new THREE.Color(r, g, b);
const lerpC = (a, b, t) => a.clone().lerp(b, t);

// key states (linear colours); the light state is interpolated between them
const KEYS = [
  { t: 0, sun: [197, 7], moon: [-12, 2], zenith: C(0.09, 0.17, 0.36), horizon: C(0.95, 0.6, 0.33), glow: C(1.0, 0.55, 0.22), sunCol: C(1.0, 0.66, 0.38), sunI: 7.0, sky: C(0.3, 0.38, 0.55), ground: C(0.12, 0.09, 0.05), hemiI: 1.3, haze: C(0.3, 0.3, 0.33), hazeK: 0.0011, stars: 0, exposure: 1.0, moonI: 0 },
  { t: 0.5, sun: [190, -4], moon: [-12, 10], zenith: C(0.03, 0.05, 0.13), horizon: C(0.42, 0.22, 0.17), glow: C(0.65, 0.22, 0.1), sunCol: C(0.6, 0.25, 0.12), sunI: 0.0, sky: C(0.08, 0.1, 0.17), ground: C(0.03, 0.025, 0.02), hemiI: 0.6, haze: C(0.07, 0.065, 0.075), hazeK: 0.0014, stars: 0.35, exposure: 1.35, moonI: 0.2 },
  { t: 1, sun: [180, -20], moon: [-12, 26], zenith: C(0.006, 0.009, 0.022), horizon: C(0.018, 0.024, 0.04), glow: C(0.05, 0.06, 0.08), sunCol: C(0, 0, 0), sunI: 0, sky: C(0.03, 0.045, 0.08), ground: C(0.008, 0.008, 0.01), hemiI: 0.22, haze: C(0.006, 0.008, 0.014), hazeK: 0.0014, stars: 1, exposure: 1.35, moonI: 0.4 },
  // dawn after the burn: first light, a low sun in the east, the sky warm behind the smoke, the light orange and soft
  { t: 2, sun: [-15, 7], moon: [180, -10], zenith: C(0.2, 0.24, 0.36), horizon: C(1.0, 0.64, 0.4), glow: C(1.0, 0.6, 0.32), sunCol: C(1.0, 0.6, 0.34), sunI: 3.6, sky: C(0.38, 0.36, 0.38), ground: C(0.1, 0.075, 0.06), hemiI: 1.35, haze: C(0.36, 0.28, 0.22), hazeK: 0.0009, stars: 0, exposure: 1.05, moonI: 0 },
];

export function lightState(t) {
  let a = KEYS[0], b = KEYS[0];
  for (let i = 0; i < KEYS.length - 1; i++) if (t >= KEYS[i].t && t <= KEYS[i + 1].t) { a = KEYS[i]; b = KEYS[i + 1]; }
  if (t >= KEYS[KEYS.length - 1].t) a = b = KEYS[KEYS.length - 1];
  const f = a === b ? 0 : (t - a.t) / (b.t - a.t), s = f * f * (3 - 2 * f), L = (x, y) => x + (y - x) * s;
  const out = {};
  for (const k of Object.keys(a)) {
    if (k === 't') continue;
    if (a[k] instanceof THREE.Color) out[k] = lerpC(a[k], b[k], s);
    else if (Array.isArray(a[k])) out[k] = [L(a[k][0], b[k][0]), L(a[k][1], b[k][1])];
    else out[k] = L(a[k], b[k]);
  }
  out.sunDir = dirFrom(...out.sun); out.moonDir = dirFrom(...out.moon);
  return out;
}

export function createSky() {
  const U = {
    sun: uniform(new THREE.Vector3(0, 1, 0)), moon: uniform(new THREE.Vector3(0, 1, 0)), zenith: uniform(new THREE.Color()), horizon: uniform(new THREE.Color()),
    glow: uniform(new THREE.Color()), stars: uniform(0), moonI: uniform(0), smoke: uniform(0), smokeCol: uniform(new THREE.Color(0.3, 0.18, 0.1)), flash: uniform(0),
  };
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = Fn(() => {
    const d = normalize(positionLocal), up = max(d.y, 0), sunD = max(dot(d, U.sun), 0), moonD = max(dot(d, U.moon), 0);
    let sky = mix(U.horizon, U.zenith, pow(up, 0.38));
    // the sun's glow (wide and warm, and the disc), lifting the horizon round it
    sky = sky.add(U.glow.mul(pow(sunD, 5.0).mul(0.55).add(pow(sunD, 60.0).mul(0.6)).add(smoothstep(0.9993, 0.9997, sunD).mul(30.0)))).toVar();
    // high thin cloud: streaks lit from below by the low sun, dark against the night
    const uv = d.xz.div(max(d.y.add(0.08), 0.03)), drift = vec2(time.mul(0.002), 0);
    const c = mx_fractal_noise_float(vec3(uv.mul(vec2(0.35, 1.1)).add(drift), 1.0), 5, 2.0, 0.5).mul(0.5).add(0.5);
    const cloud = smoothstep(0.55, 0.85, c).mul(smoothstep(0.02, 0.2, d.y)).mul(0.55);
    const cloudLit = U.glow.mul(1.4).mul(pow(sunD, 2.0).mul(0.8).add(0.2)).add(U.horizon.mul(0.3));
    sky.assign(mix(sky, cloudLit, cloud.mul(smoothstep(0.0, 0.2, length(U.glow)))));
    sky.assign(mix(sky, U.zenith.mul(0.6), cloud.mul(smoothstep(0.2, 0.0, length(U.glow))).mul(0.8)));
    // stars: points in direction space, brighter and denser along a band (the Milky Way), twinkling; hidden by cloud and haze
    const sd = d.mul(260.0), cell = floor(sd), h = hash(cell.x.add(cell.y.mul(157.0)).add(cell.z.mul(113.0)));
    const local = fract(sd).sub(0.5), star = smoothstep(0.09, 0.0, length(local)).mul(smoothstep(0.985, 1.0, h));
    const band = exp(abs(dot(d, normalize(vec3(0.3, 0.6, -0.74)))).mul(-9.0));
    const dust = mx_fractal_noise_float(d.mul(12.0), 4, 2.0, 0.55).mul(0.5).add(0.5).mul(band).mul(0.05);
    const tw = sin(time.mul(hash(h.mul(91.0)).mul(4.0).add(2.0)).add(h.mul(50.0))).mul(0.3).add(0.85);
    const stars = vec3(0.9, 0.95, 1.0).mul(star.mul(tw).mul(h.sub(0.985).mul(260.0).add(0.4)).add(dust)).mul(smoothstep(0.0, 0.15, d.y)).mul(float(1).sub(cloud.mul(1.6)).max(0));
    sky.addAssign(stars.mul(U.stars));
    // the moon: a disc with a soft halo
    sky.addAssign(vec3(0.75, 0.8, 0.9).mul(smoothstep(0.99988, 0.99994, moonD).mul(9.0).add(pow(moonD, 300.0).mul(0.12)).add(pow(moonD, 12.0).mul(0.02))).mul(U.moonI));
    // smoke in the sky over a fire (lit orange from below at night)
    sky.assign(mix(sky, U.smokeCol, U.smoke.mul(smoothstep(-0.05, 0.25, d.y).mul(0.85))));
    return sky.add(vec3(0.6, 0.65, 0.85).mul(U.flash));
  })();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 64, 32), m);
  dome.renderOrder = -10; dome.frustumCulled = false; dome.name = 'sky';
  return { dome, U };
}

// the sky alone rendered into a cube (redone when the light changes): what water and wet things reflect
export function createEnvironment(renderer, sky) {
  const envScene = new THREE.Scene(), dome = sky.dome.clone(); envScene.add(dome);
  const rt = new THREE.CubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cam = new THREE.CubeCamera(1, 9000, rt); envScene.add(cam);
  return { texture: rt.texture, update() { cam.update(renderer, envScene); } };
}
