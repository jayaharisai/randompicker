// The picker: slips drop into the bowl, a tornado mixes them, one is picked.
// Uses scene.js (camera, water) and life.js (where to draw, splashes).
const form = document.getElementById('form');
const inputs = document.getElementById('inputs');
const addButton = document.getElementById('add');
const submitButton = document.getElementById('submit');
const statusText = document.getElementById('status');
const winnerBox = document.getElementById('winner');
const result = document.getElementById('result');

const MOST = 100;   // slips the bowl can hold
let papers = [];
let phase = 'idle'; // idle, dropping, mixing, calming, rising, shown, fishing
let clock = 0;      // seconds spent in the current phase
let winner = null;
let hook = null;    // the fishing hook, while it is removing a slip
const blankRow = inputs.firstElementChild.cloneNode(true);

// A fair random number from 0 to count - 1.
function fairIndex(count) {
  const box = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % count);
  do crypto.getRandomValues(box); while (box[0] >= limit);
  return box[0] % count;
}

// ---------- Movement ----------

function countPapers() {
  statusText.textContent = !papers.length ? '' :
    papers.length + (papers.length === 1 ? ' slip' : ' slips') + ' in the bowl';
}

// "after" makes a slip start higher, so a whole list falls one by one.
function drop(name, row, after = 0) {
  papers.push({
    name, row,
    x: random(-0.3, 0.3), y: 1.6 + after * 0.5, z: random(-0.25, 0.25),
    vx: 0, vy: 0, vz: 0,
    angle: random(-3, 3), spin: random(-4, 4),
    flip: random(0, 6), wet: false, lane: 0.5, wad: crumple(), yaw: random(0, 6),
  });
  countPapers();
}

// Slips shrink a little when the bowl gets crowded.
const slipSize = () => 0.135 * between(Math.sqrt(16 / Math.max(papers.length, 1)), 0.5, 1);

function move(p, dt, mixing) {
  if (hook && hook.lifting && p === hook.paper) return; // it hangs on the hook
  if (p === winner && (phase === 'rising' || phase === 'shown')) {
    // The chosen slip floats up and out of the mouth.
    const ease = Math.min(1, dt * 3);
    p.x += (0 - p.x) * ease;
    p.z += (0.2 - p.z) * ease;
    p.y += (1.35 - p.y) * Math.min(1, dt * 2.2);
    p.angle += (0 - p.angle) * ease;
    p.flip += (0 - p.flip) * ease;
    return;
  }

  const inWater = p.y < 0.35;
  if (inWater && !p.wet) {
    p.wet = true;
    p.vy = Math.max(p.vy * 0.25, -0.9);
    splash(0.45);
    spray(p.x, p.z, 7);
    startle(p.x);
    sound.plop();
  }

  if (!inWater) {
    p.vy = Math.max(p.vy - 3.5 * dt, -3.2);
  } else {
    // Sink slowly, fluttering, and follow any movement of the water.
    p.vy += (-0.55 - p.vy) * 2.5 * dt;
    p.vx += (Math.sin(p.flip * 1.7) * 0.12 + water.vx * 0.25 - p.vx) * 2 * dt;
    p.vz += (Math.cos(p.flip * 1.3) * 0.1 + water.vz * 0.25 - p.vz) * 2 * dt;
  }

  if (mixing > 0 && inWater) {
    swirl(p, dt, mixing);
    return;
  }

  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.z += p.vz * dt;

  // Stay inside the round glass and above its flat bottom.
  const distance = Math.hypot(p.x, p.y, p.z);
  if (p.y < 0.6 && distance > 0.86) {
    const k = 0.86 / distance;
    p.x *= k; p.y *= k; p.z *= k;
  }
  const resting = p.y <= -0.74;
  if (resting) {
    p.y = -0.74;
    p.vy = 0;
    p.vx *= 0.9;
    p.vz *= 0.9;
    p.spin *= 0.9;
  }

  if (!resting || mixing > 0) p.flip += dt * (inWater ? 2.5 + 6 * mixing : 8);
  else p.flip += (Math.round(p.flip / Math.PI) * Math.PI - p.flip) * dt * 3; // lie flat
  p.angle += p.spin * dt;
  p.spin *= Math.exp(-dt);
}

