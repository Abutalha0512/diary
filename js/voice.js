// Voice notes: recording one, and the taped strip that plays it back.
import { h, icon, buzz, clock } from './ui.js';
import { native } from './native.js';

const BARS = 44;
const LONGEST = 60 * 60; // seconds
export const length = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

/** Squeeze any number of loudness samples into a fixed row of bars, 0 to 100. */
export function peaks(samples, bars = BARS) {
  if (!samples.length) return Array(bars).fill(6);
  const top = Math.max(...samples, 0.02);
  return Array.from({ length: bars }, (_, i) => {
    const a = Math.floor((i * samples.length) / bars), b = Math.max(a + 1, Math.floor(((i + 1) * samples.length) / bars));
    return Math.max(6, Math.round((Math.max(...samples.slice(a, b)) / top) * 100));
  });
}

/** How long it plays, or null when this device cannot play it. */
export async function duration(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const a = new Audio();
    a.preload = 'metadata';
    await new Promise((ok, no) => { a.onloadedmetadata = ok; a.onerror = no; setTimeout(no, 8000); a.src = url; });
    if (a.duration === Infinity) {
      await new Promise((ok) => { a.ondurationchange = () => a.duration !== Infinity && ok(); setTimeout(ok, 3000); a.currentTime = 1e7; });
    }
    return Number.isFinite(a.duration) && a.duration > 0 ? a.duration : null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

let awake = null;
async function stayAwake(on) {
  if (native) { native.awake(on); return; }
  try { if (on) awake = await navigator.wakeLock?.request('screen'); else { awake?.release(); awake = null; } } catch { /* the screen may dim: not a problem */ }
}

/** Starts recording. Resolves to controls, or rejects when the microphone is refused. */
export async function record({ ontick, onfull, oncut }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let rec;
  try { rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 40_000 }); } catch (e) { release(); throw e; }
  let ctx = null, ear = null;
  try { // only for the moving bars: it never needs the speaker, and the recording goes on without it
    ctx = new AudioContext({ sinkId: { type: 'none' } });
    ear = ctx.createAnalyser();
    ear.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(ear);
  } catch { ear = null; }
  const wave = new Float32Array(1024);
  const loud = [];
  const parts = [];
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };

  const from = performance.now();
  const secs = () => (performance.now() - from) / 1000;
  const timer = setInterval(() => {
    ear?.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const v of wave) sum += v * v;
    loud.push(Math.sqrt(sum / wave.length));
    ontick(secs(), loud);
    if (secs() >= LONGEST) onfull();
  }, 100);
  stream.getAudioTracks()[0].onended = () => oncut(); // another app took the microphone, or it was unplugged
  try { rec.start(1000); } catch (e) { clearInterval(timer); release(); ctx?.close(); throw e; }
  stayAwake(true);
  buzz(15);

  let ended = null;
  const end = () => (ended ||= new Promise((resolve) => {
    const s = secs();
    clearInterval(timer);
    const finish = async () => {
      release();
      ctx?.close().catch(() => {});
      stayAwake(false);
      const kind = (rec.mimeType || type || 'audio/webm').split(';')[0];
      const blob = new Blob(parts, { type: kind });
      const real = blob.size ? await duration(blob) : null;
      resolve({ secs: real ?? s, type: kind, peaks: peaks(loud), blob });
    };
    if (rec.state === 'inactive') finish(); else { rec.onstop = finish; rec.stop(); }
  }));
  return { end };
}

/* ---- Playing ---- */

let playing = null; // one voice at a time
export const isPlaying = () => !!playing;
export function hush() { playing?.stop(); }

/** The strip on the page. load() gives an object URL, or null when the note cannot be opened. */
export function strip(v, load, { onremove, onname } = {}) {
  const bars = h('span.bars', { ariaHidden: 'true' }, v.peaks.map((p) => h('i', { style: `--h:${p}%` })));
  const time = h('span.time', length(v.secs));
  const seek = h('input', { type: 'range', min: 0, max: Math.max(1, Math.round(v.secs * 10)), value: 0, 'aria-label': 'Position in the voice note' });
  const button = h('button.play', { type: 'button', ariaLabel: 'Play voice note' }, icon('play'));
  const said = v.at && v.timed !== false ? clock(new Date(v.at)) : '';
  const name = onname
    ? h('input.title', { type: 'text', value: v.name || '', maxLength: 80, placeholder: 'Name this note', 'aria-label': 'Name of the voice note', autocomplete: 'off', oninput: () => onname(name.value.trim()) })
    : v.name || said ? h('span.title', v.name ? h('b', v.name) : null, said ? h('span', said) : null) : null;
  const el = h(`div.voice${name ? '.named' : ''}`, button, h('span.middle', name, h('span.track', bars, seek)), time,
    onremove ? h('button.remove', { type: 'button', ariaLabel: 'Remove voice note', onclick: () => { me.stop(); onremove(v.id); } }, icon('close')) : null);
  el.addEventListener('click', (e) => e.stopPropagation());
  let audio = null, frame = 0, dragging = false;

  const show = (t) => {
    const part = Math.min(1, t / v.secs);
    [...bars.children].forEach((b, i) => b.classList.toggle('done', part > 0 && i / v.peaks.length <= part));
    if (!dragging) seek.value = Math.round(t * 10);
    time.textContent = length(t > 0 ? t : v.secs);
  };
  const follow = () => { show(audio.currentTime); frame = requestAnimationFrame(follow); };
  const face = (on) => {
    button.replaceChildren(icon(on ? 'pause' : 'play'));
    button.ariaLabel = on ? 'Pause voice note' : 'Play voice note';
    el.classList.toggle('on', on);
  };
  const pause = () => { audio?.pause(); cancelAnimationFrame(frame); face(false); if (playing === me) playing = null; };
  const me = { stop: () => { pause(); if (audio) audio.currentTime = 0; show(0); } };

  let loading = null;
  const ready = () => (loading ||= prepare());
  const prepare = async () => {
    const url = await load();
    if (!url) { time.textContent = 'Can’t open'; button.disabled = true; return false; }
    audio = new Audio(url);
    audio.onended = () => me.stop();
    await new Promise((r) => { audio.onloadedmetadata = r; audio.onerror = r; });
    if (audio.error) { time.textContent = 'Can’t play'; button.disabled = true; return false; }
    if (audio.duration === Infinity) {
      // Fresh recordings don't state their length. Jumping past the end makes the browser work it out, so seeking is possible.
      await new Promise((r) => { audio.ondurationchange = () => { if (audio.duration !== Infinity) r(); }; setTimeout(r, 1500); audio.currentTime = 1e7; });
      audio.currentTime = 0;
    }
    return true;
  };
  button.addEventListener('click', async () => {
    if (playing === me) { pause(); return; }
    hush();
    const from = seek.value / 10;
    if (!(await ready()) || !el.isConnected || playing) return; // the page was turned, or tapped twice, meanwhile
    playing = me;
    if (Math.abs(audio.currentTime - from) > 0.2) audio.currentTime = from;
    try { await audio.play(); face(true); follow(); } catch { pause(); }
  });
  seek.addEventListener('input', () => { dragging = true; show(seek.value / 10); });
  seek.addEventListener('change', async () => { dragging = false; const t = seek.value / 10; if (await ready()) audio.currentTime = t; });
  return el;
}
