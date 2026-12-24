import type { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import type { SimulationEngine } from '../engine/SimulationEngine';
import { failureEngineInstance } from '../failure/FailureEngine';

export class NetworkLink {
  constructor(
    private readonly linkId: string,
    private readonly sourceNodeId: string,
    private readonly targetNodeId: string,
    private readonly engine: SimulationEngine,
    private readonly latencyMs: number
  ) {}

  public getTargetNodeId(): string {
    return this.targetNodeId;
  }

  public transmit(request: SimRequest): void {
    if (failureEngineInstance.isPacketLost(this.engine.random())) {
      this.engine.failRequest(request, 'packetLoss', 'Packet lost on the network.', this.sourceNodeId);
      return;
    }

    request.status = RequestState.NETWORK;
    request.nextNode = this.targetNodeId;
    const arrivalTime =
      this.engine.getVirtualTime() + this.latencyMs + failureEngineInstance.getAddedLatency();

    this.engine.enterTransit(request, this.targetNodeId);
    this.engine.startEdgeAnimation(this.linkId, request, arrivalTime);
    this.engine.scheduleEvent({
      id: `evt-arrive-${request.id}-${this.targetNodeId}-${arrivalTime}`,
      time: arrivalTime,
      type: 'NODE_ARRIVE',
      requestId: request.id,
      nodeId: this.targetNodeId,
    });
  }
}
