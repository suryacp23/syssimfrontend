import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class APINode extends WorkerNode {
  protected next(request: SimRequest): void {
    this.callAll(request, 'Answered.');
  }
}
