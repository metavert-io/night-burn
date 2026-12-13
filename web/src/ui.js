// The page's controls: the start screen (four ways in), the caption and the hint at the bottom, the panel for the phase
// you are in (the light and the wind in the forest; wind, drought, the fire's pace, lightning, lighting a fire, digging a
// break and calling the air tanker during the burn; the years after), and the buttons along the top (walk or look, sound,
// back to the start). Plain DOM, styled in style.css; no browser dialogs.
export function createUI(o) {
  const $ = id => document.getElementById(id);
  const panel = $('panel'), hint = $('hint'), status = $('status');
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  function slider(label, min, max, value, fmt, on, step = 1) {
    const l = el('label', 'ctl'); l.innerHTML = `<div class="row"><span>${label}</span><span class="v"></span></div><input type="range" min="${min}" max="${max}" step="${step}" value="${value}">`;
    const input = l.querySelector('input'), v = l.querySelector('.v'), show = () => (v.textContent = fmt(+input.value));
    input.addEventListener('input', () => { show(); on(+input.value); }); show();
    panel.appendChild(l); return { set: x => { input.value = x; show(); }, el: l };
  }
  function button(text, on, cls = '') { const b = el('button', cls, text); b.onclick = () => on(b); panel.appendChild(b); return b; }
  function row(...buttons) { const r = el('div', 'btnrow'); for (const b of buttons) r.appendChild(b); panel.appendChild(r); return r; }
  const compass = deg => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];

  function forestPanel() {
    panel.innerHTML = '';
    slider('Light', 0, 100, o.state.tod * 100, v => (v < 25 ? 'golden hour' : v < 60 ? 'dusk' : v < 85 ? 'moonrise' : 'moonlit night'), v => o.onLight(v / 100));
    slider('Wind', 0, 15, o.state.wind, v => (v < 1 ? 'still' : `${v} m/s`), v => o.onWind(v));
  }
  function burnPanel() {
    panel.innerHTML = '';
    slider('Wind', 0, 20, o.state.wind, v => `${v} m/s`, v => o.onWind(v));
    slider('Blowing toward', 0, 359, o.state.toward, v => compass(v), v => o.onToward(v), 5);
    slider('Drought', 0, 100, o.state.drought * 100, v => (v < 30 ? 'damp' : v < 60 ? 'dry' : v < 85 ? 'very dry' : 'extreme'), v => o.onDrought(v / 100));
    slider('Fire speed', 1, 40, o.state.pace, v => `${v} x`, v => o.onPace(v));
    const a = el('button', '', 'Lightning'); a.onclick = () => o.onLightning();
    const b = el('button', 'mode', 'Light a fire'); b.onclick = () => setMode('ignite', b);
    const c = el('button', 'mode', 'Dig a firebreak'); c.onclick = () => setMode('dig', c);
    const d = el('button', '', 'Air tanker'); d.onclick = () => o.onTanker(); d.disabled = !o.state.tankerReady; tankerBtn = d;
    row(a, b); row(c, d);
  }
  function afterPanel() {
    panel.innerHTML = '';
    const years = slider('Years after', 0, 60, o.state.years, v => (v < 0.05 ? 'the morning after' : v < 1 ? `${Math.round(v * 12)} months` : `${v.toFixed(v < 10 ? 1 : 0)} years`), v => o.onYears(v), 0.1);
    const p = el('button', '', o.state.playing ? 'Pause' : 'Let the years pass'); p.onclick = () => { o.state.playing = !o.state.playing; p.textContent = o.state.playing ? 'Pause' : 'Let the years pass'; o.onPlay(o.state.playing); };
    row(p);
    return years;
  }
  let mode = null, modeBtn = null, tankerBtn = null;
  function setMode(m, b) {
    if (modeBtn) modeBtn.classList.remove('on');
    if (mode === m) { mode = null; modeBtn = null; o.onMode(null); return; }
    mode = m; modeBtn = b; b.classList.add('on'); o.onMode(m);
  }
  let yearsCtl = null;
  const phases = { forest: forestPanel, burn: burnPanel, after: () => { yearsCtl = afterPanel(); } };
  const top = $('top');
  const walk = el('button', '', 'Walk'); walk.onclick = () => o.onWalk();
  const sound = el('button', '', 'Sound on'); sound.onclick = () => { const on = sound.textContent === 'Sound on'; sound.textContent = on ? 'Sound off' : 'Sound on'; o.onMute(on); };
  const home = el('button', '', 'Start'); home.onclick = () => o.onHome();
  top.append(walk, sound, home);
  // the start screen's buttons
  for (const [id, fn] of [['go-tour', () => o.onStart('tour')], ['go-forest', () => o.onStart('forest')], ['go-burn', () => o.onStart('burn')], ['go-after', () => o.onStart('after')]]) $(id).onclick = fn;
  return {
    phase(p, title, text) { $('cap-k').textContent = title; $('cap-t').textContent = text; phases[p]?.(); document.body.dataset.phase = p; },
    hint(t) { hint.textContent = t; },
    status(t) { status.textContent = t; },
    ready() { for (const id of ['go-tour', 'go-forest', 'go-burn', 'go-after']) $(id).disabled = false; $('load').textContent = 'Ready. Turn your sound on.'; },
    progress(f, label) { $('fill').style.width = `${(f * 100).toFixed(1)}%`; if (label) $('load').textContent = label; },
    hideStart() { $('start').classList.add('gone'); },
    showStart() { $('start').classList.remove('gone'); },
    walkLabel(walking) { walk.textContent = walking ? 'Look around' : 'Walk'; },
    caption(k, t) { const c = $('caption'); if (!k) { c.classList.remove('on'); return; } c.querySelector('.k').textContent = k; c.querySelector('.t').textContent = t; c.classList.add('on'); },
    setYears(v) { yearsCtl?.set(v); },
    tankerReady(on) { if (tankerBtn) tankerBtn.disabled = !on; },
    touring(on) { document.body.classList.toggle('touring', on); },
    get mode() { return mode; },
    clearMode() { if (modeBtn) modeBtn.classList.remove('on'); mode = null; modeBtn = null; },
  };
}
