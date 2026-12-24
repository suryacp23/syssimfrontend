import { SimEvent } from '../types/Event';
import { SimRequest } from '../request/SimRequest';

export interface WorkerPoolHost {
  getVirtualTime(): number;
  scheduleEvent(event: SimEvent): void;
}

interface Task {
  request: SimRequest;
  durationMs: number;
  onStart: (request: SimRequest) => void;
  onComplete: (request: SimRequest) => void;
}

export type SubmitResult = 'started' | 'queued' | 'dropped';

/**
 * A fixed number of workers with a bounded waiting line: API threads, database connections,
 * cache and queue workers all behave this way.
 *
 * A request holds its worker until it completes or `cancel` is called. Every path that ends a
 * request early must call `cancel`, or the worker is lost for the rest of the run.
 */
export class WorkerPool {
  private readonly running = new Set<string>();
  private waiting: Task[] = [];

  constructor(
    private readonly nodeId: string,
    private readonly host: WorkerPoolHost,
    private maxWorkers: number,
    private maxQueue: number,
    /** How long a request may wait for a worker, or undefined for no limit. */
    private readonly queueTimeoutMs?: number
  ) {}

  public resize(maxWorkers: number, maxQueue: number): void {
    this.maxWorkers = Math.max(1, maxWorkers);
    this.maxQueue = Math.max(0, maxQueue);
    this.startWaiting();
  }

  public submit(
    request: SimRequest,
    durationMs: number,
    onStart: (request: SimRequest) => void,
    onComplete: (request: SimRequest) => void
  ): SubmitResult {
    const task: Task = { request, durationMs, onStart, onComplete };
    if (this.running.size < this.maxWorkers) {
      this.start(task);
      return 'started';
    }
    if (this.waiting.length >= this.maxQueue) return 'dropped';

    this.waiting.push(task);
    if (this.queueTimeoutMs !== undefined) {
      this.host.scheduleEvent({
        id: `evt-queue-timeout-${request.id}-${this.nodeId}`,
        time: this.host.getVirtualTime() + this.queueTimeoutMs,
        type: 'QUEUE_TIMEOUT',
        requestId: request.id,
        nodeId: this.nodeId,
      });
    }
    return 'queued';
  }

  /** Gives up a request that failed here, whether it was running or still waiting. */
  public cancel(requestId: string): void {
    if (this.running.delete(requestId)) {
      this.startWaiting();
      return;
    }
    this.waiting = this.waiting.filter((task) => task.request.id !== requestId);
  }

  public isWaiting(requestId: string): boolean {
    return this.waiting.some((task) => task.request.id === requestId);
  }

  public get active(): number {
    return this.running.size;
  }

  public get size(): number {
    return this.maxWorkers;
  }

  public get queueLimit(): number {
    return this.maxQueue;
  }

  public get queued(): number {
    return this.waiting.length;
  }

  public get utilization(): number {
    return Math.min(100, (this.running.size / this.maxWorkers) * 100);
  }

  private startWaiting(): void {
    while (this.running.size < this.maxWorkers && this.waiting.length > 0) {
      this.start(this.waiting.shift()!);
    }
  }

  private start(task: Task): void {
    const { request, durationMs } = task;
    this.running.add(request.id);
    task.onStart(request);
    const finishAt = this.host.getVirtualTime() + durationMs;
    this.host.scheduleEvent({
      id: `evt-complete-${request.id}-${this.nodeId}-${finishAt}`,
      time: finishAt,
      type: 'NODE_COMPLETE',
      requestId: request.id,
      nodeId: this.nodeId,
      data: {
        callback: () => {
          this.running.delete(request.id);
          this.startWaiting();
          task.onComplete(request);
        },
      },
    });
  }
}
