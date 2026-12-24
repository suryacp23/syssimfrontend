import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { SimulationEngine } from '../engine/SimulationEngine';

interface QueuedTask {
  request: SimRequest;
  processingTime: number;
  onComplete: (req: SimRequest) => void;
}

export class ThreadPool {
  private nodeId: string;
  private maxWorkers: number;
  private engine: SimulationEngine;

  private activeWorkers = 0;
  private queue: QueuedTask[] = [];

  constructor(nodeId: string, engine: SimulationEngine, maxWorkers: number = 4) {
    this.nodeId = nodeId;
    this.engine = engine;
    this.maxWorkers = maxWorkers;
  }

  public setMaxWorkers(workers: number): void {
    this.maxWorkers = Math.max(1, workers);
    this.drainQueue();
  }

  public submit(
    request: SimRequest,
    processingTime: number,
    onComplete: (req: SimRequest) => void
  ): boolean {
    if (this.activeWorkers < this.maxWorkers) {
      this.activeWorkers++;
      this.scheduleCompletion(request, processingTime, onComplete);
      return true;
    }

    this.queue.push({ request, processingTime, onComplete });
    return false;
  }

  public release(): void {
    this.activeWorkers = Math.max(0, this.activeWorkers - 1);
    this.drainQueue();
  }

  private drainQueue(): void {
    while (this.activeWorkers < this.maxWorkers && this.queue.length > 0) {
      const nextTask = this.queue.shift()!;
      if (
        nextTask.request.status === RequestState.FAILED ||
        nextTask.request.status === RequestState.COMPLETED
      ) {
        continue;
      }
      this.activeWorkers++;
      this.scheduleCompletion(nextTask.request, nextTask.processingTime, nextTask.onComplete);
    }
  }

  private scheduleCompletion(
    request: SimRequest,
    processingTime: number,
    onComplete: (req: SimRequest) => void
  ): void {
    const completeTime = this.engine.getVirtualTime() + processingTime;

    this.engine.scheduleEvent({
      id: `evt-thread-complete-${request.id}-${this.nodeId}-${completeTime}`,
      time: completeTime,
      type: 'NODE_COMPLETE',
      requestId: request.id,
      nodeId: this.nodeId,
      data: { callback: () => onComplete(request) },
    });
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getActiveWorkers(): number {
    return this.activeWorkers;
  }

  public getMaxWorkers(): number {
    return this.maxWorkers;
  }
}
