// Getting about: look round from a point (drag to turn, scroll to move in), or walk the forest at eye height (click to take
// the mouse; W A S D or the arrows to walk, Shift to run, mouse to look; F to fly instead, Space and C to rise and sink;
// Esc to let go). Walking keeps to the ground and goes round the trunks.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createExplore(camera, dom, { heightAt, trunks }) {
  const orbit = new OrbitControls(camera, dom); orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.9;   // (looking up a slope is allowed)
  let mode = 'orbit', locked = false, yaw = 0, pitch = 0, fly = false, vy = 0;
  const keys = new Set(), listeners = new Set();
  const notify = () => listeners.forEach(f => f({ mode, fly, locked }));
  addEventListener('keydown', e => {
    if (e.target?.tagName === 'INPUT') return;
    keys.add(e.code);
    if (e.code === 'KeyF' && mode === 'walk') { fly = !fly; notify(); }
  });
  addEventListener('keyup', e => keys.delete(e.code));
  document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === dom; notify(); });
  dom.addEventListener('mousemove', e => { if (mode !== 'walk' || !locked) return; yaw -= e.movementX * 0.0022; pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * 0.0022)); });
  dom.addEventListener('click', () => { if (mode === 'walk' && !locked) dom.requestPointerLock?.(); });
  // trunks near a point, from a coarse grid of the forest
  const cell = 8, grid = new Map();
  for (const t of trunks) { const k = `${Math.floor(t.x / cell)},${Math.floor(t.z / cell)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
  const pushOut = p => {
    const ci = Math.floor(p.x / cell), ck = Math.floor(p.z / cell);
    for (let b = ck - 1; b <= ck + 1; b++) for (let a = ci - 1; a <= ci + 1; a++) for (const t of grid.get(`${a},${b}`) ?? []) {
      const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz), r = t.r + 0.35;
      if (d < r && d > 1e-4) { p.x = t.x + dx / d * r; p.z = t.z + dz / d * r; }
    }
  };
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();
  return {
    orbit, onChange: f => listeners.add(f),
    get mode() { return mode; }, get fly() { return fly; },
    setMode(m) {
      mode = m;
      if (m === 'walk') {
        orbit.enabled = false;
        const d = new THREE.Vector3(); camera.getWorldDirection(d); yaw = Math.atan2(-d.x, -d.z); pitch = Math.asin(Math.max(-1, Math.min(1, d.y))) * 0.5;
        if (!fly) camera.position.y = heightAt(camera.position.x, camera.position.z) + 1.7;
      } else { orbit.enabled = true; document.exitPointerLock?.(); const d = new THREE.Vector3(); camera.getWorldDirection(d); orbit.target.copy(camera.position).addScaledVector(d, 12); }
      notify();
    },
    // the camera put somewhere by the tour: orbit round where it looks
    lookFrom(pos, target) { camera.position.copy(pos); orbit.target.copy(target); camera.lookAt(target); orbit.update(); const d = new THREE.Vector3(); camera.getWorldDirection(d); yaw = Math.atan2(-d.x, -d.z); pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); },
    update(dt) {
      if (mode !== 'walk') { orbit.update(); return; }
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight'), speed = (fly ? 16 : 1.6) * (run ? 3.2 : 1);
      const mv = new THREE.Vector3();
      if (keys.has('KeyW') || keys.has('ArrowUp')) mv.add(fwd);
      if (keys.has('KeyS') || keys.has('ArrowDown')) mv.sub(fwd);
      if (keys.has('KeyD') || keys.has('ArrowRight')) mv.add(right);
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mv.sub(right);
      if (mv.lengthSq() > 0) mv.normalize().multiplyScalar(speed * dt);
      if (fly) { if (fly && (keys.has('KeyW') || keys.has('ArrowUp'))) mv.y += Math.sin(pitch) * speed * dt; if (keys.has('Space')) mv.y += speed * dt; if (keys.has('KeyC')) mv.y -= speed * dt; }
      camera.position.add(mv);
      const g = heightAt(camera.position.x, camera.position.z);
      if (!fly) {
        pushOut(camera.position);
        // a step's bob as you walk, settling when you stop
        const want = g + 1.7 + (mv.lengthSq() > 0 ? Math.sin(performance.now() / 1000 * (run ? 9 : 6)) * 0.025 : 0);
        camera.position.y += (want - camera.position.y) * Math.min(1, dt * 10);
      } else camera.position.y = Math.max(camera.position.y, g + 0.8);
    },
  };
}
