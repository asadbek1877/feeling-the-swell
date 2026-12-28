/** Endless noise: white, or brown (much more bass) for rumble. */
export function createNoise(ctx: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds), fade = Math.floor(ctx.sampleRate * 0.5);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const raw = new Float32Array(n + fade);
    let last = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      last = brown ? (last + 0.02 * w) / 1.02 : 0;
      raw[i] = brown ? last * 3.5 : w * 0.5;
    }
    // Cross-fade the end into the start so the loop has no click.
    const out = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const k = Math.min(1, i / fade);
      out[i] = i < fade ? raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k) : raw[i];
    }
  }
  return buffer;
}

/** Echo of a small, wet room. */
export function createImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const out = buffer.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.35;
      out[i] = low * Math.exp((-5 * i) / n);
    }
  }
  return buffer;
}
