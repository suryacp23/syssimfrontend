import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class CDNNode extends WorkerNode {
  protected next(request: SimRequest): void {
    if (this.isCacheHit(request)) {
      this.finish(request, RequestState.COMPLETED, 'Served from CDN.');
      return;
    }
    const origin = this.outgoingLinks[0];
    if (origin) origin.transmit(request);
    else this.finish(request, RequestState.FAILED, 'CDN miss, and no origin is connected.');
  }
}
