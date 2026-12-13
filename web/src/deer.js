// Deer: a mule deer doe and two yearlings browsing at the edge of the clearing in the evening, wandering a few steps at a
// time with their heads down, now and then looking up. When the fire comes they lift their heads, turn away from it and
// bound off, and are gone. In the years after the burn they come back to browse the new growth. They keep clear of the
// trunks, logs and rocks: a deer about to walk into one turns away.
//
// Each deer is one skinned mesh on a skeleton (spine, neck, head, ears, tail; four legs with their real joints: shoulder,
// elbow, knee and hoof in front, hip, stifle, hock and hoof behind). Its body is made by Daedala's body builder
// (daedala/solvers/body) from shapes hung on the bones as a sculptor blocks one in: ribcage, withers, shoulders, brisket,
// belly, loin, rump and haunches, a neck thick at the chest, the skull, cheeks and a tapering muzzle, legs with knees, hocks
// and fetlocks, cloven hooves; one smooth skin, its weights to the bones from where the shapes are. Big ears, cupped, on
// their own. The coat is painted per pixel from where each point is on the body: grey-brown, darker along the back, a
// cream belly, tan legs paler inside, a white rump patch round a white tail with a black tip, a white throat patch, a white
// muzzle and chin round a black nose, a dark forehead, pale eye rings, black hooves; with a grain along the lie of the hair
// in its colour and its relief, and fur over it as shells (strands standing out from the skin, combed back and down, short
// on the legs and face). The legs are posed every frame by Daedala's gait (daedala/solvers/gait): a four-beat lateral walk
// with the stride tied to the ground speed, each hoof planted where it lands until it lifts (so they walk, not glide), a
// bound when they flee; the head bobs with the walk, drops to browse, and the ears flick.
import * as THREE from 'three/webgpu';
import { vec3, float, mix, positionLocal, positionGeometry, normalGeometry, normalLocal, normalView, attribute, mx_noise_float, smoothstep, abs, dot, normalize, positionViewDirection, hash, floor, fract, length, max, min, select, step } from 'three/tsl';
import { createGait } from 'daedala/solvers/gait';
import { buildBody } from 'daedala/solvers/body';

// the joints at rest, in the deer's own frame (metres; x right, y up, z forward; the hooves at y 0)
const LEG = {
  fore: { x: 0.1, z: 0.36, at: 0.86, lengths: [0.3, 0.27, 0.29] },   // shoulder, elbow, knee, hoof
  hind: { x: 0.1, z: -0.46, at: 0.9, lengths: [0.28, 0.32, 0.3] },   // hip, stifle, hock, hoof
};
const T = { BODY: 0, HOOF: 1, NOSE: 2, EYE: 3, TAIL: 4, EAR: 5 };   // (what each part of the skin is)
const SHELLS = 8, FUR = 0.016;

