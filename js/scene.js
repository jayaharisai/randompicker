// The stage: camera, water movement, time of day and WebGL drawing.
const canvas = document.getElementById('pot');
const stage = document.getElementById('stage');
const grip = document.getElementById('papers'); // sits on top, takes the mouse
const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' });

const VIEW = 0.24;       // we look slightly down at the table
const EXTENT = 0.262;    // half-size of the square around the bowl, as an angle
const LAYER = 0.18;      // same as in the bowl shader
const LAYER_SPAN = 1.1;  // each picture plane covers -1.1 to 1.1
const COS = Math.cos(VIEW), SIN = Math.sin(VIEW);

const smallScreen = Math.min(screen.width, screen.height) < 700;
const INSIDE = smallScreen ? 512 : 768; // pixels of each picture plane

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

// ---------- Camera ----------

const lens = { x: 0, y: 0, focal: 1, width: 1, height: 1 }; // CSS pixels, within the stage

function measure() {
  const box = stage.getBoundingClientRect();
  const zoom = 2.4 * Math.min(1, (box.width / box.height) * 1.1);
  lens.width = box.width;
  lens.height = box.height;
  lens.left = box.left;
  lens.top = box.top;
  lens.focal = (zoom * box.height) / 2;
  lens.x = box.width / 2;
  lens.y = box.height / 2 + (0.22 / 4.5) * lens.focal;
}

// ---------- Time of day ----------

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const TIMES = {
  day: {
    skyTop: rgb('#1273d4'), skyMid: rgb('#4fbdf0'), skyLow: rgb('#d3f2fa'),
    sunColor: rgb('#fff7d6'), seaFar: rgb('#3fc6d4'), seaNear: rgb('#0a6ea8'),
    cloudLit: rgb('#ffffff'), cloudDark: rgb('#b4d4ea'), land: rgb('#2f8571'),
    woodTint: [1.12, 1.04, 0.95], waterGlow: rgb('#2fc6da'),
    sun: [0.3, 0.27], stars: [0], lamps: [0], sunPower: [0.85],
  },
  sunset: {
    skyTop: rgb('#40307e'), skyMid: rgb('#ec5a7c'), skyLow: rgb('#ffb765'),
    sunColor: rgb('#ffe9b0'), seaFar: rgb('#f58d6c'), seaNear: rgb('#2c4690'),
    cloudLit: rgb('#ffcf9c'), cloudDark: rgb('#b04f86'), land: rgb('#4b2a62'),
    woodTint: [0.98, 0.8, 0.74], waterGlow: rgb('#5c86f0'),
    sun: [0.31, 0.12], stars: [0], lamps: [0.75], sunPower: [1],
  },
  night: {
    skyTop: rgb('#070b2a'), skyMid: rgb('#1a2a6c'), skyLow: rgb('#4a5fae'),
    sunColor: rgb('#e6eeff'), seaFar: rgb('#31468c'), seaNear: rgb('#070d2a'),
    cloudLit: rgb('#6476c0'), cloudDark: rgb('#161f4c'), land: rgb('#090e28'),
    woodTint: [0.5, 0.5, 0.68], waterGlow: rgb('#1c7cf0'),
    sun: [0.3, 0.22], stars: [1], lamps: [1], sunPower: [0.45],
  },
};

const mood = copy(TIMES.sunset); // the colours on screen now
let moodFrom = mood, moodTo = mood, moodMix = 1;

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function setTime(name, instantly) {
  moodFrom = copy(mood);
  moodTo = TIMES[name];
  moodMix = instantly ? 0.999 : 0;
}

function blendMood(dt) {
  if (moodMix >= 1) return;
  moodMix = Math.min(1, moodMix + dt / 1.8);
  const k = moodMix * moodMix * (3 - 2 * moodMix);
  for (const key in moodTo) {
    mood[key] = moodTo[key].map((v, i) => moodFrom[key][i] + (v - moodFrom[key][i]) * k);
  }
}

// ---------- Water movement ----------

const water = {
  x: 0, z: 0,     // tilt of the surface
  vx: 0, vz: 0,   // how fast the tilt is changing
  energy: 0.5,    // ripples (starts with a gentle settle)
  swirl: 0,
  spin: 0,        // swirl speed
  time: 0,
  vortex: 0,      // set by the picker while mixing
};

// Moving the bowl pushes the water.
function push(dx, dy) {
  water.vx = clamp(water.vx - dx * 5, 1.4);
  water.vz = clamp(water.vz + dy * 6, 1.4);
  water.spin = clamp(water.spin + dx * 4, 5);
  water.energy = Math.min(1, water.energy + (Math.abs(dx) + Math.abs(dy)) * 1.5);
}

function splash(strength) {
  water.energy = Math.min(1, water.energy + strength);
}

