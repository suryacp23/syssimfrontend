/**
 * Seeded random numbers (mulberry32), so the same diagram and settings always give the same run
 * and two designs can be compared fairly.
 */
export class Random {
  private state: number;

  constructor(private readonly seed: number = 1) {
    this.state = seed;
  }

  public reset(): void {
    this.state = this.seed;
  }

  /** A number in [0, 1). */
  public next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
