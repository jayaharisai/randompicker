// Everything alive (or lying about) in the bowl: goldfish, pebbles, a plant, bubbles.

const random = (min, max) => min + Math.random() * (max - min);
const between = (value, low, high) => Math.max(low, Math.min(high, value));

// ---------- Places to draw ----------
// Things inside the bowl are painted on two planes, near and far. The bowl
// shader then bends and reflects them like real things in water.

const inside = document.createElement('canvas');
inside.width = INSIDE * 2;
inside.height = INSIDE;

// How far a point is towards us, from the middle of the bowl.
const depthOf = (p) => SIN * p.y + COS * p.z;

function view(pen, place, isNear, isInside) {
  return { pen, place, near: isNear, inside: isInside };
}

const insidePen = inside.getContext('2d');
const planes = [LAYER, -LAYER].map((plane, i) => view(insidePen, (p) => {
  const f = (4.5 - plane) / (4.5 - depthOf(p));
  const half = INSIDE / 2;
  return {
    x: i * INSIDE + half + ((p.x * f) / LAYER_SPAN) * half,
    y: half - (((COS * p.y - SIN * p.z) * f) / LAYER_SPAN) * half,
    unit: (f * half) / LAYER_SPAN, // pixels per world unit
  };
}, i === 0, true));

// Draw only within one half of the shared picture.
function onPlane(i, paint) {
  insidePen.save();
  insidePen.beginPath();
  insidePen.rect(i * INSIDE, 0, INSIDE, INSIDE);
  insidePen.clip();
  paint(planes[i]);
  insidePen.restore();
}

// ---------- Pebbles and plant ----------

const PEBBLES = ['#f3d9b1', '#e8b98a', '#ff9d7a', '#7fd6cf', '#f7efe2', '#c98d6b', '#5fb7c9', '#ffd27d'];

function paintPebbles(i) {
  const picture = document.createElement('canvas');
  picture.width = picture.height = INSIDE;
  const pen = picture.getContext('2d');
  const stones = Array.from({ length: 150 }, () => {
    const a = random(0, 6.283), r = Math.sqrt(Math.random()) * 0.52;
    return {
      x: Math.cos(a) * r, z: Math.sin(a) * r * 0.9,
      y: -0.93 + 0.05 * (1 - r / 0.52), size: random(0.03, 0.065),
      color: PEBBLES[Math.floor(random(0, PEBBLES.length))], squash: random(0.6, 0.8), tilt: random(-0.4, 0.4),
    };
  }).filter((s) => (depthOf(s) > -0.22) === (i === 0)).sort((a, b) => a.z - b.z);

  for (const s of stones) {
    const at = planes[i].place(s);
    const x = at.x - i * INSIDE, r = s.size * at.unit;
    pen.save();
    pen.translate(x, at.y);
    pen.rotate(s.tilt);
    pen.scale(1, s.squash);
    pen.fillStyle = s.color;
    pen.beginPath();
    pen.arc(0, 0, r, 0, 6.283);
    pen.fill();
    const light = pen.createRadialGradient(-r * 0.35, -r * 0.5, r * 0.1, 0, 0, r);
    light.addColorStop(0, 'rgba(255,255,255,0.75)');
    light.addColorStop(0.35, 'rgba(255,255,255,0.08)');
    light.addColorStop(1, 'rgba(30,25,60,0.5)');
    pen.fillStyle = light;
    pen.fill();
    pen.restore();
  }
  return picture;
}

const pebbles = [paintPebbles(0), paintPebbles(1)];

const leaves = Array.from({ length: 9 }, (_, i) => ({
  x: -0.34 + random(-0.09, 0.09), z: -0.32 + random(-0.05, 0.05),
  tall: random(0.45, 0.95), lean: random(-0.2, 0.16), phase: i * 0.8,
  color: ['#2fae6b', '#1f8f63', '#58c96b', '#157a5a'][i % 4],
}));

function drawPlant(v, t) {
  const { pen } = v;
  for (const leaf of leaves) {
    const sway = Math.sin(t * 1.1 + leaf.phase) * 0.06 + water.x * 0.8 + Math.sin(t * 9 + leaf.phase) * 0.12 * water.vortex;
    const root = v.place({ x: leaf.x, y: -0.92, z: leaf.z });
    const bend = v.place({ x: leaf.x + leaf.lean * 0.3 - sway * 0.6, y: -0.92 + leaf.tall * 0.55, z: leaf.z });
    const tip = v.place({ x: leaf.x + leaf.lean + sway, y: -0.92 + leaf.tall, z: leaf.z });
    const w = 0.032 * root.unit;
    const shade = pen.createLinearGradient(root.x, root.y, tip.x, tip.y);
    shade.addColorStop(0, '#0d5546');
    shade.addColorStop(0.5, leaf.color);
    shade.addColorStop(1, '#b9ee8c');
    pen.fillStyle = shade;
    pen.beginPath();
    pen.moveTo(root.x - w * 0.5, root.y);
    pen.quadraticCurveTo(bend.x - w, bend.y, tip.x, tip.y);
    pen.quadraticCurveTo(bend.x + w, bend.y, root.x + w * 0.5, root.y);
    pen.fill();
  }
}