// Carried by the tornado: a smooth spiral around the funnel.
function swirl(p, dt, mixing) {
  const axis = funnelCentre(p.y, mixing);
  let r = Math.hypot(p.x - axis.x, p.z - axis.z) || 0.001;
  let a = Math.atan2(p.z - axis.z, p.x - axis.x);
  const height = -0.62 + 0.8 * p.lane + 0.09 * Math.sin(clock * 2.3 + p.lane * 9);
  p.y += (height - p.y) * Math.min(1, dt * 1.8 * mixing);
  const orbit = funnelRadius(p.y, mixing) + 0.1 + 0.2 * p.lane;
  r += (orbit - r) * Math.min(1, dt * 2.5 * mixing);
  a += ((2.2 + 1.3 / (r + 0.2)) * mixing) * dt; // faster near the middle
  p.x = axis.x + Math.cos(a) * r;
  p.z = axis.z + Math.sin(a) * r;
  p.yaw = -a; // the same side keeps facing the tornado
  // Turn with the current.
  p.flip = a * 0.5 + p.lane * 3;
  p.angle += (Math.cos(a) * 0.5 - p.angle) * Math.min(1, dt * 4);
  // Velocity carries on when the tornado fades.
  p.vx = -Math.sin(a) * r * 2 * mixing;
  p.vz = Math.cos(a) * r * 2 * mixing;
  p.vy = 0;
}

// Same shape as the funnel in the bowl shader.
function funnelTip(strength) {
  return 0.35 - 1.22 * strength;
}

function funnelRadius(y, strength) {
  const tip = funnelTip(strength);
  const k = Math.max(0, Math.min(1, (y - tip) / (0.35 - tip || 1)));
  return strength * (0.028 + 0.36 * k * k * k);
}

// The funnel wobbles; this matches the sway in the bowl shader.
function funnelCentre(y, strength) {
  const tip = funnelTip(strength);
  const k = Math.max(0, Math.min(1, (y - tip) / (0.35 - tip || 1)));
  const sway = 0.07 * (1 - k) * strength;
  return {
    x: Math.sin(y * 5 + water.time * 6) * sway,
    z: Math.cos(y * 4 - water.time * 5) * sway,
  };
}

// Spiral streaks and bubbles that make the spin easy to see.
// Each picture plane gets the half of the tornado that belongs to it.
function drawTornado(v, strength) {
  const { pen, near: front } = v;
  const tip = funnelTip(strength);
  const top = 0.33 - 0.14 * strength;
  const point = (y, angle, extra) => {
    const r = funnelRadius(y, strength) + extra;
    const centre = funnelCentre(y, strength);
    return {
      x: centre.x + Math.cos(angle) * r,
      y,
      z: centre.z + Math.sin(angle) * r,
      near: Math.sin(angle) > 0,
    };
  };

  pen.save();
  pen.lineCap = 'round';

  // Streaks winding up the funnel; the far side is fainter.
  for (let arm = 0; arm < 7; arm++) {
    let last = null;
    for (let i = 0; i <= 36; i++) {
      const h = i / 36;
      const y = tip + (top - tip) * h;
      const angle = arm * 0.9 + h * 7 + clock * (7 + (arm % 3));
      const spot = point(y, angle, 0.015 + 0.05 * (arm % 3) * h);
      const at = v.place(spot);
      if (last && spot.near === front) {
        const near = front ? 1 : 0.6;
        const alpha = strength * near * Math.sin(Math.PI * h) * 0.55;
        pen.strokeStyle = arm % 2 ? `rgba(255,255,255,${alpha + 0.1 * near})`
          : `rgba(70,120,140,${alpha * 0.7})`;
        pen.lineWidth = at.unit * (0.004 + 0.012 * h);
        pen.beginPath();
        pen.moveTo(last.x, last.y);
        pen.lineTo(at.x, at.y);
        pen.stroke();
      }
      last = at;
    }
  }

  // Bubbles dragged round and up.
  for (let i = 0; i < 70; i++) {
    const seed = (i * 0.618034) % 1;
    const h = (seed + clock * (0.12 + 0.1 * ((i * 0.37) % 1))) % 1;
    const y = tip + (top - tip) * h;
    const angle = i * 2.4 + clock * (6 - 3 * h);
    const spot = point(y, angle, 0.03 + 0.2 * ((i * 0.731) % 1) * h);
    if (spot.near !== front) continue;
    const at = v.place(spot);
    const radius = at.unit * (0.006 + 0.012 * ((i * 0.53) % 1));
    pen.globalAlpha = strength * (front ? 0.9 : 0.6);
    pen.beginPath();
    pen.arc(at.x, at.y, radius, 0, Math.PI * 2);
    pen.fillStyle = 'rgba(255,255,255,0.75)';
    pen.fill();
    pen.strokeStyle = 'rgba(60,100,120,0.55)';
    pen.lineWidth = Math.max(1, radius * 0.25);
    pen.stroke();
  }
  pen.restore();
}

