// The body of a surfer from the MakeHuman base mesh: morphs, the game's own bones,
// boardshorts, rash guard, leash cuff and soft shading. Used by character.mjs and crew.mjs.
// Character space: x = left, y = up, z = front, metres.
import { readFileSync } from 'node:fs';
import { applyTarget, fitProxy, joint, readObj, readWeights } from './makehuman.mjs';

export const root = new URL('../../', import.meta.url);
const HEIGHT = 1.8;

// ---- Vectors ----
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Rotates p about an axis through o. */
export function spin(p, o, axis, angle) {
  const v = sub(p, o), c = Math.cos(angle), s = Math.sin(angle);
  return add(o, add(add(v.map((n) => n * c), cross(axis, v), s), axis, dot(axis, v) * (1 - c)));
}


/** Moves a body onto the joints of another, so that both use the same bones. Returns those joints. */
function fitTo(V, from, to, weights) {
  const at = (set, name) => (name.endsWith('R') ? (([x, y, z]) => [-x, y, z])(set[name.slice(0, -1) + 'L']) : set[name]);
  const hips = (set) => [0, set.hipL[1], set.hipL[2]], neck = (set) => [0, set.shoulderL[1], set.shoulderL[2]];
  const LINES = { pelvis: [hips, 'spine'], spine: [hips, 'spine'], chest: ['spine', neck], neck: [neck, 'head'], head: ['head', 'head'], clavicle: [neck, 'shoulder'], upperArm: ['shoulder', 'elbow'], elbow: ['shoulder', 'elbow'], forearm: ['elbow', 'hand'], hand: ['hand', 'hand'], hip: ['hip', 'knee'], thigh: ['hip', 'knee'], knee: ['hip', 'knee'], shin: ['knee', 'foot'], foot: ['foot', 'foot'] };
  const SIDED = /^(shoulder|elbow|hand|hip|knee|foot)$/, W = weights.map((m) => (m.size ? gameWeights(m) : null));
  const point = (set, p, side) => (typeof p === 'function' ? p(set) : at(set, SIDED.test(p) ? p + side : p));
  V.forEach((p, i) => {
    if (!W[i]) return;
    let move = [0, 0, 0];
    for (const [bone, w] of W[i]) {
      const side = /[LR]$/.test(bone) ? bone.at(-1) : '', line = LINES[side ? bone.slice(0, -1) : bone];
      const [a0, b0] = line.map((q) => point(from, q, side)), [a1, b1] = line.map((q) => point(to, q, side)), d = sub(b0, a0), l = dot(d, d), t = l ? clamp(dot(sub(p, a0), d) / l) : 0;
      move = add(move, add(sub(a1, a0).map((v) => v * (1 - t)), sub(b1, b0), t), w);
    }
    V[i] = add(p, move);
  });
  return structuredClone(to);
}

/**
 * `kin`: shares of the morphs of the three kinds of people; `muscles`, `lean` 0..1; `cut`: the hair;
 * `guard`: may wear a rash guard, `top`: is always seen in one; `onto`: on the joints of data/rider.json instead of its own.
 */
