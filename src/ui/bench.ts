/** ?bench=1 flies the 70 s tour once and shows the frame-time figures at the end. */
export class Bench {
  private readonly raf: number[] = [];
  private readonly gpu: number[] = [];
  private skip = 90;

  add(rafMs: number, gpuMs: number): void {
    if (this.skip-- > 0) return;
    this.raf.push(rafMs);
    if (gpuMs > 0) this.gpu.push(gpuMs);
  }

  static stats(a: ReadonlyArray<number>): { avg: number; p99: number; max: number } {
    if (!a.length) return { avg: 0, p99: 0, max: 0 };
    const s = [...a].sort((x, y) => x - y);
    return { avg: s.reduce((x, y) => x + y, 0) / s.length, p99: s[Math.min(s.length - 1, Math.floor(s.length * 0.99))], max: s[s.length - 1] };
  }

  report(info: string): { raf: ReturnType<typeof Bench.stats>; gpu: ReturnType<typeof Bench.stats>; frames: number } {
    const r = { raf: Bench.stats(this.raf), gpu: Bench.stats(this.gpu), frames: this.raf.length };
    const box = document.createElement('pre');
    box.className = 'bench-card glass-panel mono';
    const f = (q: { avg: number; p99: number; max: number }): string => `avg ${q.avg.toFixed(2)}  p99 ${q.p99.toFixed(2)}  max ${q.max.toFixed(2)} ms`;
    box.textContent = `${info}\nframes ${r.frames}\nframe  ${f(r.raf)}\nGPU    ${this.gpu.length ? f(r.gpu) : 'timer not available in this browser'}`;
    document.body.appendChild(box);
    return r;
  }
}
