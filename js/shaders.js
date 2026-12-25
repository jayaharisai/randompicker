// GLSL for the three drawing passes:
//   1. backdrop: sky, sea, islands and lights, painted small and soft
//   2. bowl:     rays traced through the glass and water
//   3. page:     dock table, shadow and reflection, with the bowl on top

const QUAD_VERTEX = `
  attribute vec2 position;
  varying vec2 screen;
  void main() {
    screen = position;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const PRECISION = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
`;

// ---------- 1. Backdrop ----------

const BACKDROP_FRAGMENT = PRECISION + `
  varying vec2 screen;
  uniform float clock;
  uniform vec3 skyTop, skyMid, skyLow, sunColor, seaFar, seaNear, cloudLit, cloudDark, land;
  uniform vec2 sun;     // angle to the side, height above the horizon
  uniform float stars;
  uniform float lamps;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += noise(p) * size;
      p = p * 2.03 + 17.0;
      size *= 0.5;
    }
    return sum;
  }

  vec3 gradient(float h) {
    vec3 c = mix(skyLow, skyMid, smoothstep(0.0, 0.2, h));
    return mix(c, skyTop, smoothstep(0.14, 0.52, h));
  }

  void main() {
    float az = screen.x * 1.4;
    float h = (screen.y * 0.5 + 0.5) * 1.25 - 0.3; // 0 is the horizon
    vec2 toSun = vec2(az - sun.x, h - sun.y);
    float r = length(toSun);
    vec3 color;

    if (h > 0.0) {
      color = gradient(h);
      vec2 grid = vec2(az, h) * 34.0;
      vec2 cell = floor(grid);
      vec2 spot = vec2(hash(cell), hash(cell + 7.0)) * 0.7 + 0.15;
      float star = smoothstep(0.17, 0.0, length(fract(grid) - spot)) * step(0.62, hash(cell + 13.0));
      star *= 0.6 + 0.4 * sin(clock * 2.0 + hash(cell + 3.0) * 40.0);
      color += stars * star * smoothstep(0.03, 0.2, h);

      // Mixing instead of adding keeps the glow from burning out.
      color = mix(color, mix(skyLow, sunColor, 0.35), exp(-r * 4.0) * 0.6);
      color = mix(color, sunColor, exp(-r * 14.0) * 0.85);
      color = mix(color, mix(sunColor, vec3(1.0), 0.35), smoothstep(0.057, 0.049, r));

      // Long drifting clouds, brighter on the side facing the sun.
      vec2 q = vec2(az * 2.4 + clock * 0.012, h * 10.0);
      float n = fbm(q + fbm(q * 0.6 - clock * 0.01));
      float cover = smoothstep(0.5, 0.78, n) * smoothstep(0.02, 0.09, h);
      float lit = smoothstep(0.75, 0.5, n) * 0.7 + exp(-r * 3.0) * 0.6;
      color = mix(color, mix(cloudDark, cloudLit, clamp(lit, 0.0, 1.0)), cover * 0.82);

      // Two rows of islands.
      float far = -0.012 + 0.085 * fbm(vec2(az * 5.0 + 3.0, 1.0)) * smoothstep(0.25, 0.7, noise(vec2(az * 1.9 + 9.0, 4.0)));
      float side = smoothstep(0.42, 0.75, abs(az - 0.2)); // keep the sun's path open
      float near = -0.01 + 0.2 * fbm(vec2(az * 7.0 + 2.0, 7.0)) * side;
      color = mix(color, mix(land, skyLow, 0.5), smoothstep(far + 0.005, far - 0.004, h));
      color = mix(color, land, smoothstep(near + 0.005, near - 0.004, h));

      // Gulls (they sleep at night).
      for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec2 b = vec2(mod(clock * 0.018 + k * 0.09, 2.4) - 1.2, 0.27 + 0.03 * sin(k * 2.0 + clock * 0.3));
        vec2 w = vec2(az, h) - b;
        float flap = 0.35 + 0.35 * sin(clock * 5.0 + k * 1.7);
        float wing = abs(w.y - abs(w.x) * flap + abs(w.x) * abs(w.x) * 18.0);
        color = mix(color, land, smoothstep(0.004, 0.001, wing) * step(abs(w.x), 0.022) * (1.0 - stars));
      }
    } else {
      float depth = -h;
      vec3 mirrored = gradient(depth * 1.3);
      color = mix(seaFar, seaNear, smoothstep(0.0, 0.22, depth));
      color = mix(color, mirrored, 0.35);

      // Waves get larger towards us.
      float away = 1.0 / (depth + 0.03);
      vec2 w = vec2(az * away * 1.6, away * 1.1);
      float swell = noise(w * vec2(1.4, 3.2) + vec2(clock * 0.35, clock * 0.9));
      float chop = noise(w * vec2(4.0, 9.0) - vec2(clock * 0.6, -clock * 1.4));
      color *= 0.78 + 0.44 * mix(swell, chop, 0.45);

      // The sun's glittering path.
      float path = exp(-pow((az - sun.x) / (0.035 + depth * 0.55), 2.0));
      float spark = smoothstep(0.52, 0.8, swell * 0.45 + chop * 0.6);
      color = mix(color, sunColor, clamp(path * (0.2 + spark * 0.85), 0.0, 1.0));
      color = mix(color, skyLow, exp(-depth * 60.0) * 0.6); // haze
    }

    // A little sailing boat crossing the bay.
    vec2 boat = vec2(az - (mod(clock * 0.006 + 0.75, 2.4) - 1.2), h + 0.012 - 0.0015 * sin(clock * 1.3));
    float soft = 0.0025;
    float hull = smoothstep(soft, -soft, max(abs(boat.x) - 0.026 + max(0.0, -boat.y) * 0.8, abs(boat.y) - 0.006));
    float sail = smoothstep(soft, -soft, max(max(0.009 - boat.y, -boat.x), boat.x - 0.034 * (1.0 - (boat.y - 0.008) / 0.077)));
    float jib = smoothstep(soft, -soft, max(max(0.013 - boat.y, boat.x + 0.004), -boat.x - 0.024 * (1.0 - (boat.y - 0.012) / 0.058)));
    color = mix(color, land * 0.8, hull);
    color = mix(color, mix(cloudLit, sunColor, 0.4), max(sail, jib) * 0.92);

    // String lights swaying above the dock.
    float span = 0.62;
    float along = mod(az + 0.27, span) / span;
    float rope = 0.345 - 0.05 * 4.0 * along * (1.0 - along) + 0.003 * sin(clock * 0.9 + az * 3.0);
    color = mix(color, land * 0.6, smoothstep(0.0055, 0.0005, abs(h - rope)) * 0.85);
    float bulbs = 6.0;
    float id = floor(along * bulbs);
    float mid = (id + 0.5) / bulbs;
    float hang = 0.345 - 0.2 * mid * (1.0 - mid) - 0.016 + 0.003 * sin(clock * 0.9 + az * 3.0);
    vec2 bulb = vec2((along - mid) * span, h - hang);
    float glow = length(bulb);
    vec3 lamp = mix(vec3(1.0, 0.72, 0.32), vec3(1.0, 0.45, 0.35), mod(id, 2.0));
    float flicker = 0.9 + 0.1 * sin(clock * 3.0 + id * 9.0 + floor((az + 0.27) / span) * 5.0);
    color = mix(color, mix(lamp * 0.75, vec3(1.0, 0.93, 0.75), lamps), smoothstep(0.014, 0.008, glow));
    color = mix(color, lamp, lamps * flicker * exp(-glow * 36.0) * 0.8 * smoothstep(0.052, 0.012, glow));
    color = mix(color, vec3(1.0, 0.95, 0.8), lamps * smoothstep(0.012, 0.006, glow));

    gl_FragColor = vec4(color, 1.0);
  }
`;