// the skin (made once and shared): bones, parts, the body builder's mesh, the ears added
function deerGeometry() {
  const bones = [], B = {}, idx = {};
  const bone = (name, parent, at) => { const b = new THREE.Bone(); b.name = name; b.userData.rest = at.slice(); if (parent) { const P = B[parent].userData.rest; b.position.set(at[0] - P[0], at[1] - P[1], at[2] - P[2]); B[parent].add(b); } else b.position.set(...at); idx[name] = bones.length; B[name] = b; bones.push(b); return b; };
  bone('root', null, [0, 0, 0]);
  bone('pelvis', 'root', [0, 0.86, -0.42]);
  bone('chest', 'pelvis', [0, 0.86, 0.3]);
  bone('neck', 'chest', [0, 0.9, 0.48]);
  bone('neck2', 'neck', [0, 1.07, 0.58]);
  bone('head', 'neck2', [0, 1.27, 0.67]);
  bone('earL', 'head', [-0.045, 1.385, 0.68]); bone('earR', 'head', [0.045, 1.385, 0.68]);
  bone('tail', 'pelvis', [0, 0.9, -0.61]);
  const legBones = {}, J = {};
  for (const [k, sd] of [['LF', -1], ['RF', 1], ['LH', -1], ['RH', 1]]) {
    const L = k[1] === 'F' ? LEG.fore : LEG.hind, x = sd * L.x, parent = k[1] === 'F' ? 'chest' : 'pelvis';
    let y = L.at; const pts = [[x, y, L.z]]; bone(`${k}0`, parent, [x, y, L.z]);
    for (let j = 0; j < 3; j++) { y -= L.lengths[j]; pts.push([x, y, L.z]); bone(`${k}${j + 1}`, `${k}${j}`, [x, y, L.z]); }
    legBones[k] = [0, 1, 2, 3].map(j => B[`${k}${j}`]); J[k] = pts;
  }
  // ---- the shapes
  const E = (bn, c, radii, tag = T.BODY) => ({ bone: idx[bn], kind: 'ellipsoid', c, radii, tag });
  const Cn = (bn, a, b, r0, r1, tag = T.BODY) => ({ bone: idx[bn], kind: 'cone', a, b, r0, r1, tag });
  const parts = [
    // the trunk of the body
    E('pelvis', [0, 0.85, -0.44], [0.145, 0.14, 0.2]), E('pelvis', [-0.085, 0.75, -0.43], [0.085, 0.17, 0.16]), E('pelvis', [0.085, 0.75, -0.43], [0.085, 0.17, 0.16]),
    E('pelvis', [0, 0.84, -0.14], [0.13, 0.12, 0.2]), E('pelvis', [0, 0.69, -0.1], [0.135, 0.15, 0.24]),
    E('chest', [0, 0.74, 0.17], [0.15, 0.21, 0.3]), E('chest', [0, 0.9, 0.3], [0.085, 0.07, 0.19]),
    E('chest', [-0.088, 0.75, 0.35], [0.075, 0.16, 0.11]), E('chest', [0.088, 0.75, 0.35], [0.075, 0.16, 0.11]), E('chest', [0, 0.63, 0.41], [0.1, 0.11, 0.1]),
    // the neck, thick where it leaves the chest, the throat below
    Cn('neck', [0, 0.8, 0.42], [0, 1.06, 0.575], 0.13, 0.094), Cn('neck2', [0, 1.06, 0.575], [0, 1.26, 0.665], 0.094, 0.072), E('neck2', [0, 1.1, 0.625], [0.062, 0.11, 0.07]),
    // the head: skull, cheeks, the muzzle tapering to the nose, the chin, the eyes
    E('head', [0, 1.335, 0.705], [0.062, 0.068, 0.088]), E('head', [0, 1.28, 0.76], [0.054, 0.056, 0.082]),
    Cn('head', [0, 1.3, 0.78], [0, 1.235, 0.925], 0.048, 0.03), E('head', [0, 1.228, 0.942], [0.028, 0.023, 0.018], T.NOSE), E('head', [0, 1.212, 0.87], [0.027, 0.022, 0.05]),
    E('head', [-0.052, 1.335, 0.75], [0.0155, 0.0155, 0.0155], T.EYE), E('head', [0.052, 1.335, 0.75], [0.0155, 0.0155, 0.0155], T.EYE),
    // the tail
    Cn('tail', [0, 0.9, -0.6], [0, 0.75, -0.665], 0.036, 0.024, T.TAIL),
  ];
  for (const k of ['LF', 'RF', 'LH', 'RH']) {
    const [j0, j1, j2, j3] = J[k], fore = k[1] === 'F', x = j0[0], z = j0[2], n = s => `${k}${s}`;
    if (fore) {
      parts.push(Cn(n(0), j0, j1, 0.075, 0.05), Cn(n(1), j1, j2, 0.046, 0.026), E(n(2), j2, [0.027, 0.032, 0.029]));
    } else {
      parts.push(Cn(n(0), j0, j1, 0.1, 0.062), Cn(n(1), j1, j2, 0.058, 0.027), E(n(1), [x, j2[1] + 0.01, z - 0.03], [0.022, 0.036, 0.03]));
    }
    // the cannon, the fetlock, the pastern and the cloven hoof
    const fet = [x, 0.08, z + 0.005];
    parts.push(Cn(n(2), j2, fet, 0.023, 0.02), E(n(2), fet, [0.024, 0.026, 0.027]), Cn(n(2), fet, [x, 0.04, z + 0.02], 0.02, 0.018));
    for (const s of [-1, 1]) parts.push(E(n(2), [x + s * 0.011, 0.027, z + 0.028], [0.0125, 0.03, 0.033], T.HOOF));
  }
  const body = buildBody({ parts, cell: 0.0105, blend: 0.018, skinBlend: 0.03 });
  // ---- the ears: big and cupped, angled out and up from the poll; outside and inside as two sheets
  const P = Array.from(body.positions), N = Array.from(body.normals), SI = Array.from(body.skinIndex), SW = Array.from(body.skinWeight), TG = Array.from(body.tag), I = Array.from(body.indices), side = new Array(body.count).fill(0);
  for (const [sd, en] of [[-1, 'earL'], [1, 'earR']]) {
    const base = B[en].userData.rest, up = new THREE.Vector3(sd * 0.62, 0.74, -0.25).normalize(), across = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 0, 1)).normalize().multiplyScalar(0.7).add(new THREE.Vector3(0, 0, 0.7)).normalize(), out = new THREE.Vector3().crossVectors(across, up).normalize();   // (the opening turned out to the side a little, as a mule deer carries them)
    const U = 8, W = 6;
    for (const face of [0, 1]) {
      const b0 = P.length / 3;
      for (let i = 0; i <= U; i++) for (let j = 0; j <= W; j++) {
        const u = i / U, v = j / W * 2 - 1, len = 0.25, w = 0.082 * Math.sin(Math.PI * Math.pow(u, 0.72)) + 0.014 * (1 - u);
        const cup = 0.03 * (1 - v * v) * Math.sin(Math.PI * Math.min(1, u * 1.2));
        const pt = new THREE.Vector3(...base).addScaledVector(up, len * u).addScaledVector(across, w * v).addScaledVector(out, -cup + (face ? -0.002 : 0.002));
        const nrm = out.clone().multiplyScalar(face ? -1 : 1).addScaledVector(across, v * 0.5 * (face ? 1 : -1)).normalize();
        P.push(pt.x, pt.y, pt.z); N.push(nrm.x, nrm.y, nrm.z); SI.push(idx[en], 0, 0, 0); SW.push(1, 0, 0, 0); TG.push(T.EAR); side.push(face);
      }
      for (let i = 0; i < U; i++) for (let j = 0; j < W; j++) { const a = b0 + i * (W + 1) + j, b = a + 1, c = a + W + 1, d = c + 1; if (face) I.push(a, b, c, b, d, c); else I.push(a, c, b, b, c, d); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setAttribute('tag', new THREE.Float32BufferAttribute(TG, 1)); g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(I); g.computeBoundingSphere();
  // the fur's shells: the body's skin again, once per shell (no ears), each with its height in the fur
  const nb = body.count, sp = new Float32Array(nb * 3 * SHELLS), sn = new Float32Array(nb * 3 * SHELLS), ssi = new Uint16Array(nb * 4 * SHELLS), ssw = new Float32Array(nb * 4 * SHELLS), st = new Float32Array(nb * SHELLS), sh = new Float32Array(nb * SHELLS), si = new Uint32Array(body.indices.length * SHELLS);
  for (let s = 0; s < SHELLS; s++) {
    sp.set(body.positions, s * nb * 3); sn.set(body.normals, s * nb * 3); ssi.set(body.skinIndex, s * nb * 4); ssw.set(body.skinWeight, s * nb * 4); st.set(body.tag, s * nb);
    sh.fill((s + 1) / SHELLS, s * nb, (s + 1) * nb);
    for (let q = 0; q < body.indices.length; q++) si[s * body.indices.length + q] = body.indices[q] + s * nb;
  }
  const gs = new THREE.BufferGeometry();
  gs.setAttribute('position', new THREE.BufferAttribute(sp, 3)); gs.setAttribute('normal', new THREE.BufferAttribute(sn, 3));
  gs.setAttribute('skinIndex', new THREE.BufferAttribute(ssi, 4)); gs.setAttribute('skinWeight', new THREE.BufferAttribute(ssw, 4));
  gs.setAttribute('tag', new THREE.BufferAttribute(st, 1)); gs.setAttribute('shell', new THREE.BufferAttribute(sh, 1)); gs.setIndex(new THREE.BufferAttribute(si, 1)); gs.computeBoundingSphere();
  return { g, gs, bones, B, legBones, count: body.count, triangles: I.length / 3 };
}

// sRGB to linear
const lin = (r, g, b) => vec3(Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2));
// the coat at a point of the body at rest (p, its normal n), what part it is (tag), and for the ears which side
function coat(p, n, tag, earSide) {
  const back = lin(0.36, 0.33, 0.3), flank = lin(0.47, 0.43, 0.385), belly = lin(0.8, 0.76, 0.68), legc = lin(0.6, 0.52, 0.42), white = lin(0.9, 0.88, 0.84), dark = lin(0.11, 0.095, 0.085), brow = lin(0.24, 0.19, 0.16);
  const onBody = float(1).sub(step(0.5, abs(tag.sub(T.BODY))));
  // grey-brown, darker along the back, a cream belly (under the trunk only)
  let c = mix(flank, back, smoothstep(0.15, 0.85, n.y));
  c = mix(c, belly, smoothstep(-0.2, -0.7, n.y).mul(smoothstep(0.8, 0.6, p.y)).mul(smoothstep(-0.62, -0.5, p.z)).mul(smoothstep(0.55, 0.45, p.z)));
  // a darker line down the back, a dark band on the brisket between the forelegs, the coat mottled a little
  c = c.mul(mix(float(1), float(0.72), smoothstep(0.08, 0.0, abs(p.x)).mul(smoothstep(0.85, 0.95, n.y)).mul(smoothstep(-0.5, -0.3, p.z))));
  c = mix(c, lin(0.2, 0.17, 0.15), smoothstep(0.05, 0.0, abs(p.x)).mul(smoothstep(0.5, 0.6, p.z)).mul(smoothstep(0.72, 0.62, p.y)).mul(smoothstep(0.5, 0.56, p.y)).mul(0.8));
  c = c.mul(mx_noise_float(p.mul(9.0)).mul(0.08).add(1.0));
  // the legs: tan below the body, paler on their insides
  const leg = smoothstep(0.58, 0.45, p.y);
  c = mix(c, mix(legc, lin(0.76, 0.71, 0.63), smoothstep(0.2, 0.8, n.x.mul(p.x.sign()).negate()).mul(0.8)), leg);
  // the white rump patch round the tail, on the back of the haunches
  const rump = smoothstep(1.0, 0.75, length(vec3(p.x.div(0.15), p.y.sub(0.79).div(0.19), 0))).mul(smoothstep(-0.48, -0.56, p.z)).mul(smoothstep(-0.05, -0.35, n.z));
  c = mix(c, white, rump);
  // the head and throat: a white throat patch, a white muzzle and chin, a dark forehead, pale eye rings
  const throat = smoothstep(1.0, 0.7, length(vec3(p.x.div(0.068), p.y.sub(1.15).div(0.075), 0))).mul(smoothstep(0.1, 0.4, n.z)).mul(smoothstep(0.58, 0.64, p.z));
  c = mix(c, white, throat);
  const head = smoothstep(1.18, 1.21, p.y).mul(smoothstep(0.65, 0.69, p.z));
  c = mix(c, lin(0.55, 0.5, 0.44), head.mul(0.5));
  const muzzle = smoothstep(0.84, 0.875, p.z).mul(head), chin = smoothstep(1.245, 1.225, p.y).mul(smoothstep(0.76, 0.8, p.z)).mul(head);
  c = mix(c, white, max(muzzle, chin));
  const forehead = smoothstep(1.345, 1.385, p.y).mul(smoothstep(0.63, 0.67, p.z)).mul(smoothstep(0.85, 0.79, p.z)).mul(smoothstep(0.1, 0.5, n.y));
  c = mix(c, brow, forehead);
  const eyeD = length(vec3(abs(p.x).sub(0.052), p.y.sub(1.335), p.z.sub(0.75)));
  c = mix(c, lin(0.82, 0.78, 0.72), smoothstep(0.034, 0.026, eyeD).mul(head));
  c = c.mul(onBody);
  // the parts: tail (white, its tip black), hooves, nose, eyes, ears (grey-brown outside with a dark rim, pale inside)
  const is = t => float(1).sub(step(0.5, abs(tag.sub(t))));
  const tail = mix(white, dark, smoothstep(0.81, 0.78, p.y));
  const ear = mix(mix(back, dark, 0.35), lin(0.78, 0.72, 0.66), earSide);
  return c.add(tail.mul(is(T.TAIL))).add(lin(0.09, 0.085, 0.08).mul(is(T.HOOF))).add(lin(0.03, 0.028, 0.026).mul(is(T.NOSE))).add(lin(0.02, 0.015, 0.012).mul(is(T.EYE))).add(ear.mul(is(T.EAR)));
}
function deerMaterials() {
  const p = positionGeometry, n = normalGeometry, tag = attribute('tag', 'float'), side = attribute('side', 'float');
  // the hair's grain: streaks along its lie (back along the body, down the legs and neck)
  const grainAt = q => mx_noise_float(q.mul(vec3(260, 110, 34))).mul(0.6).add(mx_noise_float(q.mul(vec3(90, 40, 14))).mul(0.4));
  const isPart = t => float(1).sub(step(0.5, abs(tag.sub(t))));
  // the skin under the fur
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const grain = grainAt(p);
  const base = coat(p, n, tag, side);
  m.colorNode = base.mul(mix(float(0.86), float(1.1), grain.mul(0.5).add(0.5))).mul(0.85);
  m.roughnessNode = mix(float(0.88), float(0.35), max(isPart(T.NOSE), isPart(T.EYE).mul(1.5).min(1))).sub(isPart(T.HOOF).mul(0.3));
  // the fur: shells standing out from the skin; each a strand where a cell of the hair's lattice holds one, thinning to its
  // tip; combed back and down; short on the legs and the face, none on the hooves, nose and eyes
  const s = attribute('shell', 'float');
  const region = float(1).sub(smoothstep(0.55, 0.3, p.y).mul(0.55)).sub(smoothstep(1.2, 1.26, p.y).mul(smoothstep(0.7, 0.76, p.z)).mul(0.6));
  const furLen = float(FUR).mul(region);
  const ms = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.95, side: THREE.FrontSide });
  ms.positionNode = positionLocal.add(normalLocal.mul(s.mul(furLen))).add(vec3(0, -0.6, -0.8).mul(s.mul(s).mul(furLen).mul(0.5)));
  const q = p.mul(vec3(300.0, 330.0, 270.0)), cellId = floor(q), f = fract(q).sub(0.5), h = hash(cellId.x.add(cellId.y.mul(57.0)).add(cellId.z.mul(113.0))), h2 = hash(cellId.x.mul(13.0).add(cellId.y.mul(7.0)).add(cellId.z.mul(91.0)));
  // (each strand set off from its cell's middle by its own hash, so the hairs make no lattice)
  const jit = vec3(hash(cellId.x.mul(3.1).add(cellId.y.mul(17.0)).add(cellId.z.mul(5.3))), hash(cellId.x.mul(7.7).add(cellId.z.mul(2.9)).add(cellId.y.mul(11.0))), hash(cellId.y.mul(4.3).add(cellId.z.mul(19.0)).add(cellId.x.mul(1.7)))).sub(0.5).mul(0.6), fj = f.sub(jit);
  const across = length(fj.sub(n.mul(dot(fj, n)))), strandLen = h2.mul(0.5).add(0.5);
  const strand = h.lessThan(0.85).and(s.lessThan(strandLen)).and(across.lessThan(float(0.48).mul(float(1).sub(s.div(strandLen)).add(0.15))));
  ms.maskNode = strand.and(isPart(T.BODY).add(isPart(T.TAIL)).greaterThan(0.5));
  ms.colorNode = base.mul(mix(float(0.86), float(1.1), grain.mul(0.5).add(0.5))).mul(mix(float(0.72), float(1.0), s)).mul(0.88);
  return { skin: m, fur: ms };
}