// A damped spring: the water swings back and forth, then settles.
function flow(dt) {
  for (const [p, v] of [['x', 'vx'], ['z', 'vz']]) {
    water[v] += (-70 * water[p] - 1.8 * water[v]) * dt;
    water[p] = clamp(water[p] + water[v] * dt, 0.16);
  }
  water.energy *= Math.exp(-1.3 * dt);
  water.spin *= Math.exp(-1.0 * dt);
  water.swirl += water.spin * dt;
  water.time = (water.time + dt) % (Math.PI * 2);
}

function waterMoving() {
  return water.vortex > 0.005 || water.energy > 0.04 || Math.abs(water.spin) > 0.08 ||
    Math.abs(water.vx) + Math.abs(water.vz) > 0.03;
}

// ---------- Turning the bowl ----------

let yaw = 0.3;    // left / right
let pitch = VIEW; // forward / back
let speedX = 0, speedY = 0;
let dragging = false;
let lastX = 0, lastY = 0;

function rotate(dx, dy) {
  const before = pitch;
  yaw += dx;
  // Tilt is limited so the water never spills over the rim.
  pitch = Math.max(VIEW - 0.35, Math.min(VIEW + 0.35, pitch + dy));
  push(dx, pitch - before);
}

// Keep spinning for a moment after letting go.
function coast(dt) {
  if (dragging || Math.abs(speedX) + Math.abs(speedY) < 0.0005) return;
  rotate(speedX, speedY);
  const slow = Math.exp(-3.7 * dt);
  speedX *= slow;
  speedY *= slow;
}

grip.addEventListener('pointerdown', (e) => {
  dragging = true;
  speedX = speedY = 0;
  splash(0.25); // a touch makes ripples
  lastX = e.clientX;
  lastY = e.clientY;
  grip.setPointerCapture(e.pointerId);
});

grip.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  speedX = (e.clientX - lastX) * 0.01;
  speedY = (e.clientY - lastY) * 0.01;
  lastX = e.clientX;
  lastY = e.clientY;
  rotate(speedX, speedY);
});

for (const end of ['pointerup', 'pointercancel']) {
  grip.addEventListener(end, () => { dragging = false; });
}

// ---------- Dock boards, painted once ----------

function paintWood(size) {
  const board = document.createElement('canvas');
  board.width = board.height = size;
  const c = board.getContext('2d');
  const rows = 8, tall = size / rows;
  const shades = ['#8a6549', '#977052', '#7e5b43', '#a27a59', '#86624a', '#946d50', '#7a5842', '#9d7555'];

  for (let row = 0; row < rows; row++) {
    const top = row * tall;
    c.fillStyle = shades[row];
    c.fillRect(0, top, size, tall);

    // Grain: long waves that repeat, so the picture tiles without a seam.
    const lines = 46;
    for (let i = 0; i < lines; i++) {
      const y = top + ((i + Math.random()) / lines) * tall;
      const sway = Math.random() * tall * 0.035;
      const waves = 1 + Math.floor(Math.random() * 3);
      const shift = Math.random() * 6.28;
      c.strokeStyle = Math.random() < 0.6
        ? `rgba(58, 30, 14, ${0.06 + Math.random() * 0.2})`
        : `rgba(255, 214, 160, ${0.04 + Math.random() * 0.12})`;
      c.lineWidth = (0.5 + Math.random() * 2.2) * (size / 1024);
      c.beginPath();
      for (let x = 0; x <= size; x += size / 64) {
        c.lineTo(x, y + Math.sin((x / size) * 6.283 * waves + shift) * sway);
      }
      c.stroke();
    }

    // A knot or two.
    for (let k = 0; k < 2; k++) {
      const x = size * (0.1 + Math.random() * 0.8), y = top + tall * (0.3 + Math.random() * 0.4);
      for (let ring = 5; ring > 0; ring--) {
        c.strokeStyle = `rgba(50, 25, 12, ${0.12 + 0.05 * (5 - ring)})`;
        c.lineWidth = size / 700;
        c.beginPath();
        c.ellipse(x, y, ring * tall * 0.055, ring * tall * 0.024, 0, 0, 6.283);
        c.stroke();
      }
    }

    // The end of a board, with nails, and the gap to the next one.
    const joint = ((row * 0.37) % 1) * size;
    c.fillStyle = 'rgba(30, 14, 6, 0.75)';
    c.fillRect(joint, top, size / 400, tall);
    c.fillStyle = 'rgba(40, 34, 32, 0.85)';
    for (const side of [-1, 1]) {
      for (const h of [0.25, 0.75]) {
        c.beginPath();
        c.arc(joint + side * size * 0.012, top + tall * h, size / 420, 0, 6.283);
        c.fill();
      }
    }
    c.fillStyle = 'rgba(24, 11, 5, 0.9)';
    c.fillRect(0, top, size, size / 190);
    c.fillStyle = 'rgba(255, 220, 170, 0.22)';
    c.fillRect(0, top + size / 190, size, size / 500);
  }
  return board;
}

// ---------- WebGL ----------

const art = {}; // programs, textures and drawing targets

