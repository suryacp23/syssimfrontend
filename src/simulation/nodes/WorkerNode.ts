import type { InstanceSize } from '@/types/node';
import { MetricsAggregator } from '@/metrics/aggregator/MetricsAggregator';
import type { SimulationEngine } from '../engine/SimulationEngine';
import { getCapacity } from '../load/ResourceManager';
import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerPool } from '../scheduler/WorkerPool';
import { BaseNode } from './BaseNode';

export interface NodeSettings {
  type: string;
  size: InstanceSize;
  processingMs: number;
  /** Redis and CDN only: how often the answer is already cached, in percent. */
  cacheHitRate: number;
}

/** A node that needs a free worker for each request: it waits for one, works, then moves on. */
export abstract class WorkerNode extends BaseNode {
  private readonly pool: WorkerPool;
  private hits = 0;
  private lookups = 0;

  constructor(
    nodeId: string,
    engine: SimulationEngine,
    public readonly settings: NodeSettings,
    queueTimeoutMs?: number
  ) {
    super(nodeId, engine);
    const { maxWorkers, maxQueue } = getCapacity(settings.type, 1, settings.size);
    this.pool = new WorkerPool(nodeId, engine, maxWorkers, maxQueue, queueTimeoutMs);
  }

  public override setReplicas(replicas: number): void {
    const { maxWorkers, maxQueue } = getCapacity(this.settings.type, replicas, this.settings.size);
    this.pool.resize(maxWorkers, maxQueue);
  }

  public override getMetrics(): { cpuUtilization: number; queued: number } {
    return { cpuUtilization: this.pool.utilization, queued: this.pool.queued };
  }

  public override getDetails(): { workers: number; hitRate?: number; lastTargetId?: string } {
    return {
      workers: this.pool.size,
      hitRate: this.lookups > 0 ? Math.round((this.hits / this.lookups) * 100) : undefined,
    };
  }

  public override receive(request: SimRequest): void {
    const arrivedAt = this.engine.getVirtualTime();
    const result = this.pool.submit(
      request,
      this.settings.processingMs,
      () => {
        request.status = RequestState.PROCESSING;
        const waited = Math.round(this.engine.getVirtualTime() - arrivedAt);
        this.log(request, waited > 0 ? `Processing after waiting ${waited}ms.` : 'Processing.');
      },
      () => {
        this.engine.nodeFinished(request, this.nodeId, this.engine.getVirtualTime() - arrivedAt);
        this.next(request);
      }
    );

    if (result === 'queued') {
      request.status = RequestState.QUEUED;
      this.log(request, 'All workers busy. Waiting in line.');
    } else if (result === 'dropped') {
      MetricsAggregator.addEvent({
        type: 'QueueDropped',
        nodeId: this.nodeId,
        nodeName: this.name(),
        timestamp: arrivedAt,
      });
      this.engine.failRequest(request, 'overflow', `${this.name()} is full. Request dropped.`, this.nodeId);
    }
  }

  public override cancel(request: SimRequest): void {
    this.pool.cancel(request.id);
  }

  public override isWaiting(request: SimRequest): boolean {
    return this.pool.isWaiting(request.id);
  }

  /** The work is done: send the request on, or finish it. */
  protected abstract next(request: SimRequest): void;

  /** Rolls the dice for a cache lookup and reports the result. */
  protected isCacheHit(request: SimRequest): boolean {
    const hit = this.engine.random() * 100 < this.settings.cacheHitRate;
    request.cacheHit = hit;
    this.lookups += 1;
    if (hit) this.hits += 1;
    this.log(request, hit ? 'Cache Hit!' : 'Cache Miss!');
    MetricsAggregator.addEvent({
      type: hit ? 'CacheHit' : 'CacheMiss',
      nodeId: this.nodeId,
      nodeName: this.name(),
      nodeType: this.settings.type,
      timestamp: this.engine.getVirtualTime(),
    });
    return hit;
  }
}
