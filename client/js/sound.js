// Manages game sound effects, audio playback, sound preferences, and event based sound triggers using the Web Audio API.
import { emit, on, GameEvents } from "./eventBus.js";

const STORAGE_KEY = "the-missing-piece-sound";
let enabled = readSetting();
let context = null;
let lastTickSecond = null;

function readSetting() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true; // storage blocked: sound on, setting not remembered
  }
}

function saveSetting() {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
  }
}

// Browsers only allow sound after the player has clicked or typed, which is
// always true here: every sound follows an answer, a click or a timer the player started.
function audio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  context ??= new AudioContextClass();
  if (context.state === "suspended") context.resume();
  return context;
}

// One note: an oscillator with a short fade in and out, so it never clicks.
function tone(frequency, startSeconds, durationSeconds, { type = "sine", volume = 0.16, slideTo = null } = {}) {
  const ac = audio();
  if (!ac) return;
  const start = ac.currentTime + startSeconds;
  const end = start + durationSeconds;
  const oscillator = ac.createOscillator();
  const gain = ac.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, end);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(gain).connect(ac.destination);
  oscillator.start(start);
  oscillator.stop(end + 0.05);
}

const notes = (frequencies, gap, length, options) =>
  frequencies.forEach((frequency, i) => tone(frequency, i * gap, length, options));

export const SOUNDS = Object.freeze({
  correct: () => notes([660, 880], 0.1, 0.22, { type: "triangle" }),
  wrong: () => tone(220, 0, 0.4, { type: "sawtooth", volume: 0.07, slideTo: 130 }),
  gambleWon: () => notes([523, 784, 1047, 1319], 0.08, 0.2, { type: "triangle" }),
  tick: () => tone(1100, 0, 0.05, { type: "square", volume: 0.04 }),
  achievement: () => notes([784, 988, 1175, 1568], 0.07, 0.2, { volume: 0.12 }),
  restored: () => {
    notes([523, 659, 784, 1047], 0.14, 0.4, { type: "triangle" });
    tone(1047, 0.62, 1.1, { volume: 0.1 });
    tone(1319, 0.62, 1.1, { volume: 0.06 });
  },
});

export function play(name) {
  if (enabled) SOUNDS[name]?.();
}

export function isSoundEnabled() {
  return enabled;
}

// ---------- game events sounds ----------

on(GameEvents.ANSWER_VALIDATED, ({ result }) => {
  if (result.outcome !== "correct") play("wrong");
  else play(result.gambled ? "gambleWon" : "correct");
});

on(GameEvents.TIMER_STARTED, () => (lastTickSecond = null));

on(GameEvents.TIMER_TICK, ({ remainingMs }) => {
  const second = Math.ceil(remainingMs / 1000);
  if (second > 0 && second <= 5 && second !== lastTickSecond) play("tick"); // the last five seconds
  lastTickSecond = second;
});

on(GameEvents.ACHIEVEMENT_UNLOCKED, () => play("achievement"));
on(GameEvents.KINGDOM_RESTORED, () => play("restored"));

// ---------- the sound button (any page with #sound toggle) ----------

function renderToggle(button) {
  button.textContent = enabled ? "🔊 Sound on" : "🔇 Sound off";
  button.setAttribute("aria-pressed", String(enabled));
}

const toggle = document.getElementById("sound-toggle");
if (toggle) {
  renderToggle(toggle);
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    enabled = !enabled;
    saveSetting();
    renderToggle(toggle);
    emit(GameEvents.SOUND_TOGGLED, { enabled });
    play("correct"); // a short preview when switching on
  });
}
