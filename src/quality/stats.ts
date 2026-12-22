/** Frame-time history with an on-screen graph. */
export class Stats {
  private readonly samples = new Float32Array(240);
  private cursor = 0;
  private filled = 0;
  private lastText = 0;
  gpuMs = 0;
  private readonly root = document.createElement('div');
  private readonly text = document.createElement('div');
  private readonly graph = document.createElement('canvas');

  constructor(visible: boolean) {
    this.root.id = 'stats';
    this.root.hidden = !visible;
    this.graph.width = 240;
    this.graph.height = 40;
    this.root.append(this.text, this.graph);
    document.body.append(this.root);
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  push(frameMs: number, extra: string): void {
    this.samples[this.cursor] = frameMs;
    this.cursor = (this.cursor + 1) % this.samples.length;
    this.filled = Math.min(this.filled + 1, this.samples.length);
    const now = performance.now();
    if (this.root.hidden || now - this.lastText < 250) return;
    this.lastText = now;
    const s = this.summary();
    const gpu = this.gpuMs > 0 ? ` · GPU ${this.gpuMs.toFixed(1)} ms` : '';
    this.text.textContent = `${s.fps.toFixed(0)} FPS · 1% low ${s.low.toFixed(0)}${gpu} · ${extra}`;
    this.draw();
  }

  summary(): { fps: number; low: number; averageMs: number; gpuMs: number } {
    const list = Array.from(this.samples.subarray(0, this.filled)).sort((a, b) => a - b);
    if (!list.length) return { fps: 0, low: 0, averageMs: 0, gpuMs: 0 };
    const average = list.reduce((a, b) => a + b, 0) / list.length;
    const worst = list[Math.min(list.length - 1, Math.floor(list.length * 0.99))];
    return { fps: 1000 / average, low: 1000 / worst, averageMs: average, gpuMs: this.gpuMs };
  }

  private draw(): void {
    const g = this.graph.getContext('2d')!;
    g.clearRect(0, 0, 240, 40);
    for (let i = 0; i < this.filled; i++) {
      const ms = this.samples[(this.cursor - this.filled + i + 480) % 240];
      g.fillStyle = ms < 17.5 ? '#6fdc8c' : ms < 34 ? '#ffd166' : '#ff6b6b';
      const h = Math.min(40, ms);
      g.fillRect(i, 40 - h, 1, h);
    }
  }
}

/** Measures GPU time of a frame where the browser allows it. */
export class GpuTimer {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private pending: WebGLQuery | null = null;
  private active = false;
  ms = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  begin(): void {
    if (!this.ext || this.pending) return;
    this.pending = this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.pending!);
    this.active = true;
  }

  end(): void {
    if (!this.ext || !this.pending) return;
    if (this.active) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.active = false;
      return;
    }
    if (!this.gl.getQueryParameter(this.pending, this.gl.QUERY_RESULT_AVAILABLE)) return;
    if (!this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      const ms = this.gl.getQueryParameter(this.pending, this.gl.QUERY_RESULT) / 1e6;
      this.ms = this.ms ? this.ms * 0.9 + ms * 0.1 : ms;
    }
    this.gl.deleteQuery(this.pending);
    this.pending = null;
  }
}