function compile(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

function program(fragment) {
  const id = gl.createProgram();
  gl.attachShader(id, compile(gl.VERTEX_SHADER, QUAD_VERTEX));
  gl.attachShader(id, compile(gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(id, 0, 'position');
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(id));
  }
  const at = {};
  const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(id, i);
    at[name] = gl.getUniformLocation(id, name);
  }
  return { id, at };
}

function texture(unit) {
  const id = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, id);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return id;
}

// A texture that can be drawn into.
function target(unit) {
  const t = { unit, texture: texture(unit), frame: gl.createFramebuffer(), width: 0, height: 0 };
  return t;
}

function resizeTarget(t, width, height) {
  if (t.width === width && t.height === height) return;
  t.width = width;
  t.height = height;
  gl.activeTexture(gl.TEXTURE0 + t.unit);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0);
}

function setup() {
  art.backdrop = program(BACKDROP_FRAGMENT);
  art.bowl = program(BOWL_FRAGMENT);
  art.page = program(PAGE_FRAGMENT);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  art.backdropMap = target(0);
  art.bowlMap = target(1);
  resizeTarget(art.backdropMap, smallScreen ? 800 : 1400, smallScreen ? 360 : 620);

  texture(2);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, paintWood(smallScreen ? 1024 : 2048));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  texture(3); // the fish, slips and pebbles, sent every frame
  lastBackdrop = -1;
}

const quality = { level: 1, ceiling: 1.5 }; // bowl pixels per screen pixel
const pixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);
let clock3d = 0;       // drives the scenery
let lastBackdrop = -1;

function resizeCanvas() {
  measure();
  // Very large monitors are drawn a little smaller and scaled up.
  const area = canvas.clientWidth * canvas.clientHeight;
  canvas.scale = Math.min(pixelRatio(), Math.sqrt(3600000 / Math.max(area, 1)));
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * canvas.scale));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * canvas.scale));
}

function use({ id, at }) {
  gl.useProgram(id);
  const set = {
    1: 'uniform1f', 2: 'uniform2f', 3: 'uniform3f',
  };
  for (const key in mood) {
    if (at[key]) gl[set[mood[key].length]](at[key], ...mood[key]);
  }
  if (at.clock) gl.uniform1f(at.clock, clock3d);
  if (at.camera) gl.uniformMatrix3fv(at.camera, false, [1, 0, 0, 0, COS, -SIN, 0, SIN, COS]);
  if (at.sunDir) {
    const [side, height] = mood.sun;
    const up = height - 0.2, size = Math.hypot(side, up, 1); // the horizon sits at -0.2
    gl.uniform3f(at.sunDir, side / size, up / size, -1 / size);
  }
  if (at.wave) gl.uniform1f(at.wave, 0.004 + 0.03 * water.energy);
  if (at.vortex) gl.uniform1f(at.vortex, water.vortex);
  if (at.extent) gl.uniform1f(at.extent, EXTENT);
  if (at.backdropMap) gl.uniform1i(at.backdropMap, 0);
  if (at.bowlMap) gl.uniform1i(at.bowlMap, 1);
  if (at.woodMap) gl.uniform1i(at.woodMap, 2);
  if (at.insideMap) gl.uniform1i(at.insideMap, 3);
  return at;
}

function fill(t) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.frame : null);
  gl.viewport(0, 0, t ? t.width : canvas.width, t ? t.height : canvas.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function render(inside) {
  if (!gl || gl.isContextLost()) return;

  // 1. Scenery: soft and slow, so 20 times a second is plenty.
  if (clock3d - lastBackdrop > 0.048 || clock3d < lastBackdrop || moodMix < 1) {
    lastBackdrop = clock3d;
    use(art.backdrop);
    // A texture must not be read while it is being drawn.
    fill(art.backdropMap);
  }

  // 2. Bowl. Fewer pixels while the tornado runs, so it stays smooth.
  const pixels = 2 * EXTENT * lens.focal * canvas.scale;
  const ratio = quality.level * (water.vortex > 0.01 ? 0.75 : 1);
  const side = Math.max(64, Math.min(1400, Math.round((pixels * ratio) / 16) * 16));
  resizeTarget(art.bowlMap, side, side);

  gl.activeTexture(gl.TEXTURE3);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, inside);

  const tilt = pitch - VIEW;
  let at = use(art.bowl);
  gl.uniform3f(at.axis, 0, Math.cos(tilt), Math.sin(tilt));
  gl.uniform1f(at.turn, yaw);
  gl.uniform2f(at.slope, water.x, water.z);
  gl.uniform1f(at.time, water.time);
  gl.uniform1f(at.swirl, water.swirl);
  fill(art.bowlMap);

  // 3. Everything together.
  at = use(art.page);
  const s = canvas.scale;
  gl.uniform2f(at.centre, (lens.left + lens.x) * s, canvas.height - (lens.top + lens.y) * s);
  gl.uniform1f(at.focal, lens.focal * s);
  gl.uniform2f(at.size, canvas.width, canvas.height);
  fill(null);
}

if (gl) {
  setup();
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', setup);
} else {
  document.documentElement.classList.add('no-webgl');
}
resizeCanvas();