export function buildBody({ source, sex = 'male', kin = { caucasian: 1 }, muscles = 0.95, lean = 0.6, cut = 'short02', top = false, guard = top, onto = true }) {
  // ---- The body ----
  const base = readObj(`${source}/base/base.obj`);
  const V = base.verts;
  for (const [name, share] of Object.entries(kin)) applyTarget(V, `${source}/targets/${name}-${sex}-young.target`, share);
  for (const [muscle, a] of [['average', 1 - muscles], ['max', muscles]]) {
    for (const [weight, b] of [['average', 1 - lean], ['min', lean]]) {
      applyTarget(V, `${source}/targets/universal-${sex}-young-${muscle}muscle-${weight}weight.target`, a * b);
    }
  }
  const bodyFaces = base.faces.filter((f) => f.group === 'body');
  const bodyVerts = new Set(bodyFaces.flatMap((f) => f.v));
  let low = Infinity, high = -Infinity;
  for (const i of bodyVerts) { low = Math.min(low, V[i][1]); high = Math.max(high, V[i][1]); }
  const scale = HEIGHT / (high - low);
  for (const p of V) { p[0] *= scale; p[1] = (p[1] - low) * scale; p[2] *= scale; }
  const mhWeights = readWeights(`${source}/base/default_weights.mhw`, V.length);

  // Fingers relax into a loose curl.
  for (const [s, S] of [['l', 'L'], ['r', 'R']]) {
    const j = (f, k) => joint(base, `${s}-finger-${f}-${k}`);
    const across = unit(sub(j(5, 1), j(2, 1)));
    const along = unit(sub(j(3, 2), j(3, 1)));
    let palm = unit(cross(across, along));
    if (dot(palm, sub(j(1, 4), j(3, 1))) < 0) palm = palm.map((v) => -v);
    const axis = unit(cross(along, palm));
    const turns = new Map();
    for (let f = 2; f <= 5; f++) {
      const bend = [0.2, 0.34, 0.22].map((a) => a * (0.8 + 0.12 * (f - 2)));
      const o = [1, 2, 3].map((k) => j(f, k));
      // They also close up: each one turns in the palm towards the middle finger.
      const own = unit(sub(o[1], o[0])), apart = dot(cross(own, along), palm);
      const closed = Math.asin(clamp(apart, -0.6, 0.6)) * (f === 5 ? 0.62 : 0.72);
      const step = [(p) => spin(spin(p, o[0], palm, closed), o[0], axis, bend[0])];
      step[1] = (p) => step[0](spin(p, o[1], axis, bend[1]));
      step[2] = (p) => step[1](spin(p, o[2], axis, bend[2]));
      step.forEach((m, k) => turns.set(`finger${f}-${k + 1}.${S}`, m));
    }
    V.forEach((p, i) => {
      let q = p;
      for (const [bone, w] of mhWeights[i]) if (turns.has(bone)) q = add(q, sub(turns.get(bone)(p), p), w);
      V[i] = q;
    });
  }

  // ---- Joints of the game rig ----
  const at = (name) => joint(base, name);
  const round = (p) => p.map((v) => Math.round(v * 1e4) / 1e4);
  const onAxis = (p) => [0, p[1], p[2]];
  const foot = at('l-ankle'), headAt = onAxis(at('head'));
  headAt[1] += 0.015; headAt[2] -= 0.02;
  let bind = {
    head: headAt, face: add(headAt, [0, 0, 0.1]), spine: onAxis(at('spine-3')),
    shoulderL: at('l-shoulder'), elbowL: at('l-elbow'), handL: at('l-hand'), tipL: at('l-finger-3-4'),
    hipL: at('l-upper-leg'), kneeL: at('l-knee'), footL: foot, toeL: [at('l-foot-1')[0], foot[1] - 0.0545, foot[2] + 0.145],
  };
  for (const k in bind) bind[k] = round(bind[k]);
  const RIG = JSON.parse(readFileSync(new URL('data/rider.json', root), 'utf8')), BONES = RIG.bones;
  if (onto) bind = fitTo(V, bind, RIG.bind, mhWeights);

  const W = mhWeights.map((m) => (m.size ? gameWeights(m) : new Map([['pelvis', 1]])));
  const blend = (list) => {
    const w = new Map();
    for (const [from, k] of list) for (const [b, v] of from) w.set(b, (w.get(b) ?? 0) + v * k);
    return w;
  };

  // ---- Meshes: { p, n, uv, w, tag, index } ----
  const triangles = (faces) => faces.flatMap((f) => (f.v.length === 4 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 2]]).map((c) => ({ v: c.map((k) => f.v[k]), t: c.map((k) => f.t[k]) })));
  function normals(points, tris) {
    const n = points.map(() => [0, 0, 0]);
    for (const { v } of tris) {
      const f = cross(sub(points[v[1]], points[v[0]]), sub(points[v[2]], points[v[0]]));
      for (const i of v) n[i] = add(n[i], f);
    }
    return n.map(unit);
  }
  /** One vertex per pair of point and texture coordinate. */
  function weld(points, uvs, tris, weightOf, tagOf = () => 0) {
    const n = normals(points, tris), seen = new Map(), mesh = { p: [], n: [], uv: [], w: [], tag: [], index: [] };
    for (const { v, t } of tris) {
      for (let k = 0; k < 3; k++) {
        const key = `${v[k]}/${t[k]}`;
        if (!seen.has(key)) {
          seen.set(key, mesh.p.length);
          mesh.p.push(points[v[k]]); mesh.n.push(n[v[k]]); mesh.uv.push(uvs[t[k]] ?? [0, 0]); mesh.w.push(weightOf(v[k])); mesh.tag.push(tagOf(v[k]));
        }
        mesh.index.push(seen.get(key));
      }
    }
    return mesh;
  }

  /** Above 0 inside the rash guard: how far up the arm from the end of the sleeve, and how far under the collar. */
  const sleeve = (p) => { const s = [Math.abs(p[0]), p[1], p[2]], a = bind.shoulderL, d = sub(bind.elbowL, a), l = Math.hypot(...d); return 0.62 * l - dot(sub(s, a), d) / l; };
  const neckline = (p) => bind.shoulderL[1] + 0.052 - 0.35 * Math.max(0, p[2]) - p[1] + 0.12 * Math.min(0.09, Math.abs(p[0]));

  // ---- Boardshorts: the smooth hull around the hips, cut at waist and above the knee, then loosened ----
  const WAIST = bind.hipL[1] + 0.045, HEM = 0.36; // share of the thigh above the knee that stays bare
  const hipL = bind.hipL, kneeL = bind.kneeL;
  const thighDir = unit(sub(kneeL, hipL)), thighLength = Math.hypot(...sub(kneeL, hipL));
  /** How far down the thigh a point is, 0 at the hip, 1 at the knee. */
  const down = (p) => dot(sub([Math.abs(p[0]), p[1], p[2]], hipL), thighDir) / thighLength;
  const waistAt = (p) => WAIST - p[2] * 0.12;
  let hull = (() => {
    const tris = triangles(base.faces.filter((f) => f.group === 'helper-tights'));
    const points = [], weights = [], ids = new Map(), out = [];
    const vertex = (key, p, w) => { if (!ids.has(key)) { ids.set(key, points.length); points.push(p); weights.push(w); } return ids.get(key); };
    const clip = (poly, side, name) => {
      const r = [];
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length], da = side(a.p), db = side(b.p);
        if (da >= 0) r.push(a);
        if (da >= 0 !== db >= 0) {
          const [q, s, dq, ds] = a.key < b.key ? [a, b, da, db] : [b, a, db, da];
          const t = dq / (dq - ds);
          r.push({ key: `${name}(${q.key},${s.key})`, p: mix3(q.p, s.p, t), w: blend([[q.w, 1 - t], [s.w, t]]) });
        }
      });
      return r;
    };
    for (const { v } of tris) {
      if (v.some((i) => [...W[i].keys()].some((b) => /Arm|hand|clavicle/.test(b)))) continue;
      let poly = v.map((i) => ({ key: String(i), p: V[i], w: W[i] }));
      poly = clip(poly, (p) => waistAt(p) - p[1], 'w');
      if (poly.length) poly = clip(poly, (p) => 1 - HEM - down(p), 'h');
      const id = poly.map((q) => vertex(q.key, q.p, q.w));
      for (let k = 2; k < id.length; k++) if (new Set([id[0], id[k - 1], id[k]]).size === 3) out.push({ v: [id[0], id[k - 1], id[k]], t: [0, 0, 0] });
    }
    return { points, weights, tris: out };
  })();
  /** Every triangle becomes four. */
  function finer({ points, weights, tris }) {
    const p = [...points], w = [...weights], mids = new Map(), out = [];
    const mid = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!mids.has(key)) { mids.set(key, p.length); p.push(mix3(p[a], p[b], 0.5)); w.push(blend([[w[a], 0.5], [w[b], 0.5]])); }
      return mids.get(key);
    };
    for (const { v: [a, b, c] } of tris) {
      const x = mid(a, b), y = mid(b, c), z = mid(c, a);
      for (const v of [[a, x, z], [x, b, y], [z, y, c], [x, y, z]]) out.push({ v, t: [0, 0, 0] });
    }
    return { points: p, weights: w, tris: out };
  }
  /** Moves points to the mean of their neighbours; the open edges only move along themselves. */
  function relax(mesh, times, amount) {
    const near = mesh.points.map(() => new Map());
    for (const { v } of mesh.tris) for (let k = 0; k < 3; k++) for (const o of [v[(k + 1) % 3], v[(k + 2) % 3]]) near[v[k]].set(o, (near[v[k]].get(o) ?? 0) + 1);
    const edge = near.map((m) => [...m.values()].some((c) => c === 1));
    for (let n = 0; n < times; n++) {
      mesh.points = mesh.points.map((p, i) => {
        const around = [...near[i].entries()].filter(([, c]) => !edge[i] || c === 1).map(([o]) => mesh.points[o]);
        if (!around.length) return p;
        const m = around.reduce((a, b) => add(a, b), [0, 0, 0]).map((x) => x / around.length);
        return mix3(p, m, amount);
      });
    }
  }
  hull = finer(hull);
  relax(hull, 8, 0.5);
  {
    // Loose cloth: tight at the waistband, wide at the hem.
    const n = normals(hull.points, hull.tris);
    hull.points = hull.points.map((p, i) => {
      const t = down(p), hem = smooth(0.12, 1 - HEM, t), inner = clamp(-n[i][0] * Math.sign(p[0]));
      return add(p, n[i], 0.0055 + 0.006 * smooth(0, 0.06, waistAt(p) - p[1]) + 0.021 * hem * (1 - 0.55 * inner));
    });
    hull = finer(hull);
    relax(hull, 5, 0.5);
    const m = normals(hull.points, hull.tris);
    hull.points = hull.points.map((p, i) => {
      const t = down(p), hem = smooth(0.05, 1 - HEM, t), s = Math.sign(p[0]);
      const axis = add([hipL[0] * s, hipL[1], hipL[2]], [thighDir[0] * s, thighDir[1], thighDir[2]], t * thighLength);
      const a = Math.atan2(p[2] - axis[2], (p[0] - axis[0]) * s);
      // Drapes that open towards the hem, creases that run out from the crotch, gathers under the band.
      const drape = Math.sin(a * 5 + 1.3 * Math.sin(a * 2 + s) + t * 2) * 0.0055 * hem * hem;
      const pull = Math.sin((p[1] * 0.8 + Math.abs(p[0]) * 0.65) * 135 + p[2] * 22) * 0.0016 * smooth(0.17, 0.05, Math.abs(p[0])) * smooth(-0.08, 0.12, t) * smooth(0.6, 0.3, t);
      const under = waistAt(p) - p[1];
      const gather = Math.sin(Math.atan2(p[2], p[0]) * 46) * 0.0012 * smooth(0.028, 0.04, under) * smooth(0.13, 0.05, under);
      const band = 0.0015 * smooth(0.034, 0.03, under);
      return add(p, m[i], drape + pull + gather + band);
    });
  }

  // ---- Leash cuff round the right ankle ----
  const cuff = { points: [], weights: [], tris: [] };
  {
    const y0 = bind.footL[1] + 0.035, y1 = y0 + 0.042, SIDES = 28;
    const ring = [...bodyVerts].filter((i) => V[i][0] < 0 && V[i][1] > y0 - 0.02 && V[i][1] < y1 + 0.02);
    const c = ring.reduce((a, i) => add(a, V[i], 1 / ring.length), [0, 0, 0]);
    const shape = [[0, 0.002], [0, 0.007], [0.12, 0.0095], [0.5, 0.0105], [0.88, 0.0095], [1, 0.007], [1, 0.002]];
    for (const [t, out] of shape) {
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, d = [Math.cos(a), 0, Math.sin(a)];
        let r = 0;
        for (const i of ring) { const q = sub(V[i], c); if (Math.abs(q[0] * d[2] - q[2] * d[0]) < 0.014) r = Math.max(r, q[0] * d[0] + q[2] * d[2]); }
        cuff.points.push(add([c[0], mix(y0, y1, t), c[2]], d, r + out));
        cuff.weights.push(new Map([['shinR', 1]]));
      }
    }
    for (let j = 0; j < shape.length - 1; j++) for (let k = 0; k < SIDES; k++) {
      const a = j * SIDES + k, b = j * SIDES + ((k + 1) % SIDES);
      cuff.tris.push({ v: [a, a + SIDES, b], t: [0, 0, 0] }, { v: [b, a + SIDES, b + SIDES], t: [0, 0, 0] });
    }
  }

  // ---- Rash guard: painted on the skin, which is smooth and a little fuller under it ----
  const arm = (i) => { let s = 0; for (const [bone, w] of W[i]) if (/upperArm|elbow|forearm|hand|clavicle/i.test(bone)) s += w; return s; };
  // The arms hang beside the hips: only what belongs to an arm can lie past the end of a sleeve.
  const inside = (i) => Math.min(sleeve(V[i]) + 0.6 * (1 - clamp(arm(i) * 1.5)), neckline(V[i]), V[i][1] - waistAt(V[i]) + 0.13);
  let S = V;
  if (top) {
    S = V.map((p) => [...p]);
    const near = new Map();
    for (const { v } of triangles(bodyFaces)) for (let i = 0; i < 3; i++) { if (!near.has(v[i])) near.set(v[i], new Set()); near.get(v[i]).add(v[(i + 1) % 3]).add(v[(i + 2) % 3]); }
    const under = [...near.keys()].filter((i) => inside(i) > 0 && V[i][1] > waistAt(V[i]) - 0.12);
    for (let n = 0; n < 16; n++) {
      const next = under.map((i) => { const o = [...near.get(i)]; return mix3(S[i], o.reduce((a, j) => add(a, S[j], 1 / o.length), [0, 0, 0]), 0.5 * smooth(0, 0.03, inside(i))); });
      under.forEach((i, m) => (S[i] = next[m]));
    }
    const n = normals(S, triangles(bodyFaces));
    for (const i of under) S[i] = add(S[i], n[i], 0.007 * smooth(-0.002, 0.012, inside(i)));
  }

  // ---- Parts ----
  const clothed = (i) => !/Arm|hand|clavicle|elbow|forearm/.test([...W[i].keys()].join()) && V[i][1] < waistAt(V[i]) - 0.02 && down(V[i]) < 1 - HEM - 0.09;
  const parts = {
    // The kind of skin says how far inside the rash guard it lies; 0.5 is its hem.
    skin: weld(S, base.uvs, triangles(bodyFaces.filter((f) => !f.v.every(clothed))), (i) => W[i], (i) => (guard ? clamp(0.5 + 5 * inside(i)) : 0)),
    cloth: (() => {
      const all = { points: [...hull.points, ...cuff.points], weights: [...hull.weights, ...cuff.weights] }, first = hull.points.length;
      const tris = [...hull.tris, ...cuff.tris.map((t) => ({ v: t.v.map((i) => i + first), t: [0, 0, 0] }))];
      // Kinds: 0 shorts, 1 cuff of the leash.
      const mesh = weld(all.points, [[0, 0]], tris, (i) => all.weights[i], (i) => (i >= first ? 1 : 0));
      // Texture coordinates: distance down the leg and the way round it.
      mesh.uv = mesh.p.map((p) => [clamp((down(p) + 0.25) / 1.1), clamp(0.5 + Math.atan2(p[2] - hipL[2], (Math.abs(p[0]) - hipL[0])) / (2 * Math.PI))]);
      return mesh;
    })(),
  };
  const HEAD = new Map([['head', 1]]);
  const proxy = (file, keep = () => true) => {
    const m = fitProxy(`${source}/${file}`, V);
    return { m, tris: triangles(m.faces).filter((t) => keep(t.t.map((i) => m.uvs[i]))) };
  };
  {
    // The clear cornea of this eye is painted into the empty corner of its texture.
    const { m, tris } = proxy('eyes/high-poly/high-poly.mhclo', (uv) => !uv.every(([u, v]) => u > 0.86 && v < 0.14));
    parts.eyes = weld(m.verts, m.uvs, tris, () => HEAD);
    const hair = proxy(`hair/${cut}/${cut}.mhclo`);
    parts.hair = weld(hair.m.verts, hair.m.uvs, hair.tris, (i) => blend(hair.m.ties[i].v.map((v, k) => [W[v], hair.m.ties[i].w[k]])));
    // Brows on the left, lashes on the right half of one picture.
    const brow = proxy('eyebrows/eyebrow001/eyebrow001.mhclo'), lash = proxy('eyelashes/eyelashes02/eyelashes02.mhclo');
    const a = weld(brow.m.verts, brow.m.uvs, brow.tris, () => HEAD), b = weld(lash.m.verts, lash.m.uvs, lash.tris, () => HEAD);
    a.uv = a.uv.map(([u, v]) => [u / 2, v]); b.uv = b.uv.map(([u, v]) => [0.5 + u / 2, v]);
    parts.lashes = { p: [...a.p, ...b.p], n: [...a.n, ...b.n], uv: [...a.uv, ...b.uv], w: [...a.w, ...b.w], tag: [...a.tag, ...b.tag], index: [...a.index, ...b.index.map((i) => i + a.p.length)] };
  }

  // ---- Soft shading: how much of the sky each vertex sees past the body ----
  const solid = [];
  for (const name of ['skin', 'cloth', 'hair']) {
    const { p, index } = parts[name];
    for (let i = 0; i < index.length; i += 3) solid.push([p[index[i]], p[index[i + 1]], p[index[i + 2]]]);
  }
  function tree(list) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (const p of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    if (list.length <= 6) return { lo, hi, list };
    const size = sub(hi, lo), k = size.indexOf(Math.max(...size));
    list.sort((a, b) => a[0][k] + a[1][k] + a[2][k] - b[0][k] - b[1][k] - b[2][k]);
    const half = list.length >> 1;
    return { lo, hi, a: tree(list.slice(0, half)), b: tree(list.slice(half)) };
  }
  const bvh = tree(solid);
  const REACH = 0.45;
  function blocked(o, d) {
    const stack = [bvh];
    while (stack.length) {
      const n = stack.pop();
      let near = 0, far = REACH;
      for (let k = 0; k < 3 && near <= far; k++) {
        const a = (n.lo[k] - o[k]) / d[k], b = (n.hi[k] - o[k]) / d[k];
        near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
      }
      if (near > far) continue;
      if (!n.list) { stack.push(n.a, n.b); continue; }
      for (const [a, b, c] of n.list) {
        const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h);
        if (Math.abs(det) < 1e-12) continue;
        const s = sub(o, a), u = dot(s, h) / det;
        if (u < 0 || u > 1) continue;
        const q = cross(s, e1), v = dot(d, q) / det;
        if (v < 0 || u + v > 1) continue;
        const t = dot(e2, q) / det;
        if (t > 0 && t < REACH) return true;
      }
    }
    return false;
  }
  const RAYS = Array.from({ length: 40 }, (_, i) => {
    const z = 1 - (2 * (i + 0.5)) / 40, a = i * 2.39996, r = Math.sqrt(1 - z * z);
    return [r * Math.cos(a), z, r * Math.sin(a)];
  });
  function shade(mesh, lift) {
    const seen = new Map();
    mesh.ao = mesh.p.map((p, i) => {
      const key = p.join();
      if (seen.has(key)) return seen.get(key);
      const n = mesh.n[i], o = add(p, n, lift);
      let open = 0, all = 0;
      for (const r of RAYS) { const c = dot(r, n); if (c > 0.05) { all += c; if (!blocked(o, r)) open += c; } }
      seen.set(key, open / all);
      return open / all;
    });
  }
  shade(parts.skin, 0.0025); shade(parts.cloth, 0.004);
  for (const name of ['eyes', 'hair', 'lashes']) parts[name].ao = parts[name].p.map(() => 1);
  return { parts, bind, BONES };
}

