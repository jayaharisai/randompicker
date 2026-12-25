// Puts it all in motion: sound, time of day, and one loop for everything.

// ---------- Sound (made on the fly, no files; off until asked for) ----------

const sound = (() => {
  let audio = null;
  let on = false;

  // A note that slides from one pitch to another and fades away.
  function tone(from, to, length, volume, wait = 0, type = 'sine') {
    if (!on) return;
    const start = audio.currentTime + wait;
    const voice = audio.createOscillator(), level = audio.createGain();
    voice.type = type;
    voice.frequency.setValueAtTime(from, start);
    voice.frequency.exponentialRampToValueAtTime(to, start + length);
    level.gain.setValueAtTime(0.0001, start);
    level.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, start + length);
    voice.connect(level).connect(audio.destination);
    voice.start(start);
    voice.stop(start + length + 0.05);
  }

  return {
    toggle() {
      on = !on;
      if (on) {
        audio = audio || new (window.AudioContext || window.webkitAudioContext)();
        audio.resume();
        this.plop();
      }
      return on;
    },
    plop() {
      tone(random(260, 340), random(700, 900), 0.12, 0.16);
      tone(170, 80, 0.16, 0.14, 0.02);
    },
    reel() {
      for (let i = 0; i < 14; i++) tone(1500, 900, 0.03, 0.035, i * 0.07, 'square');
    },
    // Rushing water: filtered noise that swells and dies with the tornado.
    storm(length) {
      if (!on) return;
      const start = audio.currentTime;
      const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = audio.createBufferSource(), filter = audio.createBiquadFilter(), level = audio.createGain();
      noise.buffer = buffer;
      noise.loop = true;
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(180, start);
      filter.frequency.linearRampToValueAtTime(750, start + length * 0.4);
      filter.frequency.linearRampToValueAtTime(160, start + length);
      level.gain.setValueAtTime(0.0001, start);
      level.gain.linearRampToValueAtTime(0.3, start + length * 0.35);
      level.gain.linearRampToValueAtTime(0.0001, start + length);
      noise.connect(filter).connect(level).connect(audio.destination);
      noise.start(start);
      noise.stop(start + length);
    },
    win() {
      [523, 659, 784, 1047].forEach((note, i) => tone(note, note * 1.002, 0.7, 0.12, i * 0.11, 'triangle'));
    },
  };
})();

const soundButton = document.getElementById('sound');
soundButton.addEventListener('click', () => {
  soundButton.setAttribute('aria-pressed', sound.toggle());
});

// ---------- Time of day ----------

const timeButtons = document.querySelectorAll('[data-time]');

function chooseTime(name, instantly) {
  document.documentElement.dataset.mood = name;
  timeButtons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.time === name));
  document.querySelector('meta[name="theme-color"]').content =
    { day: '#1273d4', sunset: '#6a3a80', night: '#070b2a' }[name];
  setTime(name, instantly);
  if (!instantly) {
    try { localStorage.setItem('time', name); } catch { /* not kept */ }
  }
}

timeButtons.forEach((b) => b.addEventListener('click', () => chooseTime(b.dataset.time)));

// ---------- The loop ----------

const stillness = matchMedia('(prefers-reduced-motion: reduce)');
let lastFrame = 0, lastDraw = 0;
let gaps = 0, counted = 0; // for judging how fast this device is

// Sharper on fast devices, lighter on slow ones.
function tune(gap) {
  if (gap > 200) return; // the tab was asleep
  gaps += gap;
  if (++counted < 45) return;
  const average = gaps / counted;
  gaps = counted = 0;
  if (average > 23 && quality.level > 0.4) {
    quality.ceiling = Math.max(0.5, quality.level - 0.1); // too much: remember not to go back
    quality.level = Math.max(0.4, quality.level * 0.82);
  } else if (average < 18 && quality.level < quality.ceiling) {
    quality.level = Math.min(quality.ceiling, quality.level + 0.1);
  }
}

function paintAll() {
  paintInside(clock3d);
  render(inside);
  paintAbove();
}

function loop(now) {
  requestAnimationFrame(loop);
  const active = dragging || slipsMoving() || waterMoving() || moodMix < 1 || visitor !== null || drops.length > 0;
  tune(now - lastFrame);
  lastFrame = now;

  // 60 frames a second in action, 30 while the bay is quiet.
  const wait = active ? 14 : 31;
  if (now - lastDraw < wait) return;
  // For people who prefer less motion, the scene rests between actions.
  if (stillness.matches && !active && lastDraw && !needsPaint) return;
  needsPaint = false;

  const dt = Math.min((now - lastDraw) / 1000, 0.1);
  lastDraw = now;
  if (!stillness.matches) clock3d = (clock3d + dt) % 4000;
  blendMood(dt);
  advance(dt);
  paintAll();
}

let needsPaint = true;

function fit() {
  resizeCanvas();
  resizeSheet();
  needsPaint = true;
}
new ResizeObserver(fit).observe(stage);
addEventListener('resize', fit);

// ---------- Start ----------

let saved = { time: null, names: [] };
try {
  saved = { time: localStorage.getItem('time'), names: JSON.parse(localStorage.getItem('names')) || [] };
} catch { /* start fresh */ }

chooseTime(TIMES[saved.time] ? saved.time : 'sunset', true);
if (Array.isArray(saved.names)) addMany(saved.names.map(String), false);
fit();
requestAnimationFrame(loop);