// ---------- Goldfish ----------

function makeFish(x, heading, size, colors) {
  return {
    x, y: random(-0.35, 0), z: 0, vx: 0, vy: 0, vz: 0,
    heading, rise: 0, beat: random(0, 6), speed: 0.15, fright: 0,
    size, colors, goal: { x: 0, y: 0, z: 0 }, rest: 0,
  };
}

const fishes = [
  makeFish(-0.3, 0, 0.4, { back: '#e8380d', side: '#ff7a1a', belly: '#ffd98a', fin: 'rgba(255, 120, 40, 0.72)', edge: 'rgba(255, 225, 160, 0.75)' }),
  makeFish(0.35, 3, 0.3, { back: '#ff8f70', side: '#fff3e6', belly: '#ffffff', fin: 'rgba(255, 236, 220, 0.72)', edge: 'rgba(255, 150, 110, 0.7)', patch: '#f0441c' }),
];

let visitor = null; // where the pointer is, if it is over the water

function lookFor(event) {
  const x = ((event.offsetX - lens.x) / lens.focal) * 4.5;
  const y = -((event.offsetY - lens.y) / lens.focal) * 4.5;
  visitor = Math.hypot(x, y) < 0.95 ? { x, y } : null;
}
grip.addEventListener('pointermove', lookFor);
grip.addEventListener('pointerdown', lookFor);
grip.addEventListener('pointerleave', () => { visitor = null; });

function newGoal(fish) {
  const a = random(0, 6.283), r = random(0.2, 0.58);
  fish.goal = { x: Math.cos(a) * r, y: random(-0.55, 0.08), z: Math.sin(a) * r * 0.8 };
  fish.rest = random(2, 5);
}

// A sudden splash sends them darting away.
function startle(x) {
  for (const fish of fishes) {
    fish.fright = 1;
    fish.goal = { x: x > 0 ? -0.5 : 0.5, y: random(-0.55, -0.2), z: random(-0.4, 0.4) };
    fish.rest = 1.2;
  }
}

function moveFish(fish, i, dt) {
  const storm = water.vortex;
  fish.fright *= Math.exp(-1.6 * dt);
  fish.rest -= dt;

  if (storm > 0.05) {
    // Swept round by the tornado, trying to swim along with it.
    const a = Math.atan2(fish.z, fish.x) + (2.1 + i * 0.4) * storm * dt;
    const r = Math.hypot(fish.x, fish.z);
    const ring = r + (0.62 - r) * Math.min(1, dt * 2.5 * storm);
    const y = -0.12 - i * 0.28 + Math.sin(a * 2 + i) * 0.06;
    fish.x = Math.cos(a) * ring;
    fish.z = Math.sin(a) * ring;
    fish.y += (y - fish.y) * Math.min(1, dt * 2 * storm);
    turn(fish, Math.atan2(Math.cos(a), -Math.sin(a)), 9 * dt);
    fish.rise += (0 - fish.rise) * Math.min(1, dt * 4);
    fish.beat += dt * 20;
    fish.vx = fish.vy = fish.vz = 0;
    return;
  }

  const near = Math.hypot(fish.goal.x - fish.x, fish.goal.y - fish.y, fish.goal.z - fish.z);
  if (visitor && fish.fright < 0.15) {
    // Curious about your finger.
    fish.goal = { x: between(visitor.x - 0.2 + i * 0.4, -0.55, 0.55), y: between(visitor.y, -0.55, 0.1), z: 0.3 };
  } else if (fish.rest < 0 || near < 0.08) {
    newGoal(fish);
  }

  const wish = (0.13 + 1.1 * fish.fright) * between(near * 3, 0.25, 1.4) + (visitor ? 0.12 : 0);
  fish.speed += (wish - fish.speed) * Math.min(1, dt * 3);
  const want = Math.atan2(fish.goal.z - fish.z, fish.goal.x - fish.x);
  if (near > 0.05) turn(fish, want, (1.9 + 7 * fish.fright) * dt);
  const lift = between((fish.goal.y - fish.y) * 1.6, -0.5, 0.5);
  fish.rise += (lift - fish.rise) * Math.min(1, dt * 2.5);

  fish.x += (Math.cos(fish.heading) * fish.speed + water.vx * 0.12) * dt;
  fish.z += (Math.sin(fish.heading) * fish.speed + water.vz * 0.12) * dt;
  fish.y += fish.rise * fish.speed * 1.4 * dt;
  fish.y = between(fish.y, -0.62, 0.12);
  fish.beat += dt * (3.5 + fish.speed * 26);

  // Stay clear of the glass.
  const limit = Math.sqrt(Math.max(0.05, 0.5 - fish.y * fish.y * 0.7));
  const r = Math.hypot(fish.x, fish.z);
  if (r > limit) {
    fish.x *= limit / r;
    fish.z *= limit / r;
  }
  if (Math.random() < dt * 0.25) blow(fish);
}

