// magicSound.js  —  One job: the magical sound when the welcome scroll opens.
//
// INTEROPERABILITY: the browser calls the Freesound API directly (https://freesound.org/docs/api/)
//   GET https://freesound.org/apiv2/search/?query=magic chime sparkle&filter=...&fields=...&token=KEY
//   → JSON { results: [ { name, username, license, url, previews: { "preview-hq-mp3": "https://cdn.freesound.org/..." } } ] }
// We pick one result at random and play its MP3 preview with an <audio> element.
//
// Fallback: no key, no internet, or Freesound down → a chime synthesised with the Web Audio API.
//
// ⚠ KNOWN WEAKNESS (say this in the video): this key is in browser code, so anyone can read it in DevTools.
//   Better design: our own server calls Freesound and keeps the key secret (a "proxy").

import { isMuted } from "./audio.js";

// 1. Get a free key: https://freesound.org/apiv2/apply/  → paste the "Client secret/Api key" here
const FREESOUND_KEY = "PASTE_YOUR_FREESOUND_KEY";

const SEARCH_URL = "https://freesound.org/apiv2/search/";
const FREESOUND_URL = /^https:\/\/([a-z0-9-]+\.)*freesound\.org\//;  // only ever play Freesound addresses
const CACHE_KEY = "th_magic_sounds";                            // one search per browser tab, not per opening

// What to look for: short, sparkly, magical sounds that are free to use (CC0)
const SEARCH = {
  query: "magic chime sparkle",
  filter: 'duration:[0.8 TO 5] license:"Creative Commons 0"',
  fields: "id,name,username,license,url,previews",
  sort: "rating_desc",
  page_size: "30"
};

// ---------- 1. sound from the Freesound API ----------
/** Search Freesound (or reuse this tab's earlier result) → list of { url, name, author, page } */
async function searchSounds(timeoutMs = 4000) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* storage blocked: just search again */ }

  if (!FREESOUND_KEY || FREESOUND_KEY.startsWith("PASTE")) throw new Error("no Freesound key set");
  const params = new URLSearchParams({ ...SEARCH, token: FREESOUND_KEY });
  const res = await fetch(`${SEARCH_URL}?${params}`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error("Freesound error " + res.status);       // 401 = wrong key, 429 = too many requests
  const data = await res.json();

  const list = (Array.isArray(data.results) ? data.results : [])
    .map(s => ({
      url: s.previews?.["preview-hq-mp3"] || s.previews?.["preview-lq-mp3"] || "",
      name: String(s.name || "Magic sound").slice(0, 60),
      author: String(s.username || "unknown").slice(0, 40),
      page: String(s.url || "")
    }))
    .filter(s => FREESOUND_URL.test(s.url));                         // never trust other addresses
  if (!list.length) throw new Error("Freesound returned no sounds");
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  return list;
}

/**
 * Start loading a magical sound in the background (call this when the scroll appears).
 * Returns { ready, play(), credit() }:
 *   ready   – Promise that settles once we know which sound we'll use
 *   play()  – plays the Freesound sound if it has loaded, otherwise the Web Audio chime. Returns "api" | "synth" | "muted".
 *   credit()– { text, link } to show under the scroll (Freesound asks you to credit authors)
 */
export function prepareMagicSound() {
  let info = null, audio = null, loaded = false;

  const ready = searchSounds()
    .then(list => new Promise(resolve => {
      info = list[Math.floor(Math.random() * list.length)];
      audio = new Audio();
      audio.preload = "auto";
      audio.volume = 0.8;
      audio.oncanplaythrough = () => { loaded = true; resolve(); };
      audio.onerror = () => { info = null; resolve(); };            // broken file → use the chime
      setTimeout(resolve, 5000);
      audio.src = info.url;
    }))
    .catch(e => console.info("Freesound unavailable, using Web Audio chime:", e.message));

  return {
    ready,
    play() {
      if (isMuted()) return "muted";
      if (info && loaded) {
        audio.currentTime = 0;
        audio.play().catch(() => sparkle());                       // autoplay refused → chime instead
        return "api";
      }
      sparkle();
      return "synth";
    },
    credit() {
      if (info && loaded) return {
        text: `Sound: “${info.name}” by ${info.author} · Freesound (CC0)`,
        link: FREESOUND_URL.test(info.page) ? info.page : null
      };
      return { text: "Sound: magic chime made live with the Web Audio API", link: null };
    }
  };
}

// ---------- 2. Web Audio fallback (no files, no network) ----------
let ctx = null;
function audioCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx ||= new AC();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

/** One bell-like note: a sine plus a quiet overtone, fading out, through a soft echo. */
function bell(c, out, freq, when, length = 1.4, level = 0.22) {
  [[1, level], [2.01, level * 0.35], [3.98, level * 0.12]].forEach(([mult, vol]) => {
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, when + length / mult);
    osc.connect(g).connect(out);
    osc.start(when); osc.stop(when + length + 0.05);
  });
}

/** Echo bus: dry + a feedback delay, so notes shimmer like a music box in a cave.
 *  Built once and reused (a new feedback loop per note would never be freed). */
let echo = null;
function echoBus(c) {
  if (echo) return echo;
  const input = c.createGain(), delay = c.createDelay(1), fb = c.createGain(), tone = c.createBiquadFilter();
  delay.delayTime.value = 0.19; fb.gain.value = 0.38; tone.type = "lowpass"; tone.frequency.value = 3800;
  input.connect(c.destination);
  input.connect(delay); delay.connect(tone).connect(fb).connect(delay); tone.connect(c.destination);
  return (echo = input);
}

/** Rising sparkle arpeggio (pentatonic, so it always sounds "magic"). */
export function sparkle() {
  const c = audioCtx(); if (!c || isMuted()) return;
  const out = echoBus(c), t = c.currentTime + 0.02;
  [1047, 1319, 1568, 1760, 2093, 2637, 3136].forEach((f, i) => bell(c, out, f, t + i * 0.075, 1.6, 0.16));
  bell(c, out, 523, t, 2.2, 0.12);                                   // warm low note underneath
}

/** Short chime for tapping a tool; each tool gets its own note. */
export function chime(index = 0) {
  const c = audioCtx(); if (!c || isMuted()) return;
  const notes = [784, 988, 1175, 1568];
  const out = echoBus(c), t = c.currentTime + 0.01, f = notes[index % notes.length];
  bell(c, out, f, t, 0.9, 0.18);
  bell(c, out, f * 1.5, t + 0.07, 0.7, 0.1);
}
