import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class RedisNode extends WorkerNode {
  protected next(request: SimRequest): void {
    if (this.isCacheHit(request)) {
      this.engine.skipDatabaseCalls(request);
      this.finish(request, RequestState.COMPLETED, 'Answered from the cache.');
      return;
    }

    // Read-through: the cache is linked to its database, and reads it for the caller.
    if (this.outgoingLinks.length > 0) {
      if (this.findLinkTo('database')) this.engine.skipDatabaseCalls(request);
      this.callAll(request, '');
      return;
    }
    // Cache-aside: the caller is linked to both, and goes on to the database itself.
    if (this.engine.hasCallsLeft(request)) {
      this.finish(request, RequestState.COMPLETED, 'Not in the cache.');
      return;
    }
    const link = this.engine.getCaller(request)?.findLinkTo('database', 'api', 'queue', 'kafka');
    if (link) link.transmit(request);
    else this.finish(request, RequestState.FAILED, 'Cache miss, and no database is connected.');
  }
}
