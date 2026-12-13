// Embers in the page: Daedala's embers (daedala/solvers/embers) thrown up by burning crowns and the fire's front, carried by
// the coarse fire grid's air (its updraft and the wind), glowing as they fly and cooling; drawn as small streaks stretched
// along their motion, coloured by their temperature. Where a hot one lands in fuel, the fire's spread decides whether it
// starts a spot fire there.
import * as THREE from 'three/webgpu';
import { createEmbers } from 'daedala/solvers/embers';
import { blackbodyChroma } from 'daedala/nodes/fire';
import { instanceIndex, positionGeometry, cameraPosition, texture, vec2, vec3, vec4, float, normalize, cross, length, smoothstep, mix, max, min, uniform, time, sin } from 'three/tsl';

export function createEmberField(renderer, { ground, grids, scene }) {
  const [NX, NZ] = ground.dims, [ox, oz] = ground.origin, dx = ground.dx;
  const hTex = new THREE.DataTexture(ground.heights, NX, NZ, THREE.RedFormat, THREE.FloatType); hTex.magFilter = hTex.minFilter = THREE.NearestFilter; hTex.needsUpdate = true;
  const groundNode = p => texture(hTex, vec2(p.x.sub(ox).div(NX * dx), p.z.sub(oz).div(NZ * dx))).level(0).x;
  const COUNT = 24000;
  const flow = grids ? (p => grids.coarse.velocityNode(p)) : (() => vec3(2, 3, -1));
  const em = createEmbers(renderer, { count: COUNT, flow, ground: groundNode, ignitionK: 520, flutter: 0.9, burnRate: 0.12 });
  // drawn: a streak per ember, stretched by its velocity
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = COUNT; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const P = em.buffers.pos.element(instanceIndex), V = em.buffers.vel.element(instanceIndex), Bd = em.buffers.body.element(instanceIndex);
  const v = V.xyz, sp = length(v), along = normalize(v.add(vec3(0, 1e-4, 0))), view = normalize(cameraPosition.sub(P.xyz)), across = normalize(cross(along, view));
  // each a soft glow round a short segment of its motion (a 30th of a second's travel): round at both ends and fading out
  // across, so seen close it is a glowing fleck with a tail, never a card with edges. Its glowing core is millimetres to a
  // centimetre or two; never thinner on the screen than about a pixel, so the streams of them read from afar.
  const dist = length(cameraPosition.sub(P.xyz)), core = max(Bd.x.mul(0.3).add(0.0015), dist.mul(0.0008)), seg = sp.mul(0.018);
  const W = core.mul(3.0), Ltot = seg.add(W);   // (the card: three cores wide, the segment plus a core and a half at each end)
  const g = positionGeometry;
  m.positionNode = P.xyz.add(across.mul(g.x.mul(W))).add(along.mul(g.y.sub(0.5).mul(Ltot)));
  const T = P.w, twinkle = sin(time.mul(23.0).add(Bd.w.mul(60.0))).mul(0.25).add(0.85);
  // distance (in cores) from the segment; brightest at the head (the leading end), dimmer along the tail
  const a = g.x.mul(W), b = g.y.sub(0.5).mul(Ltot), half = seg.mul(0.5), bb = b.clamp(half.negate(), half);
  const dd = a.mul(a).add(b.sub(bb).mul(b.sub(bb))).div(core.mul(core)), glow = dd.mul(-1.6).exp();
  const head = mix(float(0.35), float(1), bb.add(half).div(max(seg, 1e-5)).clamp(0, 1).pow(1.5));
  // (one that comes within a couple of metres of the eye fades out)
  const near = smoothstep(0.8, 2.6, dist);
  m.colorNode = blackbodyChroma(T.add(290.0)).mul(smoothstep(380.0, 900.0, T).mul(6.0).add(0.15)).mul(twinkle).mul(smoothstep(0.0, 0.5, V.w)).mul(glow).mul(head).mul(near);
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 9; mesh.name = 'embers';
  scene.add(mesh);
  let reading = false, frame = 0;
  return {
    em, mesh,
    // throw n embers from a point, rising at up m/s
    throw(at, n, up = 8, spread = 2) { em.emit({ at, spread: [spread, spread * 0.6, spread], velocity: [0, up, 0], velocitySpread: [3, up * 0.4, 3], size: [0.004, 0.03], temperature: 950, life: [5, 16], n }); },
    step(dt, onLand) {
      em.step(dt);
      if (++frame % 20 === 0 && !reading && onLand) { reading = true; em.landings().then(L => { reading = false; for (const l of L) onLand(l); }); }
    },
  };
}
