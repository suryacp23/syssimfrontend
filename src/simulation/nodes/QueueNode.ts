import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

const STORED = 'Stored. No consumer is connected.';

/** A message queue hands each message to one of its consumers. A Kafka topic hands it to all of them. */
export class QueueNode extends WorkerNode {
  protected next(request: SimRequest): void {
    if (this.settings.type === 'kafka') {
      this.callAll(request, STORED);
      return;
    }
    const consumer = this.takeTurn();
    if (consumer) consumer.transmit(request);
    else this.finish(request, RequestState.COMPLETED, STORED);
  }
}
