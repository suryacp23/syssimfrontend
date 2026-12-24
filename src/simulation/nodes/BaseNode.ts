import { SimEvent } from '../types/Event';
import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { SimulationEngine } from '../engine/SimulationEngine';
import { NetworkLink } from '../network/NetworkLink';
import { MetricsAggregator } from '@/metrics/aggregator/MetricsAggregator';

export abstract class BaseNode {
  protected nodeId: string;
  protected engine: SimulationEngine;
  protected outgoingLinks: NetworkLink[] = [];
  protected queue: SimRequest[] = [];

  constructor(nodeId: string, engine: SimulationEngine) {
    this.nodeId = nodeId;
    this.engine = engine;
  }

  public getNodeId(): string {
    return this.nodeId;
  }

  public addOutgoingLink(link: NetworkLink): void {
    this.outgoingLinks.push(link);
  }

  public getOutgoingLinks(): readonly NetworkLink[] {
    return this.outgoingLinks;
  }

  public setReplicas(_replicas: number): void {
    void _replicas;
  }

  public getMetrics(): { cpuUtilization: number; queued: number } {
    return { cpuUtilization: 0, queued: this.queue.length };
  }

  protected log(request: SimRequest, message: string): void {
    this.engine.log(request, this.nodeId, message);
  }

  protected completeNodeRequest(request: SimRequest, status: RequestState, message: string): void {
    this.engine.completeRequest(request, status, message, this.nodeId);
  }

  protected recordNodeMetrics(latency: number, request?: SimRequest): void {
    MetricsAggregator.addEvent({
      type: 'NodeVisited',
      nodeId: this.nodeId,
      nodeName: this.engine.getNodeName(this.nodeId),
      nodeType: this.engine.getNodeType(this.nodeId),
      latency,
      timestamp: this.engine.getVirtualTime(),
    });
    if (request) {
      this.engine.leaveNode(request, this.nodeId);
    } else {
      this.engine.leaveNodeById(this.nodeId);
    }
  }

  public abstract receive(event: SimEvent, request: SimRequest): void;
  protected abstract process(request: SimRequest): void;
  protected abstract complete(request: SimRequest): void;
  protected abstract forward(request: SimRequest): void;
}