// Slips nudge each other apart so they pile up instead of overlapping.
function spread(dt) {
  const room = slipSize() * 1.8;
  for (let i = 0; i < papers.length; i++) {
    for (let j = i + 1; j < papers.length; j++) {
      const a = papers[i], b = papers[j];
      const dx = b.x - a.x || 0.001, dy = b.y - a.y, dz = b.z - a.z;
      const gap = Math.hypot(dx, dy, dz);
      if (gap > room) continue;
      const push = ((room - gap) / gap) * dt * 2;
      a.x -= dx * push; a.z -= dz * push;
      b.x += dx * push; b.z += dz * push;
    }
  }
}

// ---------- Fishing a slip out ----------

const MOUTH = { x: 0, y: 0.95, z: 0 }; // go in and out through the opening

// Move the hook towards a point; true once it arrives.
function reel(target, distance) {
  const dx = target.x - hook.x, dy = target.y - hook.y, dz = target.z - hook.z;
  const gap = Math.hypot(dx, dy, dz);
  if (gap <= distance) {
    Object.assign(hook, { x: target.x, y: target.y, z: target.z });
    return true;
  }
  hook.x += (dx / gap) * distance;
  hook.y += (dy / gap) * distance;
  hook.z += (dz / gap) * distance;
  return false;
}

function fish(paper) {
  hook = { x: 0, y: 3.2, z: 0, paper, step: 0, lifting: false };
  lock(true);
  setPhase('fishing');
  statusText.textContent = 'Fishing out ' + paper.name + '…';
  sound.reel();
}

function fishing(dt) {
  const p = hook.paper;
  const wasDry = hook.y > 0.35;

  if (hook.step === 0) {
    if (reel(MOUTH, 3 * dt)) hook.step = 1;
  } else if (hook.step === 1) {
    if (reel({ x: p.x, y: p.y + 0.05, z: p.z }, 1.4 * dt)) {
      hook.step = 2;
      hook.lifting = true;
    }
  } else if (reel(hook.step === 2 ? MOUTH : { x: 0, y: 3.2, z: 0 }, (hook.step === 2 ? 1.2 : 2.2) * dt)) {
    if (hook.step === 2) hook.step = 3;
    else return release();
  }

  if (wasDry !== hook.y > 0.35) {
    splash(0.35);
    spray(hook.x, hook.z, 5);
    startle(hook.x);
    sound.plop();
  }
  if (hook.lifting) {
    p.x = hook.x;
    p.y = hook.y - 0.07;
    p.z = hook.z;
    p.angle = Math.sin(clock * 6) * 0.25; // swings on the line
    p.flip = 0.3;
  }
}

// The slip is out: forget it and remove its box.
function release() {
  const { paper } = hook;
  hook = null;
  setPhase('idle');
  forget(paper);
  lock(false);
}

function forget(paper) {
  papers = papers.filter((p) => p !== paper);
  paper.row.remove();
  if (!inputs.children.length || lastInput().readOnly) addInput(false);
  countPapers();
  remember();
}

function drawHook(v) {
  const { pen } = v;
  const at = v.place(hook);
  const size = 0.11 * at.unit;

  pen.save();
  pen.lineCap = 'round';

  // The thread.
  pen.strokeStyle = 'rgba(250, 250, 255, 0.85)';
  pen.lineWidth = Math.max(1, size * 0.045);
  pen.beginPath();
  pen.moveTo(at.x, 0);
  pen.quadraticCurveTo(at.x + Math.sin(clock * 3) * size * 0.6, at.y / 2, at.x, at.y - size);
  pen.stroke();

  // The metal hook: eye, shank, bend and barb.
  const path = new Path2D();
  path.arc(at.x, at.y - size * 0.88, size * 0.12, 0, Math.PI * 2);
  path.moveTo(at.x, at.y - size * 0.76);
  path.lineTo(at.x, at.y);
  path.arc(at.x - size * 0.3, at.y, size * 0.3, 0, Math.PI);
  path.lineTo(at.x - size * 0.6, at.y - size * 0.35);
  path.lineTo(at.x - size * 0.4, at.y - size * 0.12);
  pen.strokeStyle = '#4a515c';
  pen.lineWidth = size * 0.12;
  pen.stroke(path);
  pen.strokeStyle = '#dfe4ea'; // shine
  pen.lineWidth = size * 0.035;
  pen.stroke(path);
  pen.restore();
}

