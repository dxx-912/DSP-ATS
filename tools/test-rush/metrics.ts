// How long every bot request took, for the report.
export type Sample = { label: string; ms: number; at: number; ok: boolean };

export class Metrics {
  samples: Sample[] = [];
  add(label: string, ms: number, ok: boolean) {
    this.samples.push({ label, ms, at: Date.now(), ok });
  }
  async time<T>(label: string, fn: () => Promise<T>, ok: (v: T) => boolean = () => true): Promise<T> {
    const t = performance.now();
    try {
      const v = await fn();
      this.add(label, performance.now() - t, ok(v));
      return v;
    } catch (e) {
      this.add(label, performance.now() - t, false);
      throw e;
    }
  }
}

export const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0);

export function summarize(samples: Sample[]) {
  const by = new Map<string, number[]>();
  for (const s of samples) by.set(s.label, [...(by.get(s.label) ?? []), s.ms]);
  return [...by]
    .map(([label, ms]) => {
      const sorted = ms.sort((a, b) => a - b);
      return { label, count: sorted.length, p50: pct(sorted, 50), p95: pct(sorted, 95), max: sorted[sorted.length - 1] };
    })
    .sort((a, b) => b.p95 - a.p95);
}

// The busiest 10 seconds of the run, by requests started.
export function peakWindow(samples: Sample[], windowMs = 10_000) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a.at - b.at);
  let best = { from: sorted[0].at, count: 0 };
  let j = 0;
  for (let i = 0; i < sorted.length; i++) {
    while (sorted[i].at - sorted[j].at > windowMs) j++;
    if (i - j + 1 > best.count) best = { from: sorted[j].at, count: i - j + 1 };
  }
  const inPeak = sorted.filter((s) => s.at >= best.from && s.at <= best.from + windowMs);
  return { from: best.from, count: best.count, perSecond: best.count / (windowMs / 1000), rows: summarize(inPeak) };
}