// ---------- Shared by the bowl and the page ----------

const WORLD = PRECISION + `
  varying vec2 screen;
  uniform mat3 camera;
  uniform sampler2D backdropMap;
  uniform sampler2D woodMap;
  uniform vec3 sunColor;
  uniform vec3 sunDir;
  uniform vec3 woodTint;
  uniform float sunPower;
  uniform float clock;
  uniform float wave;
  uniform float vortex; // tornado strength, 0 to 1

  const float OUTER = 1.07;   // glass outside radius
  const float FLOOR = -1.0;
  const float TABLE_EDGE = -1.5;

  // The painted backdrop, looked up by direction. It folds over behind us.
  vec3 sky(vec3 d) {
    // Dividing by z keeps the horizon a straight line.
    vec2 q = d.xy / max(abs(d.z), 0.3);
    float t = (q.x / 1.4 + 1.0) * 0.5;
    float u = 1.0 - abs(mod(t, 2.0) - 1.0);
    float v = (q.y + 0.5) / 1.25;
    return texture2D(backdropMap, vec2(u, clamp(v, 0.01, 0.99))).rgb;
  }

  // Bright moving lines, where water bends the sunlight together.
  float caustic(vec2 p) {
    float t = clock * 0.8;
    float v = 0.0;
    vec2 q = p * 5.0;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      q += 0.55 * vec2(sin(q.y * 1.6 + t + k * 1.9), cos(q.x * 1.8 - t * 0.9 + k));
      v += 0.12 / (abs(sin(q.x + q.y * 0.6)) + 0.12);
    }
    return v * v * 0.25;
  }

  // The dock table at point p, seen along d.
  vec3 table(vec3 p, vec3 d) {
    vec3 wood = texture2D(woodMap, p.xz * 0.25).rgb * woodTint;

    // The light is behind the bowl, so its shadow falls towards us.
    vec2 away = -normalize(sunDir.xz);
    float along = dot(p.xz, away);
    float across = dot(p.xz, vec2(-away.y, away.x));
    vec2 e = vec2((along - 0.8) / 1.25, across / 0.92);
    float shadow = smoothstep(1.15, 0.35, length(e)) * 0.5 * sunPower;
    shadow += 0.8 * exp(-dot(p.xz, p.xz) * 4.0);
    wood *= 1.0 - min(shadow, 0.85);

    // Light focused by the water dances inside the shadow.
    vec2 f = vec2((along - 0.95) / 0.8, across / 0.55);
    float focus = smoothstep(1.0, 0.1, length(f));
    if (focus > 0.0) {
      vec2 stir = p.xz * (1.0 + wave * 6.0);
      wood += (sunColor * vec3(0.9, 1.0, 0.95)) * focus * caustic(stir) * 0.55 * sunPower;
    }

    // Varnish: the evening sky shines on the boards.
    float gloss = 0.05 + 0.6 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 4.0);
    wood += sky(vec3(d.x, -d.y * 0.55 - 0.12, d.z)) * gloss * (0.5 + wood);
    return wood;
  }

  // Whatever a ray sees once it has left the bowl.
  vec3 outside(vec3 o, vec3 d) {
    if (d.y < -0.02) {
      float t = (FLOOR - o.y) / d.y;
      vec3 p = o + d * t;
      if (t > 0.0 && p.z > TABLE_EDGE && t < 14.0) return table(p, d);
    }
    return sky(d);
  }
`;