function setPhase(next) {
  phase = next;
  clock = 0;
}

function startMixing() {
  setPhase('mixing');
  papers.forEach((p, i) => { p.lane = (i + 0.5) / papers.length; });
  statusText.textContent = 'Mixing…';
  sound.storm(7);
}

function sequence(dt) {
  clock += dt;
  let mixing = 0;

  if (phase === 'dropping' && clock > 2 && papers.every((p) => p.wet && p.y < 0)) {
    startMixing();
  } else if (phase === 'fishing') {
    fishing(dt);
  } else if (phase === 'mixing') {
    // Build up gently, hold, then die away.
    const ramp = Math.max(0, Math.min(1, clock / 1.8, (7 - clock) / 2));
    mixing = ramp * ramp * (3 - 2 * ramp);
    water.vortex = mixing;
    water.spin = 9 * mixing;
    water.energy = Math.max(water.energy, 0.55 * mixing);
    if (clock > 7) {
      water.vortex = 0;
      setPhase('calming');
    }
  } else if (phase === 'calming' && clock > 1.3) {
    winner = papers[fairIndex(papers.length)];
    splash(0.4);
    spray(winner.x, winner.z, 9);
    sound.plop();
    setPhase('rising');
    statusText.textContent = 'Picking…';
  } else if (phase === 'rising' && clock > 1.6) {
    setPhase('shown');
    result.textContent = winner.name;
    creaseNote();
    winnerBox.hidden = false;
    againButton.focus({ preventScroll: true });
    statusText.textContent = '';
    celebrate();
    sound.win();
  }
  return mixing;
}

// New random fold marks on the note each time it opens.
function creaseNote() {
  const folds = Array.from({ length: 6 }, () => {
    const at = random(15, 85);
    return `linear-gradient(${random(0, 360)}deg, transparent ${at - random(8, 25)}%,
      rgba(90, 100, 120, ${random(0.05, 0.14)}) ${at}%,
      rgba(255, 255, 255, 0.7) ${at + 0.4}%, transparent ${at + random(8, 25)}%)`;
  });
  winnerBox.querySelector('.note').style.setProperty('--creases', folds.join(','));
}

// ---------- Crumpled paper ----------

// A wad of paper: a ball of triangles pushed in and out to make creases.
function crumple() {
  const t = (1 + Math.sqrt(5)) / 2;
  const points = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  // Split every triangle into four, for smaller folds.
  const middles = new Map();
  const middle = (i, j) => {
    const key = i < j ? i + '-' + j : j + '-' + i;
    if (!middles.has(key)) {
      middles.set(key, points.push(points[i].map((v, k) => (v + points[j][k]) / 2)) - 1);
    }
    return middles.get(key);
  };
  const small = faces.flatMap(([a, b, c]) => {
    const ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
  });

  // Push each corner to a random distance from the centre.
  // Every slip gets its own proportions: long, flat or chunky.
  const stretch = [random(0.85, 1.4), random(0.7, 1.15), random(0.45, 0.95)];
  const rough = random(0.1, 0.28);

  // Corners also slide sideways, so the folds are uneven like real paper.
  let wad = points.map((p) => {
    const length = Math.hypot(...p);
    const reach = random(0.6, 1.3);
    return p.map((v, k) => ((v / length) * reach + random(-rough, rough)) * stretch[k]);
  });

  // Fold it a few times along random lines: whatever sticks out past
  // the line is bent back over.
  for (let fold = Math.floor(random(2, 6)); fold > 0; fold--) {
    let n = [random(-1, 1), random(-1, 1), random(-0.5, 0.5)];
    const length = Math.hypot(...n) || 1;
    n = n.map((v) => v / length);
    const edge = random(0.3, 0.7);
    const bend = random(1.2, 1.8);
    wad = wad.map((p) => {
      const over = p[0] * n[0] + p[1] * n[1] + p[2] * n[2] - edge;
      return over > 0 ? p.map((v, k) => v - n[k] * over * bend) : p;
    });
  }

  // Keep all slips about the same size.
  const biggest = Math.max(...wad.map((p) => Math.hypot(...p)));
  wad = wad.map((p) => p.map((v) => (v / biggest) * 1.4));

  return { points: wad, faces: small, tones: small.map(() => random(-0.16, 0.16)) };
}