// Turn towards a direction, the short way round.
function turn(fish, want, most) {
  const gap = Math.atan2(Math.sin(want - fish.heading), Math.cos(want - fish.heading));
  fish.heading += between(gap, -most, most);
}

function drawFish(v, fish) {
  const { pen } = v;
  const at = v.place(fish);
  const s = fish.size * at.unit;
  const c = fish.colors;
  // Seen from the side it is long; swimming at us it is short.
  const side = Math.cos(fish.heading);
  const long = (side < 0 ? -1 : 1) * Math.max(0.34, Math.abs(side));
  const wag = Math.sin(fish.beat);

  pen.save();
  pen.translate(at.x, at.y);
  pen.scale(long, 1);
  pen.rotate(-fish.rise * 0.7);

  // Tail: two flowing lobes that shorten as they sweep towards us.
  const reach = 0.42 + 0.09 * Math.cos(fish.beat);
  const drift = wag * 0.05;
  for (const up of [-1, 1]) {
    const tail = pen.createLinearGradient(-0.26 * s, 0, (-0.26 - reach) * s, 0);
    tail.addColorStop(0, c.fin);
    tail.addColorStop(1, c.edge);
    pen.fillStyle = tail;
    pen.beginPath();
    pen.moveTo(-0.25 * s, 0);
    pen.bezierCurveTo(-0.4 * s, up * 0.1 * s, (-0.4 - reach * 0.4) * s, (up * 0.32 + drift) * s,
      (-0.27 - reach) * s, (up * 0.27 + drift * 2) * s);
    pen.bezierCurveTo((-0.2 - reach * 0.8) * s, (up * 0.1 + drift) * s, (-0.2 - reach * 0.5) * s, up * 0.03 * s, -0.25 * s, 0);
    pen.fill();
  }

  // Back fin and belly fin.
  pen.fillStyle = c.fin;
  pen.beginPath();
  pen.moveTo(0.14 * s, -0.17 * s);
  pen.bezierCurveTo(0.04 * s, -0.4 * s, -0.14 * s, (-0.36 + drift) * s, -0.24 * s, (-0.24 + drift) * s);
  pen.quadraticCurveTo(-0.17 * s, -0.12 * s, -0.16 * s, -0.09 * s);
  pen.fill();
  pen.beginPath();
  pen.moveTo(-0.06 * s, 0.15 * s);
  pen.quadraticCurveTo(-0.16 * s, (0.33 + drift) * s, -0.26 * s, (0.28 + drift) * s);
  pen.quadraticCurveTo(-0.2 * s, 0.14 * s, -0.17 * s, 0.09 * s);
  pen.fill();

  // Body.
  const body = new Path2D();
  body.moveTo(0.4 * s, 0.01 * s);
  body.bezierCurveTo(0.34 * s, -0.16 * s, 0.1 * s, -0.25 * s, -0.12 * s, -0.12 * s);
  body.quadraticCurveTo(-0.22 * s, -0.06 * s, -0.3 * s, -0.045 * s);
  body.lineTo(-0.3 * s, 0.045 * s);
  body.quadraticCurveTo(-0.2 * s, 0.08 * s, -0.1 * s, 0.14 * s);
  body.bezierCurveTo(0.12 * s, 0.25 * s, 0.34 * s, 0.16 * s, 0.4 * s, 0.01 * s);
  const skin = pen.createLinearGradient(0, -0.22 * s, 0, 0.22 * s);
  skin.addColorStop(0, c.back);
  skin.addColorStop(0.42, c.side);
  skin.addColorStop(1, c.belly);
  pen.fillStyle = skin;
  pen.fill(body);

  pen.save();
  pen.clip(body);
  if (c.patch) {
    pen.fillStyle = c.patch;
    pen.beginPath();
    pen.ellipse(0.06 * s, -0.15 * s, 0.14 * s, 0.12 * s, 0.2, 0, 6.283);
    pen.ellipse(-0.2 * s, -0.02 * s, 0.09 * s, 0.09 * s, 0, 0, 6.283);
    pen.fill();
  }
  // Scales, and a wet shine along the back.
  pen.strokeStyle = 'rgba(255, 245, 210, 0.38)';
  pen.lineWidth = Math.max(0.7, s * 0.007);
  pen.beginPath();
  for (let row = -2; row <= 2; row++) {
    for (let k = 0; k < 6; k++) {
      const x = (0.12 - k * 0.065 - (row & 1) * 0.032) * s, y = row * 0.062 * s;
      pen.moveTo(x, y - 0.034 * s);
      pen.quadraticCurveTo(x - 0.05 * s, y, x, y + 0.034 * s);
    }
  }
  pen.stroke();
  const shine = pen.createRadialGradient(0.1 * s, -0.12 * s, 0, 0.08 * s, -0.1 * s, 0.24 * s);
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
  shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
  pen.fillStyle = shine;
  pen.fillRect(-0.3 * s, -0.25 * s, 0.7 * s, 0.35 * s);
  pen.restore();

  // Gill, side fin and eye.
  pen.strokeStyle = 'rgba(150, 40, 10, 0.4)';
  pen.lineWidth = s * 0.012;
  pen.beginPath();
  pen.arc(0.13 * s, 0.01 * s, 0.11 * s, -1, 1);
  pen.stroke();
  pen.fillStyle = c.edge;
  pen.beginPath();
  pen.moveTo(0.12 * s, 0.05 * s);
  pen.quadraticCurveTo(0, (0.12 + wag * 0.05) * s, -0.07 * s, (0.17 + wag * 0.08) * s);
  pen.quadraticCurveTo(0.02 * s, 0.2 * s, 0.12 * s, 0.05 * s);
  pen.fill();
  pen.fillStyle = '#fffbe9';
  pen.beginPath();
  pen.arc(0.27 * s, -0.045 * s, 0.045 * s, 0, 6.283);
  pen.fill();
  pen.fillStyle = '#15121f';
  pen.beginPath();
  pen.arc(0.276 * s, -0.045 * s, 0.03 * s, 0, 6.283);
  pen.fill();
  pen.fillStyle = '#fff';
  pen.beginPath();
  pen.arc(0.287 * s, -0.058 * s, 0.011 * s, 0, 6.283);
  pen.fill();
  pen.restore();
}