/** The arrays of all parts behind a header: length of the header, header (JSON), arrays. */
export function packBody(parts, BONES, say = '') {
  const header = {}, chunks = [];
  let offset = 0;
  for (const [name, m] of Object.entries(parts)) {
    const count = m.p.length;
    const place = new Int16Array(count * 4), facing = new Int8Array(count * 4), uv = new Uint16Array(count * 2), bone = new Uint8Array(count * 4), weight = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) { place[i * 4 + k] = Math.round(m.p[i][k] * 16000); facing[i * 4 + k] = Math.round(m.n[i][k] * 127); }
      place[i * 4 + 3] = Math.round(m.ao[i] * 32767); facing[i * 4 + 3] = Math.round(m.tag[i] * 127);
      uv[i * 2] = Math.round(clamp(m.uv[i][0]) * 65535); uv[i * 2 + 1] = Math.round(clamp(m.uv[i][1]) * 65535);
      const best = [...m.w[i]].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, [, w]) => s + w, 0);
      let left = 255;
      best.forEach(([b, w], k) => { bone[i * 4 + k] = BONES.indexOf(b); weight[i * 4 + k] = Math.min(left, Math.round((w / sum) * 255)); left -= weight[i * 4 + k]; });
      weight[i * 4] += left;
    }
    const index = new Uint16Array(m.index.length + (m.index.length % 2));
    index.set(m.index);
    header[name] = { count, indices: m.index.length, offset };
    const arrays = [place, facing, uv, bone, weight, index];
    if (m.far) {
      const far = new Uint16Array(m.far.length + (m.far.length % 2));
      far.set(m.far);
      arrays.push(far);
      header[name].far = m.far.length;
    }
    for (const a of arrays) { chunks.push(Buffer.from(a.buffer)); offset += a.byteLength; }
    console.log(say, name, count, 'vertices', m.index.length / 3, 'triangles');
  }
  const head = Buffer.from(JSON.stringify(header).padEnd(Math.ceil((JSON.stringify(header).length + 4) / 8) * 8 - 4));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  return Buffer.concat([size, head, ...chunks]);
}

