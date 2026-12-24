export interface LatencyStats {
  average: number;
  minimum: number;
  maximum: number;
  median: number;
  p95: number;
  p99: number;
}

/**
 * Latency statistics over a whole run. It counts how often each whole millisecond occurs, so the
 * cost of a summary depends on how many different latencies there are, not on how many requests.
 * Sorting every latency again on each refresh froze the page on big runs.
 */
export class LatencyCalculator {
  private counts = new Map<number, number>();
  private total = 0;
  private sum = 0;

  public record(latency: number): void {
    const ms = Math.round(latency);
    this.counts.set(ms, (this.counts.get(ms) ?? 0) + 1);
    this.total += 1;
    this.sum += ms;
  }

  public summary(): LatencyStats {
    if (this.total === 0) {
      return { average: 0, minimum: 0, maximum: 0, median: 0, p95: 0, p99: 0 };
    }
    const values = [...this.counts.keys()].sort((a, b) => a - b);

    const percentile = (p: number): number => {
      const rank = Math.ceil((p / 100) * this.total);
      let seen = 0;
      for (const value of values) {
        seen += this.counts.get(value)!;
        if (seen >= rank) return value;
      }
      return values[values.length - 1];
    };

    return {
      average: Math.round(this.sum / this.total),
      minimum: values[0],
      maximum: values[values.length - 1],
      median: percentile(50),
      p95: percentile(95),
      p99: percentile(99),
    };
  }

  public static calculate(latencies: number[]): LatencyStats {
    const calculator = new LatencyCalculator();
    latencies.forEach((latency) => calculator.record(latency));
    return calculator.summary();
  }
}
