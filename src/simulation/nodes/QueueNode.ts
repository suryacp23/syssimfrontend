import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

/** A message queue or a Kafka topic. */
export class QueueNode extends WorkerNode {
  protected next(request: SimRequest): void {
    const consumer = this.outgoingLinks[0];
    if (consumer) consumer.transmit(request);
    else this.finish(request, RequestState.COMPLETED, 'Completed at Queue (no consumers).');
  }
}
