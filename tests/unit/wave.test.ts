import { describe, expect, it } from 'vitest';
import { heroWave, xAtBreak } from '../../src/camera/debugCameras';
import { createRandom } from '../../src/core/random';
import { defaultOcean } from '../../src/ocean/config';
import { blockRows } from '../../src/ocean/oceanMesh';
import { buildProfileNet, evalProfile } from '../../src/ocean/profile';
import { WaveField } from '../../src/ocean/waveField';

const flat = () => {
  const c = defaultOcean();
  c.rippleScale = 0;
  return new WaveField(c);
};

const net = buildProfileNet();
const at = (xi: number, d: number) => {
  const o: [number, number] = [0, 0];
  evalProfile(net, xi, d, o);
  return { z: xi + o[0], y: o[1] };
};
const curve = (d: number) => Array.from({ length: 901 }, (_, i) => at(-5.5 + i * 0.01, d));

describe('wave profile', () => {
  it('leaves the sea untouched away from the wave', () => {
    for (const d of [12, 1, -2, -9]) for (const xi of [-7, -6.1, 4, 6]) expect(at(xi, d)).toEqual({ z: xi, y: 0 });
  });

  it('is a plain hill before the break and overhangs in the barrel', () => {
    const overhang = (d: number) => {
      const c = curve(d);
      let worst = 0;
      for (let i = 1; i < c.length; i++) worst = Math.min(worst, c[i].z - c[i - 1].z);
      return worst < 0;
    };
    expect(overhang(10)).toBe(false);
    expect(overhang(-2)).toBe(true);
    expect(overhang(-12)).toBe(false);
  });

  it('never crosses itself, so water stays in one piece', () => {
    for (let d = 12; d > -15; d -= 0.5) {
      const c = curve(d).filter((_, i) => i % 6 === 0);
      for (let i = 0; i < c.length - 1; i++) {
        for (let j = i + 2; j < c.length - 1; j++) {
          expect(crosses(c[i], c[i + 1], c[j], c[j + 1]), `d=${d} segments ${i}/${j}`).toBe(false);
        }
      }
    }
  });
});

type Pt = { z: number; y: number };
function crosses(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.z - p.z) * (r.y - p.y) - (q.y - p.y) * (r.z - p.z);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

describe('WaveField', () => {
  it('is finite with unit normals everywhere', () => {
    const f = new WaveField(defaultOcean());
    const rnd = createRandom(1);
    for (let i = 0; i < 4000; i++) {
      const s = f.sample((rnd() - 0.5) * 5000, (rnd() - 0.5) * 900, rnd() * 2000);
      const n = s.normal;
      for (const v of [s.position.y, s.position.z, s.velocity.y, s.velocity.z]) expect(Number.isFinite(v)).toBe(true);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 6);
    }
  });

  it('is continuous across wave blocks and along the crest', () => {
    const f = flat();
    for (const t of [40, 63.7, 250]) {
      for (const x of [0, 133, 555]) {
        let prev = f.sample(x, -300, t).position;
        for (let q = -299.9; q < 300; q += 0.1) {
          const p = f.sample(x, q, t).position;
          expect(Math.hypot(p.y - prev.y, p.z - prev.z)).toBeLessThan(0.75);
          prev = p;
        }
      }
      const q = -40;
      let prev = f.sample(0, q, t).position;
      for (let x = 0.1; x < 1500; x += 0.1) {
        const p = f.sample(x, q, t).position;
        expect(Math.hypot(p.y - prev.y, p.z - prev.z)).toBeLessThan(0.25);
        prev = p;
      }
    }
  });

  it('points normals up on flat water and out of the face', () => {
    const f = flat();
    const t = 60;
    const k = heroWave(f, t);
    const x = xAtBreak(f, k, t, 3.6);
    const trough = f.sample(x, f.restZ(x, k, 3.4, t), t).normal;
    const face = f.sample(x, f.restZ(x, k, 0.9, t), t).normal;
    expect(trough.y).toBeGreaterThan(0.95);
    expect(face.z).toBeGreaterThan(0.6);
  });

  it('peels along the crest at the configured speed', () => {
    const f = flat();
    const w0 = f.wave(0, 0), w1 = f.wave(0, 1);
    expect(w1.front - w0.front).toBeCloseTo(f.config.peelSpeed, 6);
    expect(w1.z - w0.z).toBeCloseTo(f.config.waveSpeed, 6);
  });

  it('gives the intended wave height at the hero section', () => {
    const f = flat();
    const t = 60;
    const k = heroWave(f, t);
    const x = xAtBreak(f, k, t, 2);
    let low = 99, high = -99;
    for (let xi = -5; xi < 3.4; xi += 0.02) {
      const y = f.sample(x, f.restZ(x, k, xi, t), t).position.y;
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    expect(high - low).toBeGreaterThan(6);
    expect(high - low).toBeLessThan(11);
  });
});

describe('ocean mesh rows', () => {
  it('rise steadily and cover exactly one spacing', () => {
    const rows = blockRows(120, 8, 1);
    for (let i = 1; i < rows.length; i++) expect(rows[i]).toBeGreaterThan(rows[i - 1]);
    expect(rows[rows.length - 1] - rows[0]).toBeCloseTo(120, 6);
  });
});