// ---- Weights: MakeHuman's 160 bones to the 25 of the game ----
const RULES = [
  [/^(root|pelvis|spine05|special0)/, { pelvis: 1 }], [/^spine04/, { spine: 0.8, pelvis: 0.2 }], [/^spine03/, { chest: 0.7, spine: 0.3 }],
  [/^(spine0|breast)/, { chest: 1 }], [/^neck01/, { neck: 0.8, chest: 0.2 }], [/^neck02/, { neck: 0.7, head: 0.3 }], [/^neck03/, { head: 0.7, neck: 0.3 }],
  [/^clavicle/, { chest: 0.72, clavicle: 0.28 }], [/^shoulder01/, { clavicle: 0.85, chest: 0.15 }], [/^upperarm01/, { upperArm: 0.8, clavicle: 0.2 }], [/^upperarm02/, { upperArm: 1 }],
  [/^lowerarm01/, { forearm: 1 }], [/^lowerarm02/, { forearm: 0.85, hand: 0.15 }], [/^(wrist|metacarpal|finger)/, { hand: 1 }],
  [/^upperleg01/, { thigh: 0.8, hip: 0.2 }], [/^upperleg02/, { thigh: 1 }], [/^lowerleg/, { shin: 1 }], [/^(foot|toe)/, { foot: 1 }],
  [/./, { head: 1 }],
];
const CENTRAL = new Set(['pelvis', 'spine', 'chest', 'neck', 'head']);
const MIDDLES = ['L', 'R'].flatMap((s) => [['upperArm' + s, 'forearm' + s, 'elbow' + s], ['thigh' + s, 'shin' + s, 'knee' + s], ['pelvis', 'thigh' + s, 'hip' + s], ['chest', 'upperArm' + s, 'clavicle' + s]]);
function gameWeights(from) {
  const w = new Map();
  for (const [bone, amount] of from) {
    const side = bone.endsWith('.L') ? 'L' : 'R';
    const rule = RULES.find(([re]) => re.test(bone))[1];
    for (const [b, share] of Object.entries(rule)) {
      const name = CENTRAL.has(b) ? b : b + side;
      w.set(name, (w.get(name) ?? 0) + amount * share);
    }
  }
  // Where two bones meet, the bone halfway between them takes over: that keeps the volume of the joint.
  for (const [a, b, m] of MIDDLES) {
    const both = Math.min(w.get(a) ?? 0, w.get(b) ?? 0);
    if (both <= 0) continue;
    w.set(a, w.get(a) - both); w.set(b, w.get(b) - both); w.set(m, (w.get(m) ?? 0) + both * 2);
  }
  return w;
}
