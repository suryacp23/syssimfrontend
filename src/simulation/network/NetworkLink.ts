import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { SimulationEngine } from '../engine/SimulationEngine';
import { failureEngineInstance } from '../failure/FailureEngine';

export class NetworkLink {
  private linkId: string;
  private sourceNodeId: string;
  private targetNodeId: string;
  private engine: SimulationEngine;

  private travelLatencyMs = 400;
  private packetLossProbability = 0;

  constructor(
    linkId: string,
    sourceNodeId: string,
    targetNodeId: string,
    engine: SimulationEngine
  ) {
    this.linkId = linkId;
    this.sourceNodeId = sourceNodeId;
    this.targetNodeId = targetNodeId;
    this.engine = engine;
  }

  public getSourceNodeId(): string {
    return this.sourceNodeId;
  }

  public getTargetNodeId(): string {
    return this.targetNodeId;
  }

  public transmit(request: SimRequest): void {
    if (Math.random() < this.packetLossProbability || failureEngineInstance.checkPacketLoss()) {
      this.engine.handleRequestFailure(
        request,
        `Packet lost in transit on link ${this.linkId}`,
        this.sourceNodeId
      );
      return;
    }

    request.status = RequestState.NETWORK;
    request.currentNode = null;
    request.nextNode = this.targetNodeId;
    const travelTime = this.travelLatencyMs + failureEngineInstance.getAddedLatency();
    const arrivalTime = this.engine.getVirtualTime() + travelTime;

    this.engine.startEdgeAnimation(this.linkId, request.id, arrivalTime);

    this.engine.scheduleEvent({
      id: `evt-arrive-${request.id}-${this.targetNodeId}-${arrivalTime}`,
      time: arrivalTime,
      type: 'NODE_ARRIVE',
      requestId: request.id,
      nodeId: this.targetNodeId,
    });
  }
}
