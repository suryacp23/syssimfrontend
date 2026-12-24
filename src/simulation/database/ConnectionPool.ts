import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { SimulationEngine } from '../engine/SimulationEngine';

interface QueuedQuery {
  request: SimRequest;
  queryLatency: number;
  onComplete: (req: SimRequest) => void;
}

export class ConnectionPool {
  private nodeId: string;
  private maxConnections: number;
  private engine: SimulationEngine;

  private activeConnections = 0;
  private queue: QueuedQuery[] = [];
  private connectionTimeoutMs = 5000;

  constructor(nodeId: string, engine: SimulationEngine, maxConnections: number = 10) {
    this.nodeId = nodeId;
    this.engine = engine;
    this.maxConnections = maxConnections;
  }

  public setMaxConnections(connections: number): void {
    this.maxConnections = Math.max(1, connections);
    this.drainQueue();
  }

  public getActiveConnections(): number {
    return this.activeConnections;
  }

  public getMaxConnections(): number {
    return this.maxConnections;
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public acquire(
    request: SimRequest,
    queryLatency: number,
    onComplete: (req: SimRequest) => void
  ): boolean {
    if (this.activeConnections < this.maxConnections) {
      this.activeConnections++;
      this.scheduleCompletion(request, queryLatency, onComplete);
      return true;
    }

    this.queue.push({ request, queryLatency, onComplete });

    const timeoutTime = this.engine.getVirtualTime() + this.connectionTimeoutMs;
    this.engine.scheduleEvent({
      id: `evt-db-timeout-${request.id}-${this.nodeId}`,
      time: timeoutTime,
      type: 'REQUEST_FAILED',
      requestId: request.id,
      nodeId: this.nodeId,
      data: { reason: 'Database Connection Pool Timeout' },
    });
    return false;
  }

  public release(): void {
    this.activeConnections = Math.max(0, this.activeConnections - 1);
    this.drainQueue();
  }

  private drainQueue(): void {
    while (this.activeConnections < this.maxConnections && this.queue.length > 0) {
      const nextQuery = this.queue.shift()!;
      if (
        nextQuery.request.status === RequestState.FAILED ||
        nextQuery.request.status === RequestState.COMPLETED
      ) {
        continue;
      }
      this.activeConnections++;
      this.scheduleCompletion(nextQuery.request, nextQuery.queryLatency, nextQuery.onComplete);
    }
  }

  private scheduleCompletion(
    request: SimRequest,
    queryLatency: number,
    onComplete: (req: SimRequest) => void
  ): void {
    const completeTime = this.engine.getVirtualTime() + queryLatency;
    this.engine.scheduleEvent({
      id: `evt-db-complete-${request.id}-${this.nodeId}-${completeTime}`,
      time: completeTime,
      type: 'NODE_COMPLETE',
      requestId: request.id,
      nodeId: this.nodeId,
      data: { callback: () => onComplete(request) },
    });
  }
}