const LIGHT = [-0.5, 0.7, 0.5];

// Each slip keeps a small picture of itself, repainted only when it turns.
const SPRITE = smallScreen ? 96 : 144;

function drawPaper(v, p) {
  const at = v.place(p);
  const half = slipSize() * at.unit * 1.45;
  const pose = p.yaw * 1.3 + p.flip * 7.7 + p.angle * 3.1;
  if (!p.sprite) {
    p.sprite = document.createElement('canvas');
    p.sprite.width = p.sprite.height = SPRITE;
  }
  if (p.pose === undefined || Math.abs(pose - p.pose) > 0.04) {
    p.pose = pose;
    paintSlip(p, p.sprite.getContext('2d'));
  }
  v.pen.drawImage(p.sprite, at.x - half, at.y - half, half * 2, half * 2);
}

function paintSlip(p, pen) {
  const size = SPRITE / 2 / 1.45;
  const cw = Math.cos(p.yaw), sw = Math.sin(p.yaw);
  const cx = Math.cos(p.flip), sx = Math.sin(p.flip);
  const cz = Math.cos(p.angle), sz = Math.sin(p.angle);

  // Tumble the wad.
  const points = p.wad.points.map(([px, y, pz]) => {
    const x = px * cw + pz * sw;
    const z = pz * cw - px * sw;
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    return [x * cz - y1 * sz, x * sz + y1 * cz, z1];
  });

  // Far triangles first, so near ones cover them.
  const faces = p.wad.faces
    .map((face, i) => ({ face, i, depth: face.reduce((sum, v) => sum + points[v][2], 0) }))
    .sort((a, b) => a.depth - b.depth);

  pen.clearRect(0, 0, SPRITE, SPRITE);
  pen.save();
  pen.translate(SPRITE / 2, SPRITE / 2);
  pen.lineJoin = 'round';

  for (const { face, i } of faces) {
    const [a, b, c] = face.map((v) => points[v]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const length = Math.hypot(...n) || 1;
    const facing = n[2] < 0 ? -1 : 1;
    const lit = facing * (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / length;
    const shade = Math.max(0, Math.min(1, 0.45 + lit * 0.75 + p.wad.tones[i]));
    // From blue-grey in the folds to white on the ridges.
    const tone = (dark, light) => dark + (light - dark) * shade;
    const color = `rgb(${tone(118, 253)}, ${tone(132, 254)}, ${tone(140, 252)})`;

    const corners = [a, b, c].map((q) => [q[0] * size, -q[1] * size]);
    // Shade across each fold, so it looks bent instead of flat.
    const fade = pen.createLinearGradient(...corners[0],
      (corners[1][0] + corners[2][0]) / 2, (corners[1][1] + corners[2][1]) / 2);
    fade.addColorStop(0, color);
    fade.addColorStop(1, `rgb(${tone(135, 244)}, ${tone(148, 246)}, ${tone(156, 245)})`);

    pen.beginPath();
    corners.forEach(([x, y], k) => (k ? pen.lineTo(x, y) : pen.moveTo(x, y)));
    pen.closePath();
    pen.fillStyle = fade;
    pen.fill();
    pen.strokeStyle = fade; // closes hairline gaps
    pen.lineWidth = 1;
    pen.stroke();
    // A bright crease along some of the ridges.
    if (p.wad.tones[i] > 0.07) {
      pen.beginPath();
      pen.moveTo(...corners[0]);
      pen.lineTo(...corners[1]);
      pen.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      pen.lineWidth = Math.max(1, size * 0.035);
      pen.stroke();
    }
  }
  pen.restore();
}

// ---------- Drawing ----------

const outer = grip.getContext('2d');
let outerScale = 1;
let outerUsed = true;

// The see-through sheet over the stage, for things above the bowl.
const above = view(outer, (p) => {
  const k = 4.5 - depthOf(p);
  return {
    x: (lens.x + (p.x / k) * lens.focal) * outerScale,
    y: (lens.y - ((COS * p.y - SIN * p.z) / k) * lens.focal) * outerScale,
    unit: (lens.focal / k) * outerScale,
  };
}, true, false);

function resizeSheet() {
  outerScale = pixelRatio();
  grip.width = Math.max(1, Math.round(lens.width * outerScale));
  grip.height = Math.max(1, Math.round(lens.height * outerScale));
  outerUsed = true;
}

// The outline of the bowl. Whatever falls within it is drawn by the shader.
function bowlOutline(pen) {
  const tilt = pitch - VIEW;
  const ct = Math.cos(tilt), st = Math.sin(tilt);
  const edge = Array.from({ length: 41 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    const x = Math.cos(a) * 0.716, w = Math.sin(a) * 0.716;
    return above.place({ x, y: 0.795 * ct - st * w, z: 0.795 * st + ct * w });
  });
  const x = lens.x * outerScale, y = lens.y * outerScale;
  const r = 0.2448 * lens.focal * outerScale;
  const right = edge[0], left = edge[20];
  pen.beginPath();
  edge.forEach((q) => pen.lineTo(q.x, q.y));
  pen.closePath();
  pen.moveTo(right.x, right.y);
  pen.arc(x, y, r, Math.atan2(right.y - y, right.x - x), Math.atan2(left.y - y, left.x - x));
  pen.closePath();
}

function paintInside(t) {
  const strength = water.vortex;
  const seen = papers.filter((p) => p.y < 1.3 && !(p === winner && phase === 'shown'));
  insidePen.clearRect(0, 0, inside.width, inside.height);

  for (const i of [0, 1]) {
    onPlane(i, (v) => {
      const mine = (p) => (depthOf(p) > 0) === v.near;
      if (!v.near) drawPlant(v, t);
      insidePen.drawImage(pebbles[i], i * INSIDE, 0);
      if (strength > 0.01 && !v.near) drawTornado(v, strength);

      // Fish and slips together, farthest first.
      [...seen.filter(mine).map((p) => [depthOf(p), () => drawPaper(v, p)]),
        ...fishes.filter(mine).map((f) => [depthOf(f), () => drawFish(v, f)])]
        .sort((a, b) => a[0] - b[0]).forEach(([, draw]) => draw());

      if (strength > 0.01 && v.near) drawTornado(v, strength);
      bubbles.filter(mine).forEach((b) => drawBubble(v, b));
      drops.filter(mine).forEach((d) => drawBubble(v, d));
      if (hook && mine(hook)) drawHook(v);
    });
  }
}

function paintAbove() {
  const high = papers.filter((p) => p.y > 0.45 && !(p === winner && phase === 'shown'));
  const busy = high.length || hook;
  if (!busy && !outerUsed) return;
  outer.clearRect(0, 0, grip.width, grip.height);
  outerUsed = Boolean(busy);
  if (!busy) return;

  high.sort((a, b) => depthOf(a) - depthOf(b)).forEach((p) => drawPaper(above, p));
  if (hook) drawHook(above);
  outer.save();
  outer.globalCompositeOperation = 'destination-out';
  bowlOutline(outer);
  outer.fill();
  outer.restore();
}

// Follow real time in small safe steps, even when frames are slow.
function advance(seconds) {
  for (let left = seconds; left > 0; left -= 0.02) {
    const dt = Math.min(left, 0.02);
    const mixing = sequence(dt);
    papers.forEach((p) => move(p, dt, mixing));
    spread(dt);
    moveLife(dt);
    coast(dt);
    flow(dt);
  }
}

const slipsMoving = () => (phase !== 'idle' && phase !== 'shown') || papers.some((p) => p.y > 0.3);

// ---------- Winning ----------

// Paper scraps and gold scales thrown over the page.
function celebrate() {
  if (stillness.matches || !document.body.animate) return;
  const colors = ['#ff6b4a', '#ffd166', '#2ec4b6', '#fff8e7', '#ff9fb2', '#4d8dff'];
  const burst = document.createElement('div');
  burst.className = 'burst';
  document.body.append(burst);
  const count = innerWidth < 700 ? 36 : 64;
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i');
    bit.style.background = colors[i % colors.length];
    bit.style.borderRadius = i % 3 ? '2px' : '50% 50% 50% 0';
    burst.append(bit);
    const x = random(-0.5, 0.5) * Math.min(innerWidth, 1100), up = random(0.15, 0.5) * innerHeight;
    bit.animate([
      { transform: 'translate(0, 0) rotate(0) scale(0.4)', opacity: 1 },
      { transform: `translate(${x * 0.7}px, ${-up}px) rotate(${random(-300, 300)}deg) scale(1)`, opacity: 1, offset: 0.3, easing: 'ease-in' },
      { transform: `translate(${x}px, ${innerHeight * 0.6}px) rotate(${random(-900, 900)}deg) scale(1)`, opacity: 0.9 },
    ], { duration: random(1800, 3200), easing: 'cubic-bezier(0.1, 0.7, 0.4, 1)', fill: 'forwards' });
  }
  setTimeout(() => burst.remove(), 3300);
}

// ---------- The list of names ----------

const lastInput = () => inputs.lastElementChild.querySelector('input');

function lock(busy) {
  addButton.disabled = submitButton.disabled = busy;
  inputs.querySelectorAll('.remove').forEach((button) => { button.disabled = busy; });
  lastInput().disabled = busy;
}

// Names stay on this device, so a refresh does not lose the list.
function remember() {
  try {
    localStorage.setItem('names', JSON.stringify(papers.map((p) => p.name)));
  } catch { /* private browsing: nothing is kept */ }
}

// Put the typed name in the bowl and lock its box.
function dropTyped(after) {
  const input = lastInput();
  const name = input.value.trim();
  if (!name || input.readOnly) return false;
  if (papers.length >= MOST) {
    statusText.textContent = 'The bowl is full.';
    return false;
  }
  input.value = name;
  input.readOnly = true;
  drop(name, input.parentElement, after);
  remember();
  return true;
}

function addInput(focus = true) {
  inputs.appendChild(blankRow.cloneNode(true));
  inputs.scrollTop = inputs.scrollHeight;
  if (focus) lastInput().focus({ preventScroll: true });
}

function addMany(names, focus) {
  names.slice(0, MOST - papers.length).forEach((name, i) => {
    lastInput().value = name.slice(0, 40);
    if (dropTyped(i)) addInput(focus);
  });
}

// "+" (or Enter) drops the current name and opens a new box.
addButton.addEventListener('click', () => {
  if (dropTyped()) addInput();
  else lastInput().focus();
});

inputs.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input')) {
    e.preventDefault();
    if (phase === 'idle') addButton.click();
  }
});