export function createDeer(scene, { heightAt, home, clear = () => true }) {
  const G = deerGeometry(), mats = deerMaterials();
  console.log('deer skin', G.count, 'vertices', G.triangles, 'triangles');
  const make = scale => {
    // a skeleton of its own on the shared skin; the fur as a second mesh on the same skeleton
    const bones = [], B = {}, legBones = {};
    const clone = (b, parent) => { const c = b.clone(false); c.userData.rest = b.userData.rest; B[c.name] = c; bones.push(c); if (parent) parent.add(c); for (const ch of b.children) if (ch.isBone) clone(ch, c); return c; };
    const root = clone(G.B.root, null);
    const order = G.bones.map(b => B[b.name]);
    for (const k of ['LF', 'RF', 'LH', 'RH']) legBones[k] = [0, 1, 2, 3].map(j => B[`${k}${j}`]);
    const mesh = new THREE.SkinnedMesh(G.g, mats.skin); mesh.add(root); mesh.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(order); mesh.bind(skeleton);
    const fur = new THREE.SkinnedMesh(G.gs, mats.fur); mesh.add(fur); fur.updateMatrixWorld(true); fur.bind(skeleton, mesh.bindMatrix);
    mesh.castShadow = true; mesh.frustumCulled = false; fur.frustumCulled = false; fur.castShadow = false;
    mesh.scale.setScalar(scale);
    return { mesh, fur, B, legBones };
  };
  const herd = [[0, 0, 1], [3.5, 2.2, 0.84], [-2.8, 3.6, 0.8]].map(([dx, dz, s], k) => {
    const d = make(s); scene.add(d.mesh);
    // its legs walked by the gait module (in the deer's own size)
    const legs = [['LF', -1, true], ['RF', 1, true], ['LH', -1, false], ['RH', 1, false]].map(([name, sd, fore]) => { const L = fore ? LEG.fore : LEG.hind; return { name, side: sd, fore, hip: [sd * L.x * s, L.at * s, L.z * s], lengths: L.lengths.map(v => v * s), bend: fore ? -1 : 1, ratio: fore ? 0.35 : 0.6 }; });
    const gait = createGait({ legs, ground: (x, z) => heightAt(x, z), height: 0.82 * s, lift: 0.08 * s, stride: v => (0.5 + 0.32 * v) * s });
    return { ...d, gait, s, x: home[0] + dx, z: home[1] + dz, hx: home[0] + dx, hz: home[1] + dz, yaw: k * 2.1, speed: 0, state: 'graze', t: Math.random() * 4, look: 0, gone: false };
  });
  const Q = new THREE.Quaternion(), Qp = new THREE.Quaternion(), D = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
  // a leg bone pointed from joint a to joint b (world), its twist kept with the deer's heading
  function aimBone(bone, a, b, yawQ) {
    D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const local = D.clone().applyQuaternion(Qp.copy(yawQ).invert());
    Q.copy(yawQ).multiply(new THREE.Quaternion().setFromUnitVectors(DOWN, local));
    bone.parent.getWorldQuaternion(Qp);
    bone.quaternion.copy(Qp.invert().multiply(Q));
    bone.updateMatrixWorld(true);
  }
  // whether the deer's body (chest and rump) would stand clear at x, z heading yaw
  const fits = (x, z, yaw, s) => { const fx = Math.sin(yaw), fz = Math.cos(yaw); return clear(x + fx * 0.45 * s, z + fz * 0.45 * s, 0.24 * s) && clear(x - fx * 0.4 * s, z - fz * 0.4 * s, 0.24 * s) && clear(x, z, 0.22 * s); };
  // a clear spot near x, z
  const clearNear = (x, z, s) => { for (let r = 0; r < 12; r += 0.5) for (let a = 0; a < 12; a++) { const px = x + Math.cos(a * 0.52) * r, pz = z + Math.sin(a * 0.52) * r; if (fits(px, pz, 0, s) && fits(px, pz, Math.PI / 2, s)) return [px, pz]; } return [x, z]; };
  return {
    herd, clearAt: fits,
    reset(at = home) { herd.forEach((d, k) => { const [x, z] = clearNear(at[0] + (k - 1) * 3, at[1] + (k % 2) * 3, d.s); d.x = d.hx = x; d.z = d.hz = z; d.state = 'graze'; d.gone = false; d.mesh.visible = true; d.gait.setGait('walk'); d.gait.legs.forEach(l => { l.foot = null; }); }); },
    // fire: [x, z] of the fire's head or null; present: whether they are about now; eye: the camera (the fur only near it)
    step(dt, { fire = null, present = true, eye = null } = {}) {
      for (const d of herd) {
        if (!present || d.gone) { d.mesh.visible = false; continue; }
        d.mesh.visible = true; d.t -= dt;
        if (eye) d.fur.visible = Math.hypot(eye.x - d.x, eye.z - d.z) < 45;
        if (fire && d.state !== 'flee' && Math.hypot(fire[0] - d.x, fire[1] - d.z) < 260) { d.state = 'alert'; d.t = 0.8 + Math.random() * 0.8; d.fx = fire[0]; d.fz = fire[1]; }
        let want = 0, turnTo = d.yaw;
        if (d.state === 'graze') {
          // a few steps, a pause with the head down browsing, now and then a look round
          if (d.t <= 0) { d.t = 2 + Math.random() * 5; d.walking = Math.random() < 0.5; d.dir = Math.atan2(d.hx - d.x, d.hz - d.z) + (Math.random() - 0.5) * 2.5; d.lookUp = Math.random() < 0.25; }
          want = d.walking ? 0.8 : 0; turnTo = d.dir ?? d.yaw;
          d.look += ((d.lookUp ? 0.05 : d.walking ? 0.35 : 1) - d.look) * Math.min(1, dt * 2);
        } else if (d.state === 'alert') {
          d.look += (0 - d.look) * Math.min(1, dt * 4); turnTo = Math.atan2(d.fx - d.x, d.fz - d.z);
          if (d.t <= 0) { d.state = 'flee'; d.run = 0; d.gait.setGait('bound'); }
        } else if (d.state === 'flee') {
          turnTo = Math.atan2(d.x - d.fx, d.z - d.fz); want = 9; d.look += (0 - d.look) * Math.min(1, dt * 4);
          d.run += d.speed * dt; if (d.run > 240) { d.gone = true; d.mesh.visible = false; continue; }
        }
        // a trunk, a log or a rock ahead: turn the other way round it (and stop if there is no way)
        if (d.speed > 0.05 || want > 0) {
          const look = Math.max(0.6, d.speed * 0.6);
          if (!fits(d.x + Math.sin(turnTo) * look, d.z + Math.cos(turnTo) * look, turnTo, d.s)) {
            let best = null; for (const off of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4]) { const a = turnTo + off; if (fits(d.x + Math.sin(a) * look, d.z + Math.cos(a) * look, a, d.s)) { best = a; break; } }
            if (best == null) want = 0; else { turnTo = best; if (d.state === 'graze') d.dir = best; }
          }
        }
        const dy = Math.atan2(Math.sin(turnTo - d.yaw), Math.cos(turnTo - d.yaw)); d.yaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * (d.state === 'flee' ? 2.5 : 1.2) * Math.min(1, 0.3 + d.speed));
        d.speed += (want - d.speed) * Math.min(1, dt * (d.state === 'flee' ? 2.0 : 1.4));
        const nx = d.x + Math.sin(d.yaw) * d.speed * dt, nz = d.z + Math.cos(d.yaw) * d.speed * dt;
        if (fits(nx, nz, d.yaw, d.s) || !fits(d.x, d.z, d.yaw, d.s)) { d.x = nx; d.z = nz; } else d.speed *= 0.5;
        const y = heightAt(d.x, d.z);
        // the legs: walked by the gait over the ground; the body rides on them
        const { body } = d.gait.step(dt, { position: [d.x, y, d.z], yaw: d.yaw, speed: d.speed });
        d.mesh.position.set(d.x, y + body.lift, d.z);
        const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
        d.mesh.quaternion.copy(yawQ);
        d.mesh.updateMatrixWorld(true);
        // head: down to browse, bobbing with the walk, a little up when it bounds; ears flicking now and then
        d.B.neck.rotation.x = d.look * 0.95 - (d.state === 'flee' ? 0.15 : 0) + body.bob * 0.05;
        d.B.head.rotation.x = d.look * 0.45 - body.bob * 0.04;
        d.earT = (d.earT ?? Math.random() * 3) - dt; if (d.earT < 0) { d.earT = 0.8 + Math.random() * 3; d.flick = 0.25; d.earSide = Math.random() < 0.5 ? 'earL' : 'earR'; }
        d.flick = Math.max(0, (d.flick ?? 0) - dt);
        for (const e of ['earL', 'earR']) d.B[e].rotation.z = (e === d.earSide ? Math.sin(d.flick * 40) * d.flick * 2.2 : 0) + (d.state === 'alert' ? (e === 'earL' ? -0.25 : 0.25) : 0);
        d.B.tail.rotation.x = d.state === 'graze' ? 0 : -1.2;
        d.mesh.updateMatrixWorld(true);
        // each leg's bones pointed along the gait's joints
        d.gait.legs.forEach(l => { const lb = d.legBones[l.name], J = l.joints; for (let j = 0; j < 3 && j + 1 < J.length; j++) aimBone(lb[j], J[j], J[j + 1], yawQ); });
      }
    },
  };
}