// ---------- 2. Bowl ----------

const BOWL_FRAGMENT = WORLD + `
  uniform float extent;
  uniform sampler2D insideMap; // fish, slips and pebbles: near half, far half
  uniform vec3 axis;   // which way the bowl's mouth points
  uniform float turn;  // spins the highlights around the bowl
  uniform vec2 slope;  // tilt of the sloshing water
  uniform float time;
  uniform float swirl;
  uniform vec3 waterGlow;

  const float INNER = 1.035;  // glass inside radius
  const float TOP = 0.795;    // height of the open mouth
  const float BASE = -0.99;   // flat bottom
  const float WATER = 0.35;
  const float FAR = 100.0;
  const float LAYER = 0.18;   // the two picture planes sit this far from the middle

  // ----- Water surface -----
  float waterHeight(vec2 p) {
    float c = cos(swirl), s = sin(swirl);
    vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float ripple = sin(q.x * 8.0 + time * 7.0) * 0.45 +
                   sin((q.x * 0.6 + q.y * 0.8) * 13.0 - time * 9.0) * 0.3 +
                   sin(length(p) * 20.0 - time * 11.0) * 0.25;
    float r2 = dot(p, p);
    float funnel = vortex * 0.14 * (exp(-r2 * 6.0) - 0.3 * r2);
    return WATER + dot(slope, p) + wave * ripple - funnel;
  }

  // ----- Tornado: a twisting tube of air inside the water -----
  // Negative inside the air, positive in the water.
  float funnelGap(vec3 p) {
    float tip = WATER - 1.22 * vortex;
    float k = clamp((p.y - tip) / (WATER - tip), 0.0, 1.0);
    vec2 sway = vec2(sin(p.y * 5.0 + time * 6.0), cos(p.y * 4.0 - time * 5.0));
    vec2 q = p.xz - sway * 0.07 * (1.0 - k) * vortex;
    float twist = sin(atan(q.y, q.x) * 3.0 + p.y * 20.0 - time * 14.0);
    float r = vortex * (0.028 + 0.36 * k * k * k) * (1.0 + 0.14 * twist);
    return max(length(q) - r, tip - p.y);
  }

  vec3 waterNormal(vec2 p) {
    float e = 0.01;
    float h = waterHeight(p);
    return normalize(vec3(h - waterHeight(p + vec2(e, 0.0)), e,
                          h - waterHeight(p + vec2(0.0, e))));
  }

  // ----- Reflections: the scenery, the sun's glint and a soft window -----
  float panel(vec3 d, float at, float width, float low, float high) {
    float a = atan(d.x, d.z) - turn - at;
    a = abs(mod(a + 3.14159, 6.28318) - 3.14159);
    return smoothstep(width, width * 0.6, a) *
           smoothstep(low - 0.08, low + 0.08, d.y) *
           smoothstep(high + 0.08, high - 0.08, d.y);
  }

  vec3 studio(vec3 d) {
    vec3 c = d.y < -0.25 ? woodTint * 0.3 : sky(d);
    c += sunColor * pow(max(dot(d, sunDir), 0.0), 350.0) * 5.0;
    float window = panel(d, -0.85, 0.24, -0.15, 0.62) + panel(d, 0.95, 0.07, -0.3, 0.55) * 0.8;
    return c + mix(sunColor, vec3(1.0), 0.5) * window * (0.5 + 0.8 * sunPower);
  }

  // 1.0 air, 1.5 glass, 1.333 water.
  float material(vec3 p) {
    float h = dot(p, axis);
    float d = length(p);
    if (d > OUTER || h > TOP || h < BASE) return 1.0;
    if (d > INNER || h < BASE + 0.05) return 1.5;
    if (p.y >= waterHeight(p.xz)) return 1.0;
    return vortex > 0.01 && funnelGap(p) < 0.0 ? 1.0 : 1.333;
  }

  // ----- Shapes: nearest point where the ray crosses, with its normal -----
  void nearest(float t, vec3 n, inout float best, inout vec3 normal) {
    if (t > 0.0005 && t < best) {
      best = t;
      normal = n;
    }
  }

  void sphere(vec3 o, vec3 d, float r, inout float best, inout vec3 normal) {
    float b = dot(o, d);
    float disc = b * b - dot(o, o) + r * r;
    if (disc < 0.0) return;
    float root = sqrt(disc);
    for (int i = 0; i < 2; i++) {
      float t = -b + (i == 0 ? -root : root);
      vec3 p = o + d * t;
      float h = dot(p, axis);
      if (h < TOP && h > (r > INNER ? BASE : BASE + 0.05)) nearest(t, p / r, best, normal);
    }
  }

  // Flat discs: the two sides of the base, and the ring closing the mouth.
  void disc(vec3 o, vec3 d, float height, float inside, float r, inout float best, inout vec3 normal) {
    float speed = dot(d, axis);
    if (abs(speed) < 0.0001) return;
    float t = (height - dot(o, axis)) / speed;
    vec3 p = o + d * t;
    float r2 = dot(p, p);
    if (r2 < r * r && r2 > inside * inside) nearest(t, axis, best, normal);
  }

  void surface(vec3 o, vec3 d, inout float best, inout vec3 normal) {
    if (abs(d.y) < 0.0001) return;
    float t = (WATER - o.y) / d.y;
    for (int i = 0; i < 4; i++) {
      vec3 p = o + d * t;
      t += clamp((waterHeight(p.xz) - p.y) / d.y, -0.3, 0.3);
    }
    vec3 p = o + d * t;
    if (abs(p.y - waterHeight(p.xz)) < 0.01 && dot(p, p) < INNER * INNER + 0.002 && dot(p, axis) < TOP)
      nearest(t, waterNormal(p.xz), best, normal);
  }

  // Walk along the ray to find where it crosses the tornado.
  void funnel(vec3 o, vec3 d, inout float best, inout vec3 normal) {
    float a = dot(d.xz, d.xz);
    float b = dot(o.xz, d.xz);
    float disc = b * b - a * (dot(o.xz, o.xz) - 0.28);
    if (a < 0.0001 || disc < 0.0) return;
    float start = max((-b - sqrt(disc)) / a, 0.002);
    float end = min((-b + sqrt(disc)) / a, min(best, 4.0 + start));
    if (end <= start) return;

    float size = (end - start) / 28.0;
    float side = sign(funnelGap(o + d * start));
    float t = start;
    for (int i = 0; i < 28; i++) {
      float next = t + size;
      if (sign(funnelGap(o + d * next)) != side) {
        float low = t, high = next;
        for (int j = 0; j < 8; j++) {
          float mid = (low + high) * 0.5;
          if (sign(funnelGap(o + d * mid)) == side) low = mid;
          else high = mid;
        }
        vec3 p = o + d * high;
        if (p.y < waterHeight(p.xz)) {
          vec2 e = vec2(0.012, 0.0); // wide step = smoother wall
          nearest(high, normalize(vec3(
            funnelGap(p + e.xyy) - funnelGap(p - e.xyy),
            funnelGap(p + e.yxy) - funnelGap(p - e.yxy),
            funnelGap(p + e.yyx) - funnelGap(p - e.yyx))), best, normal);
        }
        return;
      }
      t = next;
    }
  }

  // ----- Fish, slips and pebbles, painted on two planes facing us -----
  void things(vec3 o, vec3 d, float limit, bool first, inout vec3 color, inout vec3 through) {
    vec3 right = camera[0], up = camera[1], back = camera[2];
    float speed = dot(d, back);
    if (abs(speed) < 0.001) return;
    float order = speed < 0.0 ? 1.0 : -1.0; // which plane comes first
    for (int i = 0; i < 2; i++) {
      float plane = LAYER * (i == 0 ? order : -order);
      float t = (plane - dot(o, back)) / speed;
      if (t <= 0.0 || t >= limit) continue;
      vec3 p = o + d * t;
      if (!first && dot(p, p) > INNER * INNER) continue;
      vec2 uv = vec2(dot(p, right), dot(p, up)) / 2.2 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
      uv.x = clamp(uv.x, 0.002, 0.998) * 0.5 + (plane > 0.0 ? 0.0 : 0.5);
      vec4 paint = texture2D(insideMap, uv);
      color += through * paint.rgb;
      through *= 1.0 - paint.a;
    }
  }

  // ----- Follow one ray through glass and water -----
  vec3 trace(vec3 o, vec3 d) {
    vec3 color = vec3(0.0);
    vec3 through = vec3(1.0);

    for (int step = 0; step < 11; step++) {
      if (vortex < 0.01 && step > 7) break;
      float t = FAR;
      vec3 n = vec3(0.0);
      sphere(o, d, OUTER, t, n);
      sphere(o, d, INNER, t, n);
      disc(o, d, BASE, 0.0, sqrt(OUTER * OUTER - BASE * BASE), t, n);
      disc(o, d, BASE + 0.05, 0.0, sqrt(INNER * INNER - (BASE + 0.05) * (BASE + 0.05)), t, n);
      disc(o, d, TOP, INNER, OUTER, t, n);
      surface(o, d, t, n);
      if (vortex > 0.01) funnel(o, d, t, n);
      if (t >= FAR) break;

      vec3 p = o + d * t;
      float from = material(p - d * 0.0005);
      float to = material(p + d * 0.0005);

      things(o, d, t, step == 0, color, through);
      if (max(through.r, max(through.g, through.b)) < 0.02) return color;

      // Water soaks up red light and glows softly with its own colour.
      if (abs(from - 1.333) < 0.01) {
        vec3 clear = exp(-t * vec3(0.11, 0.04, 0.03));
        color += through * waterGlow * (1.0 - exp(-t * 0.16));
        through *= clear;
      }
      o = p;

      // The wall of the tornado: a little darker, with a moving sheen.
      if (vortex > 0.01 && abs(from - to) > 0.3 && from + to < 2.4 &&
          p.y < waterHeight(p.xz) - 0.02) {
        float graze = 1.0 - abs(dot(n, d));
        through *= mix(vec3(1.0), vec3(0.72, 0.82, 0.86), 0.25 + 0.75 * graze);
      }

      if (abs(from - to) > 0.01) {
        if (dot(n, d) > 0.0) n = -n;
        float cosine = clamp(-dot(n, d), 0.0, 1.0);
        float ratio = (from - to) / (from + to);
        float base = ratio * ratio;
        vec3 bent = refract(d, n, from / to);
        float fresnel = base + (1.0 - base) * pow(1.0 - cosine, 5.0);
        vec3 mirror = reflect(d, n);
        if (dot(bent, bent) < 0.5) {
          d = mirror; // trapped inside: total reflection
          through *= 0.92;
        } else {
          color += through * fresnel * studio(mirror);
          through *= 1.0 - fresnel;
          d = bent;
        }
      }
      o += d * 0.0007;
    }
    return color + through * outside(o, d);
  }

  // ----- The thick polished lip around the mouth -----
  float lip(vec3 p) {
    float h = dot(p, axis) - TOP;
    float r = length(p - axis * dot(p, axis)) - sqrt(OUTER * OUTER - TOP * TOP);
    return length(vec2(r + 0.012, h)) - 0.03;
  }

  void addLip(vec3 o, vec3 d, inout vec4 color) {
    float b = dot(o, d);
    float disc = b * b - dot(o, o) + 1.25;
    if (disc < 0.0) return;
    float t = -b - sqrt(disc);
    float closest = FAR;
    for (int i = 0; i < 32; i++) {
      float gap = lip(o + d * t);
      closest = min(closest, gap);
      if (gap < 0.001) break;
      t += gap;
      if (t > 6.0) return;
    }
    if (closest > 0.005) return;
    vec3 p = o + d * t;
    vec2 e = vec2(0.002, 0.0);
    vec3 n = normalize(vec3(lip(p + e.xyy) - lip(p - e.xyy),
                            lip(p + e.yxy) - lip(p - e.yxy),
                            lip(p + e.yyx) - lip(p - e.yyx)));
    float edge = 1.0 - abs(dot(n, d));
    vec3 behind = color.a > 0.0 ? color.rgb : outside(o, d);
    vec3 glass = behind * (1.0 - 0.45 * pow(edge, 1.5));
    glass = mix(glass, studio(reflect(d, n)), 0.14 + 0.6 * pow(edge, 3.0));
    float cover = smoothstep(0.005, 0.0, closest);
    color = vec4(mix(behind, glass, cover), max(color.a, cover));
  }

  void main() {
    vec3 eye = camera * vec3(0.0, 0.0, 4.5);
    vec3 d = camera * normalize(vec3(screen * extent, -1.0));
    float b = dot(eye, d);
    float near = dot(eye, eye) - b * b;
    vec4 color = vec4(0.0);

    if (near < OUTER * OUTER) {
      float t = FAR;
      vec3 n = vec3(0.0);
      sphere(eye, d, OUTER, t, n);
      sphere(eye, d, INNER, t, n);
      disc(eye, d, BASE, 0.0, sqrt(OUTER * OUTER - BASE * BASE), t, n);
      if (t < FAR) {
        // Thick glass looks darker right at its outline; soften the edge.
        float outline = smoothstep(0.94, 1.0, sqrt(max(near, 0.0)) / OUTER);
        color.rgb = trace(eye, d) * (1.0 - 0.35 * outline * outline);
        color.a = smoothstep(OUTER * OUTER, OUTER * OUTER - 0.01, near);
      }
    }
    addLip(eye, d, color);
    gl_FragColor = vec4(min(color.rgb, 1.0) * color.a, color.a);
  }
`;

