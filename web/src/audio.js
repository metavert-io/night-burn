// The sound, made in the page from what the simulation does (no recordings): the wind in the pines (rising with the wind's
// speed, in gusts), the creek (louder as you come near it), birds singing at evening and crickets at night, the fire's roar
// (its loudness from how much is burning near you and how fiercely), its crackle, limbs breaking and trees going down,
// thunder late by the distance from the bolt's own channel, the air tanker's engines (Doppler-shifted as it passes) and its
// load coming down through the crowns. One-shot sounds are placed where they happen and heard from the
// camera. The samples come from Daedala's sound module (daedala/sound).
import { noise, crackle, woodBreak, birdCall, thunder } from 'daedala/sound';

export function createAudio() {
  let ctx = null, master = null, started = false, muted = false;
  const live = {};
  const buf = (samples, sr) => { const b = ctx.createBuffer(1, samples.length, sr); b.copyToChannel(samples, 0); return b; };
  function loop(samples, sr, chain) { const s = ctx.createBufferSource(); s.buffer = buf(samples, sr); s.loop = true; let n = s; for (const c of chain) { n.connect(c); n = c; } n.connect(master); s.start(); return s; }
  const filt = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  function start() {
    if (started) return; started = true;
    ctx = new AudioContext(); const sr = ctx.sampleRate;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; master.connect(comp); comp.connect(ctx.destination);
    // wind in the pines: a broad rush and the needles' hiss
    live.windG = gain(0); live.hissG = gain(0);
    loop(noise(sr, 6, 'pink', 3), sr, [filt('bandpass', 500, 0.6), live.windG]);
    loop(noise(sr, 5, 'white', 4), sr, [filt('highpass', 2500), filt('lowpass', 7000), live.hissG]);
    // the creek: babble (band-passed noise whose gain flutters) near the water
    live.creekG = gain(0);
    const cb = filt('bandpass', 900, 0.9); live.creekF = cb;
    loop(noise(sr, 4, 'white', 5), sr, [cb, filt('peaking', 2200, 2), live.creekG]);
    // the fire: a low roar and a loop of crackle, both by how much burns near you
    live.roarG = gain(0); live.roarF = filt('lowpass', 300, 0.8);
    loop(noise(sr, 6, 'brown', 6), sr, [live.roarF, live.roarG]);
    live.crackG = gain(0);
    loop(crackle({ sampleRate: sr, seconds: 4, rate: 22, seed: 7 }).samples, sr, [filt('highpass', 600), live.crackG]);
    // crickets at night: pulse trains near 4.6 kHz
    live.cricketG = gain(0);
    { const n = Math.round(sr * 2), c = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr, chirp = (t * 2.8) % 1 < 0.25 ? 1 : 0, pulse = (t * 60) % 1 < 0.5 ? 1 : 0; c[i] = Math.sin(2 * Math.PI * 4600 * t) * chirp * pulse * 0.4; } loop(c, sr, [live.cricketG]); }
    live.birdTimer = 0;
    // the air tanker: four turboprops (the blades' passing tones, each engine a little apart so they beat) and the turbines'
    // whine, placed where the plane is, its pitch shifted by its speed toward you (Doppler) and duller far off
    {
      const n = Math.round(sr * 2), e = new Float32Array(n);
      for (let i = 0; i < n; i++) { const t = i / sr; let v = 0; for (let k = 0; k < 4; k++) { const f = 68 + 0.5 * k; for (let h = 1; h <= 9; h++) v += Math.sin(2 * Math.PI * f * h * t + k * 1.7 + h * 0.9) / h ** 1.15; } v += 0.12 * Math.sin(2 * Math.PI * 1400 * t) * (1 + 0.3 * Math.sin(2 * Math.PI * 3 * t)); e[i] = v * 0.08; }
      const nz = noise(sr, 2, 'pink', 9); for (let i = 0; i < n; i++) e[i] += nz.samples ? nz.samples[i] * 0.15 : nz[i] * 0.15;
      live.planeSrc = ctx.createBufferSource(); live.planeSrc.buffer = buf(e, sr); live.planeSrc.loop = true;
      live.planeG = gain(0); live.planeF = filt('lowpass', 6000, 0.5);
      live.planeP = ctx.createPanner(); live.planeP.panningModel = 'equalpower'; live.planeP.distanceModel = 'inverse'; live.planeP.refDistance = 80; live.planeP.rolloffFactor = 1;
      live.planeSrc.connect(live.planeF); live.planeF.connect(live.planeG); live.planeG.connect(live.planeP); live.planeP.connect(master); live.planeSrc.start();
      // the retardant coming down through the crowns: a rushing hiss, like a cloudburst
      live.rainG = gain(0); live.rainP = ctx.createPanner(); live.rainP.panningModel = 'equalpower'; live.rainP.refDistance = 60;
      const rs = ctx.createBufferSource(); const rn = noise(sr, 4, 'white', 11); rs.buffer = buf(rn.samples ?? rn, sr); rs.loop = true;
      rs.connect(filt('bandpass', 2600, 0.4)).connect(live.rainG); live.rainG.connect(live.rainP); live.rainP.connect(master); rs.start();
    }
  }
  // a one-shot placed in the world
  function play(samples, at, { gain: g = 1, delay = 0, rate = 1, sr = ctx?.sampleRate } = {}) {
    if (!ctx) return;
    const s = ctx.createBufferSource(); s.buffer = buf(samples, sr); s.playbackRate.value = rate;
    const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 8; p.rolloffFactor = 1.1;
    p.positionX.value = at[0]; p.positionY.value = at[1]; p.positionZ.value = at[2];
    const gg = gain(g); s.connect(gg); gg.connect(p); p.connect(master); s.start(ctx.currentTime + delay);
  }
  return {
    start, get started() { return started; },
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.8; },
    // each frame: the listener, and the levels of the continuous sounds
    update(camera, { wind = 3, creekDist = 1e9, fire = 0, fireNear = 0, night = 0, birds = 1, dt = 1 / 60, birdAt, plane = null }) {
      if (!ctx) return;
      const l = ctx.listener, p = camera.position, d = camera.getWorldDirection(camera.userData._d ??= new camera.position.constructor());
      if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = d.x; l.forwardY.value = d.y; l.forwardZ.value = d.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
      const t = ctx.currentTime, gust = 0.6 + 0.4 * Math.sin(t * 0.31) * Math.sin(t * 0.13 + 1);
      const ramp = (param, v) => param.setTargetAtTime(v, t, 0.25);
      ramp(live.windG.gain, Math.min(0.5, 0.025 * wind * gust)); ramp(live.hissG.gain, Math.min(0.12, 0.006 * wind * wind * gust * 0.3));
      ramp(live.creekG.gain, 0.35 / (1 + (creekDist / 18) ** 2)); live.creekF.frequency.setTargetAtTime(800 + 300 * Math.sin(t * 3.1), t, 0.05);
      // the roar: deeper and louder the bigger it is
      ramp(live.roarG.gain, Math.min(1.2, fire * 0.9)); ramp(live.roarF.frequency, 220 + 600 * Math.min(1, fire)); ramp(live.crackG.gain, Math.min(0.7, fireNear * 0.8));
      ramp(live.cricketG.gain, night * 0.05 * (1 - Math.min(1, fire * 3)));
      if (live.planeG) {
        if (plane) {
          const [x, y, z] = plane.pos, dx = x - p.x, dy = y - p.y, dz = z - p.z, r = Math.hypot(dx, dy, dz) || 1, vr = -(plane.vel[0] * dx + plane.vel[1] * dy + plane.vel[2] * dz) / r;
          live.planeP.positionX.value = x; live.planeP.positionY.value = y; live.planeP.positionZ.value = z;
          live.planeSrc.playbackRate.setTargetAtTime(343 / (343 - vr), t, 0.05);
          ramp(live.planeG.gain, 2.2); live.planeF.frequency.setTargetAtTime(Math.max(500, 9000 - r * 6), t, 0.2);
          if (plane.rain) { live.rainP.positionX.value = plane.rain[0]; live.rainP.positionY.value = plane.rain[1]; live.rainP.positionZ.value = plane.rain[2]; }
          ramp(live.rainG.gain, plane.rain ? 0.9 * plane.rain[3] : 0);
        } else { ramp(live.planeG.gain, 0); ramp(live.rainG.gain, 0); }
      }
      // birds: now and then one sings from the trees round you (not at night, not near a fire)
      live.birdTimer -= dt;
      if (live.birdTimer <= 0 && birds > 0 && night < 0.6 && fire < 0.05 && birdAt) {
        live.birdTimer = 0.8 + Math.random() * 3.5 / birds;
        const kind = Math.random(), s = birdCall({ sampleRate: ctx.sampleRate, seed: Math.floor(Math.random() * 1e6), notes: 3 + Math.floor(Math.random() * 6), low: kind < 0.5 ? 2400 : 3400, high: kind < 0.5 ? 4800 : 7200 });
        play(s.samples, birdAt(), { gain: 0.35 });
      }
    },
    crack(at, size = 0.5) { if (ctx) play(woodBreak({ sampleRate: ctx.sampleRate, seed: Math.floor(Math.random() * 1e6), size }).samples, at, { gain: 0.6 + size }); },
    thunder(points, listener, at) {
      if (!ctx) return 0;
      const th = thunder({ sampleRate: ctx.sampleRate, points, listener, seed: Math.floor(Math.random() * 1e6) });
      play(th.samples, at, { gain: 4.5, delay: th.delay });
      return th.delay;
    },
  };
}
