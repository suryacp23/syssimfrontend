import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class APINode extends WorkerNode {
  protected next(request: SimRequest): void {
    const link =
      this.findLinkTo('redis', 'database', 'queue', 'kafka') ?? this.outgoingLinks[0];
    if (link) link.transmit(request);
    else this.finish(request, RequestState.COMPLETED, 'Completed at API Server.');
  }
}
