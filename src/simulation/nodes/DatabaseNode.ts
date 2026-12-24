import type { SimulationEngine } from '../engine/SimulationEngine';
import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode, type NodeSettings } from './WorkerNode';

/** A query gives up when no connection comes free in this time. */
const CONNECTION_TIMEOUT_MS = 5000;

export class DatabaseNode extends WorkerNode {
  constructor(nodeId: string, engine: SimulationEngine, settings: NodeSettings) {
    super(nodeId, engine, settings, CONNECTION_TIMEOUT_MS);
  }

  protected next(request: SimRequest): void {
    const link = this.outgoingLinks[0];
    if (link) link.transmit(request);
    else this.finish(request, RequestState.COMPLETED, 'Completed at Database.');
  }
}
