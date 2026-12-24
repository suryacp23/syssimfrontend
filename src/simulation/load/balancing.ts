import type { LoadBalancerAlgo } from '@/store/scalingStore';

export interface BalancerTarget {
  id: string;
  /** Requests at the target or on their way to it. */
  load: number;
  /** Relative capacity, from instance size and replicas. */
  weight: number;
}

/** Picks a target for each request. It remembers whose turn is next, so use one per load balancer. */
export class Balancer {
  private turn = 0;
  private credit = new Map<string, number>();

  public pick<T extends BalancerTarget>(
    algo: LoadBalancerAlgo,
    targets: T[],
    random: () => number
  ): T | null {
    if (targets.length === 0) return null;
    switch (algo) {
      case 'leastConnections':
        return targets.reduce((best, t) => (t.load < best.load ? t : best));
      case 'random':
        return targets[Math.floor(random() * targets.length)];
      case 'weightedRoundRobin':
        return this.pickWeighted(targets);
      default:
        return targets[this.turn++ % targets.length];
    }
  }

  /**
   * Smooth weighted round-robin, as nginx does it: every target earns its weight each turn, and
   * the richest is picked and pays back the total. Weights 2:1 give A B A, not A A B.
   */
  private pickWeighted<T extends BalancerTarget>(targets: T[]): T {
    const creditOf = (t: T) => this.credit.get(t.id) ?? 0;
    for (const t of targets) this.credit.set(t.id, creditOf(t) + t.weight);
    const best = targets.reduce((a, b) => (creditOf(b) > creditOf(a) ? b : a));
    this.credit.set(best.id, creditOf(best) - targets.reduce((sum, t) => sum + t.weight, 0));
    return best;
  }
}