// Pasting a list (commas, tabs or new lines) drops every name.
inputs.addEventListener('paste', (e) => {
  const names = e.clipboardData.getData('text').split(/[\n\r\t,;]+/).map((n) => n.trim()).filter(Boolean);
  if (names.length < 2 || phase !== 'idle' || e.target.readOnly) return;
  e.preventDefault();
  addMany(names, true);
});

// "−" fishes the slip out, or just removes a box that was never dropped.
inputs.addEventListener('click', (e) => {
  if (!e.target.matches('.remove') || phase !== 'idle') return;
  const row = e.target.parentElement;
  const paper = papers.find((p) => p.row === row);
  if (paper) {
    fish(paper);
  } else {
    row.remove();
    if (!inputs.children.length || lastInput().readOnly) addInput();
  }
});

// "Submit" drops the last name, mixes, and picks.
form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (phase !== 'idle') return;
  const dropped = dropTyped();
  if (!papers.length) {
    statusText.textContent = 'Enter at least one name.';
    lastInput().focus();
    return;
  }
  document.activeElement.blur(); // puts the phone keyboard away
  lock(true);
  if (dropped || slipsMoving()) setPhase('dropping');
  else startMixing();
});

// ---------- The winner's note ----------

const againButton = document.getElementById('again');

function close() {
  winnerBox.hidden = true;
  winner = null;
  setPhase('idle');
  lock(false);
  countPapers();
}

// The picked slip falls back into the bowl.
function putBack() {
  winner.wet = false;
  winner.vx = winner.vy = winner.vz = 0;
  close();
  if (lastInput().readOnly) addInput(false);
}

againButton.addEventListener('click', putBack);

// The picked name leaves the list, ready to pick the next one.
document.getElementById('keep').addEventListener('click', () => {
  const paper = winner;
  close();
  forget(paper);
});

document.getElementById('reset').addEventListener('click', () => {
  papers = [];
  inputs.replaceChildren();
  addInput(false);
  close();
  remember();
});

winnerBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') putBack();
});
