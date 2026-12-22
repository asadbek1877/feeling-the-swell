import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../src/core/loop';
import { defaultOcean } from '../../src/ocean/config';
import { WaveField } from '../../src/ocean/waveField';
import { Bot } from '../../src/surfer/bot';
import { defaultSurfer } from '../../src/surfer/config';
import { SurferController } from '../../src/surfer/controller';
import { ACROSS, Wake } from '../../src/surfer/wake';
import { createSkyUniforms } from '../../src/world/sky';

describe('wake', () => {
  it('never draws a strip across a jump or a new start', () => {
    const field = new WaveField(defaultOcean());
    const surfer = new SurferController(field, defaultSurfer(), 60);
    const bot = new Bot();
    const wake = new Wake(new THREE.Texture(), createSkyUniforms());
    const p = wake.mesh.geometry.attributes.position, info = wake.mesh.geometry.attributes.aInfo;
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    let t = 60, longest = 0, drawn = 0;
    for (let i = 1; i < 60 / FIXED_DT; i++) {
      t += FIXED_DT;
      surfer.step(bot.input(surfer), t, FIXED_DT);
      for (const e of surfer.events.splice(0)) if (e.type === 'spawn') wake.clear();
      wake.record(surfer, t);
      if (i % 24) continue;
      wake.update(field, t, surfer.x, 1);
      for (let k = 0; k < p.count - ACROSS; k++) {
        if (info.getZ(k) + info.getZ(k + ACROSS) <= 0) continue;
        drawn++;
        longest = Math.max(longest, a.fromBufferAttribute(p, k).distanceTo(b.fromBufferAttribute(p, k + ACROSS)));
      }
    }
    expect(drawn).toBeGreaterThan(1000);
    // Points are 0.04 s apart; the crest of a throwing lip stretches the water a lot.
    expect(longest).toBeLessThan(9);
  });
});
