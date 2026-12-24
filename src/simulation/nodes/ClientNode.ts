import type { SimRequest } from '../request/SimRequest';
import { BaseNode } from './BaseNode';

/** Where every try of a request starts. */
export class ClientNode extends BaseNode {
  public receive(request: SimRequest): void {
    this.log(request, request.retryCount > 0 ? `Sending again (retry ${request.retryCount}).` : 'Request sent.');
    this.engine.startTimeout(request);
    this.engine.nodeFinished(request, this.nodeId, 0);

    this.callAll(request, 'Answered. Nothing is connected to the client.');
  }

  public cancel(): void {
    // The client holds nothing.
  }
}
