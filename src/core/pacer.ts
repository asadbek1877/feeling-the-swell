/** Pictures that may wait for the graphics card at the same time. */
const MOST = 6;
/** After this many milliseconds a picture is drawn in any case. */
const PATIENCE = 50;
/** Longer pauses are real ones: a hidden tab, a stop. */
const STALL = 60;
const SHARE = 0.05;

/**
 * Keeps the queue of pictures short and their times even. A browser without
 * vertical sync lets a dozen of them pile up and then stands still until all are
 * drawn: that is felt as stutter, and the board answers late.
 */
export class Pacer {
  private readonly queue: WebGLSync[] = [];
  private since = 0;
  private usual = 8;
  /** Time that has passed but was not handed out yet. */
  private debt = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Whether the card is ready for another picture at the time `now`. */
  ready(now: number): boolean {
    const { gl, queue } = this;
    while (queue.length && gl.getSyncParameter(queue[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(queue.shift()!);
    if (queue.length < MOST || now - this.since > PATIENCE) {
      this.since = now;
      return true;
    }
    return false;
  }

  /** Call when everything of a picture has been handed over. */
  sent(): void {
    const { gl, queue } = this, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) queue.push(sync);
    // Never signalled, for example after the card was lost.
    if (queue.length > 2 * MOST) gl.deleteSync(queue.shift()!);
    gl.flush();
  }

  /**
   * Milliseconds to move the game on. The card shows the waiting pictures at an
   * even pace, however unevenly they were made, so the world has to move evenly
   * too. In the long run the sum is the time that has really passed.
   */
  even(elapsed: number): number {
    if (elapsed > STALL) {
      this.debt = 0;
      return elapsed;
    }
    this.usual += (elapsed - this.usual) * SHARE;
    this.debt += elapsed - this.usual;
    const paid = Math.max(this.debt * SHARE, -this.usual);
    this.debt -= paid;
    return this.usual + paid;
  }
}
