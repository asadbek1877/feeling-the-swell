// Reads the CC0 assets of MakeHuman (base mesh, targets, weights, fitted clothes).
// Only the data is used; see CREDITS.md for sources and licence.
import { readFileSync } from 'node:fs';

/** Wavefront OBJ as polygons: verts [x,y,z][], uvs [u,v][], faces { group, v: [], t: [] }[] */
export function readObj(file) {
  const verts = [], uvs = [], faces = [];
  let group = '';
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') verts.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vt') uvs.push(p.slice(1, 3).map(Number));
    else if (p[0] === 'g') group = p[1];
    else if (p[0] === 'f') {
      const c = p.slice(1).map((s) => s.split('/').map((n) => Number(n) - 1));
      faces.push({ group, v: c.map((a) => a[0]), t: c.map((a) => a[1] ?? -1) });
    }
  }
  return { verts, uvs, faces };
}

/** Moves the vertices by a morph target. */
export function applyTarget(verts, file, amount) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    if (!verts[i]) continue;
    verts[i][0] += x * amount; verts[i][1] += y * amount; verts[i][2] += z * amount;
  }
}

/** Fits a proxy (hair, eyes, brows) to the morphed base mesh. Returns its mesh and, per vertex, the base vertices it hangs on. */
export function fitProxy(file, base) {
  const scale = [1, 1, 1], ties = [];
  let reading = false;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    const p = line.split(/\s+/);
    const axis = { x_scale: 0, y_scale: 1, z_scale: 2 }[p[0]];
    if (axis !== undefined) scale[axis] = Math.abs(base[+p[1]][axis] - base[+p[2]][axis]) / +p[3];
    else if (p[0] === 'verts') reading = true;
    else if (reading) {
      // The name of the material may stand between the word and the list.
      if (!/^-?\d/.test(line)) { if (line && ties.length) reading = false; continue; }
      const n = p.map(Number);
      ties.push(n.length === 1 ? { v: [n[0], n[0], n[0]], w: [1, 0, 0], d: [0, 0, 0] } : { v: n.slice(0, 3), w: n.slice(3, 6), d: n.slice(6, 9) });
    }
  }
  const mesh = readObj(file.replace(/mhclo$/, 'obj'));
  mesh.verts = ties.map(({ v, w, d }) => [0, 1, 2].map((k) => base[v[0]][k] * w[0] + base[v[1]][k] * w[1] + base[v[2]][k] * w[2] + d[k] * scale[k]));
  return { ...mesh, ties };
}

/** Bone weights per vertex: Map<bone, weight>[] */
export function readWeights(file, count) {
  const out = Array.from({ length: count }, () => new Map());
  for (const [bone, list] of Object.entries(JSON.parse(readFileSync(file, 'utf8')).weights)) {
    for (const [v, w] of list) if (out[v]) out[v].set(bone, w);
  }
  return out;
}

/** Centre of the little cube that marks a joint. */
export function joint(mesh, name) {
  const ids = new Set(mesh.faces.filter((f) => f.group === `joint-${name}`).flatMap((f) => f.v));
  const c = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) c[k] += mesh.verts[i][k] / ids.size;
  return c;
}
