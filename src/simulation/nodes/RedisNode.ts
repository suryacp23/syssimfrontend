import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class RedisNode extends WorkerNode {
  protected next(request: SimRequest): void {
    if (this.isCacheHit(request)) {
      this.finish(request, RequestState.COMPLETED, 'Completed from cache.');
      return;
    }

    // Read-through: the cache is linked to its database. Cache-aside: the caller is linked to
    // both, so on a miss the caller reads the database itself.
    const link =
      this.outgoingLinks[0] ??
      this.engine.getCaller(request)?.findLinkTo('database', 'api', 'queue', 'kafka');
    if (link) link.transmit(request);
    else this.finish(request, RequestState.FAILED, 'Cache miss, and no database is connected.');
  }
}