// ---------- 3. Page ----------

const PAGE_FRAGMENT = WORLD + `
  uniform sampler2D bowlMap;
  uniform float extent;
  uniform vec2 centre;  // the middle of the bowl, in pixels
  uniform float focal;  // pixels per unit of angle
  uniform vec2 size;

  void main() {
    vec2 at = (gl_FragCoord.xy - centre) / focal;
    vec3 eye = camera * vec3(0.0, 0.0, 4.5);
    vec3 d = camera * normalize(vec3(at, -1.0));
    vec3 color = sky(d);

    if (d.y < -0.05) {
      float t = (FLOOR - eye.y) / d.y;
      vec3 p = eye + d * t;
      float cover = smoothstep(TABLE_EDGE - 0.012, TABLE_EDGE + 0.004, p.z);
      if (cover > 0.0) {
        vec3 wood = table(p, d);

        // The bowl mirrored in the varnish.
        vec3 up = vec3(d.x, -d.y, d.z);
        float b = dot(p, up);
        float disc = b * b - dot(p, p) + OUTER * OUTER;
        if (disc > 0.0) {
          vec3 hit = p + up * (-b - sqrt(disc));
          vec3 seen = hit * camera; // back to the camera's own axes
          vec2 uv = seen.xy / (4.5 - seen.z) / extent * 0.5 + 0.5;
          vec4 image = texture2D(bowlMap, uv);
          wood = mix(wood, image.rgb, image.a * 0.2 * exp(-(hit.y - FLOOR) * 1.5));
        }
        // Sunlight catching the far edge of the boards.
        wood += sunColor * smoothstep(0.05, 0.0, p.z - TABLE_EDGE) * 0.35;
        color = mix(color, wood, cover);
      }
    }

    vec2 uv = at / extent * 0.5 + 0.5;
    if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      vec4 bowl = texture2D(bowlMap, uv);
      color = color * (1.0 - bowl.a) + bowl.rgb;
    }

    // Slightly darker corners, and a fine grain that hides banding.
    vec2 v = gl_FragCoord.xy / size - 0.5;
    color *= 1.0 - dot(v, v) * 0.45;
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.55);
    gl_FragColor = vec4(color + (grain - 0.5) / 90.0, 1.0);
  }
`;
