import { BaseNode } from './BaseNode';
import { SimEvent } from '../types/Event';
import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { ThreadPool } from '../scheduler/ThreadPool';
import { SimulationEngine } from '../engine/SimulationEngine';

export class APINode extends BaseNode {
  private threadPool: ThreadPool;
  private processingTime: number;
  private baseWorkers: number;

  constructor(
    nodeId: string,
    engine: SimulationEngine,
    maxWorkers: number = 4,
    processingTime: number = 200
  ) {
    super(nodeId, engine);
    this.baseWorkers = maxWorkers;
    this.threadPool = new ThreadPool(nodeId, engine, maxWorkers);
    this.processingTime = processingTime;
  }

  public override setReplicas(replicas: number): void {
    this.threadPool.setMaxWorkers(this.baseWorkers * Math.max(1, replicas));
  }

  public override getMetrics(): { cpuUtilization: number; queued: number } {
    const active = this.threadPool.getActiveWorkers();
    const max = this.threadPool.getMaxWorkers();
    return {
      cpuUtilization: max > 0 ? (active / max) * 100 : 0,
      queued: this.threadPool.getQueueLength(),
    };
  }

  public receive(event: SimEvent, request: SimRequest): void {
    if (event.type === 'NODE_ARRIVE' || event.type === 'NODE_RECEIVED') {
      this.log(request, 'Arrived at API Server.');
      this.process(request);
    } else if (event.type === 'NODE_COMPLETE' && event.data?.callback) {
      event.data.callback();
    }
  }

  protected process(request: SimRequest): void {
    const started = this.threadPool.submit(request, this.processingTime, (req) => {
      this.complete(req);
    });

    if (started) {
      request.status = RequestState.PROCESSING;
      this.log(request, 'Processing at API Server (api).');
    } else {
      request.status = RequestState.QUEUED;
      this.log(request, 'Queued at API Server (api). Thread pool exhausted.');
    }
  }

  protected complete(request: SimRequest): void {
    this.log(request, `Processed by API Server (+${this.processingTime}ms).`);
    this.recordNodeMetrics(this.processingTime, request);
    this.threadPool.release();
    this.forward(request);
  }

  protected forward(request: SimRequest): void {
    if (this.outgoingLinks.length === 0) {
      this.completeNodeRequest(request, RequestState.COMPLETED, 'Completed at API Server.');
      return;
    }

    const redisEdge = this.outgoingLinks.find(
      (link) => this.engine.getNodeType(link.getTargetNodeId()) === 'redis'
    );
    if (redisEdge) {
      const hit = Math.random() < 0.8;
      this.engine.setCacheDecision(request.id, hit);
      this.log(request, `Checking Cache: Hit probability decided as ${hit ? 'HIT (80%)' : 'MISS (20%)'}.`);
      redisEdge.transmit(request);
      return;
    }

    const targetEdge =
      this.outgoingLinks.find((link) => {
        const type = this.engine.getNodeType(link.getTargetNodeId());
        return type === 'database' || type === 'queue';
      }) ?? this.outgoingLinks[0];

    targetEdge.transmit(request);
  }
}
