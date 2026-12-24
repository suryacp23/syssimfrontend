import { RequestState } from './RequestState';
import type { SimRequest } from './SimRequest';

/** How long a user stays marked after a failure, in simulated time. */
const FAILED_MS = 600;

export interface UserDot {
  /** The kind of component the user's request is at, or on its way to. Undefined when none is open. */
  type?: string;
  isTravelling?: boolean;
  hasFailed?: boolean;
}

export interface Crowd {
  dots: UserDot[];
  /** Requests open right now, those of users without a dot included. */
  open: number;
  /** The most that were ever open at once. */
  most: number;
  byType: Record<string, number>;
}

type Locate = (request: SimRequest) => { type: string; isTravelling: boolean };

/** Knows which user sent which request. */
export class UserTracker {
  /** The open requests of each user, newest last. */
  private open = new Map<number, SimRequest[]>();
  private failedAt = new Map<number, number>();
  private openCount = 0;
  private most = 0;

  public reset(): void {
    this.open.clear();
    this.failedAt.clear();
    this.openCount = 0;
    this.most = 0;
  }

  public requestStarted(request: SimRequest): void {
    const user = userOf(request);
    const requests = this.open.get(user);
    if (requests) requests.push(request);
    else this.open.set(user, [request]);
    this.openCount += 1;
    this.most = Math.max(this.most, this.openCount);
  }

  public requestEnded(request: SimRequest): void {
    const user = userOf(request);
    const left = this.open.get(user)?.filter((r) => r !== request) ?? [];
    if (left.length > 0) this.open.set(user, left);
    else this.open.delete(user);
    this.openCount -= 1;
    if (request.status === RequestState.FAILED) this.failedAt.set(user, request.completedAt ?? 0);
  }

  public describe(users: number, maxDots: number, now: number, locate: Locate): Crowd {
    const byType: Record<string, number> = {};
    for (const requests of this.open.values()) {
      for (const request of requests) {
        const { type } = locate(request);
        byType[type] = (byType[type] ?? 0) + 1;
      }
    }

    const count = Math.min(users, maxDots);
    const dots = Array.from({ length: count }, (_, i): UserDot => {
      const user = Math.floor((i * users) / count) + 1;
      const hasFailed = now - (this.failedAt.get(user) ?? -Infinity) < FAILED_MS;
      const request = this.open.get(user)?.at(-1);
      return request ? { ...locate(request), hasFailed } : { hasFailed };
    });
    return { dots, open: this.openCount, most: this.most, byType };
  }
}

/** Request ids are `req-<user>-<number>`, see RequestGenerator. */
function userOf(request: SimRequest): number {
  return Number(request.id.split('-')[1]);
}