// ---------- Bubbles and splash drops ----------

let bubbles = [];
let drops = [];

function blow(fish) {
  if (bubbles.length > 40) return;
  bubbles.push({
    x: fish.x + Math.cos(fish.heading) * fish.size * 0.42, y: fish.y, z: fish.z,
    size: random(0.01, 0.022), phase: random(0, 6),
  });
}

// Drops thrown up where something hits the water.
function spray(x, z, count) {
  for (let i = 0; i < count; i++) {
    const a = random(0, 6.283), out = random(0.1, 0.5);
    drops.push({
      x, y: 0.37, z, vx: Math.cos(a) * out, vy: random(0.7, 1.6), vz: Math.sin(a) * out,
      size: random(0.008, 0.02),
    });
  }
  for (let i = 0; i < count; i++) {
    bubbles.push({ x: x + random(-0.1, 0.1), y: random(-0.1, 0.25), z: z + random(-0.1, 0.1), size: random(0.008, 0.024), phase: random(0, 6) });
  }
}

function moveLife(dt) {
  fishes.forEach((fish, i) => moveFish(fish, i, dt));
  for (const b of bubbles) {
    b.y += (0.25 + b.size * 8) * dt;
    b.x += Math.sin(b.y * 14 + b.phase) * 0.05 * dt;
  }
  bubbles = bubbles.filter((b) => b.y < 0.34);
  for (const d of drops) {
    d.vy -= 4.5 * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
  }
  drops = drops.filter((d) => d.y > 0.34);
}

function drawBubble(v, b) {
  const { pen } = v;
  const at = v.place(b);
  const r = Math.max(1, b.size * at.unit);
  pen.fillStyle = 'rgba(255, 255, 255, 0.28)';
  pen.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  pen.lineWidth = Math.max(0.8, r * 0.22);
  pen.beginPath();
  pen.arc(at.x, at.y, r, 0, 6.283);
  pen.fill();
  pen.stroke();
}
