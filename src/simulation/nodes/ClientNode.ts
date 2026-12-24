import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { BaseNode } from './BaseNode';

/** Where every try of a request starts. */
export class ClientNode extends BaseNode {
  public receive(request: SimRequest): void {
    this.log(request, request.retryCount > 0 ? `Sending again (retry ${request.retryCount}).` : 'Request sent.');
    this.engine.startTimeout(request);
    this.engine.nodeFinished(request, this.nodeId, 0);

    const link = this.outgoingLinks[0];
    if (link) link.transmit(request);
    else this.finish(request, RequestState.COMPLETED, 'Completed at Client (no outgoing links).');
  }

  public cancel(): void {
    // The client holds nothing.
  }
}
