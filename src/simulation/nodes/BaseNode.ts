import type { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import type { SimulationEngine } from '../engine/SimulationEngine';
import type { NetworkLink } from '../network/NetworkLink';

export abstract class BaseNode {
  protected outgoingLinks: NetworkLink[] = [];

  constructor(
    protected readonly nodeId: string,
    protected readonly engine: SimulationEngine
  ) {}

  public getNodeId(): string {
    return this.nodeId;
  }

  public addOutgoingLink(link: NetworkLink): void {
    this.outgoingLinks.push(link);
  }

  /** The first link to one of `types`, trying the types in the order given. */
  public findLinkTo(...types: string[]): NetworkLink | undefined {
    for (const type of types) {
      const link = this.outgoingLinks.find(
        (l) => this.engine.getNodeType(l.getTargetNodeId()) === type
      );
      if (link) return link;
    }
    return undefined;
  }

  /** A request has arrived and the node is up. */
  public abstract receive(request: SimRequest): void;

  /** The request failed while it was here: free whatever it was holding. */
  public abstract cancel(request: SimRequest): void;

  public isWaiting(_request: SimRequest): boolean {
    void _request;
    return false;
  }

  public setReplicas(_replicas: number): void {
    void _replicas;
  }

  public getMetrics(): { cpuUtilization: number; queued: number } {
    return { cpuUtilization: 0, queued: 0 };
  }

  /** What only this kind of component can tell about itself. */
  public getDetails(): { workers: number; hitRate?: number; lastTargetId?: string } {
    return { workers: 0 };
  }

  protected log(request: SimRequest, message: string): void {
    this.engine.log(request, this.nodeId, message);
  }

  protected finish(request: SimRequest, status: RequestState, message: string): void {
    this.engine.completeRequest(request, status, message, this.nodeId);
  }

  protected name(): string {
    return this.engine.getNodeName(this.nodeId);
  }
}
