import { BaseNode } from './BaseNode';
import { SimEvent } from '../types/Event';
import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { ConnectionPool } from '../database/ConnectionPool';
import { SimulationEngine } from '../engine/SimulationEngine';

export class DatabaseNode extends BaseNode {
  private connectionPool: ConnectionPool;
  private queryTime: number;
  private baseConnections: number;

  constructor(
    nodeId: string,
    engine: SimulationEngine,
    maxConnections: number = 10,
    queryTime: number = 300
  ) {
    super(nodeId, engine);
    this.baseConnections = maxConnections;
    this.connectionPool = new ConnectionPool(nodeId, engine, maxConnections);
    this.queryTime = queryTime;
  }

  public override setReplicas(replicas: number): void {
    this.connectionPool.setMaxConnections(this.baseConnections * Math.max(1, replicas));
  }

  public override getMetrics(): { cpuUtilization: number; queued: number } {
    const active = this.connectionPool.getActiveConnections();
    const max = this.connectionPool.getMaxConnections();
    return {
      cpuUtilization: max > 0 ? (active / max) * 100 : 0,
      queued: this.connectionPool.getQueueLength(),
    };
  }

  public receive(event: SimEvent, request: SimRequest): void {
    if (event.type === 'NODE_ARRIVE' || event.type === 'NODE_RECEIVED') {
      this.log(request, 'Arrived at Database Server.');
      this.process(request);
    } else if (event.type === 'NODE_COMPLETE' && event.data?.callback) {
      event.data.callback();
    }
  }

  protected process(request: SimRequest): void {
    const acquired = this.connectionPool.acquire(request, this.queryTime, (req) => {
      this.complete(req);
    });

    if (acquired) {
      request.status = RequestState.PROCESSING;
      this.log(request, 'Executing query at Database.');
    } else {
      request.status = RequestState.QUEUED;
      this.log(request, 'Waiting for Database Connection. Pool exhausted.');
    }
  }

  protected complete(request: SimRequest): void {
    this.log(request, `Database query completed (+${this.queryTime}ms).`);
    this.recordNodeMetrics(this.queryTime, request);
    this.connectionPool.release();
    this.forward(request);
  }

  protected forward(request: SimRequest): void {
    if (this.outgoingLinks.length === 0) {
      this.completeNodeRequest(
        request,
        RequestState.COMPLETED,
        'Completed at Database. Returning response to client.'
      );
      return;
    }

    this.outgoingLinks[0].transmit(request);
  }
}
