import { useScalingStore } from '@/store/scalingStore';
import { Balancer } from '../load/balancing';
import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import { WorkerNode } from './WorkerNode';

export class LoadBalancerNode extends WorkerNode {
  private readonly balancer = new Balancer();
  private lastTargetId?: string;

  public override getDetails() {
    return { ...super.getDetails(), lastTargetId: this.lastTargetId };
  }

  protected next(request: SimRequest): void {
    if (this.outgoingLinks.length === 0) {
      this.finish(request, RequestState.FAILED, 'Load Balancer has no servers connected.');
      return;
    }

    const targets = this.outgoingLinks
      .map((link) => ({ link, id: link.getTargetNodeId() }))
      .filter(({ id }) => this.engine.isAccepting(id))
      .map((target) => ({
        ...target,
        load: this.engine.getNodeLoad(target.id),
        weight: this.engine.getNodeWeight(target.id),
      }));
    const algo = useScalingStore.getState().loadBalancerAlgo;
    const target = this.balancer.pick(algo, targets, () => this.engine.random());

    if (!target) {
      this.engine.failRequest(request, 'circuitOpen', 'No healthy servers behind the Load Balancer.', this.nodeId);
      return;
    }
    this.log(request, `Sent to ${this.engine.getNodeName(target.id)}, by ${algo.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)}.`);
    this.lastTargetId = target.id;
    target.link.transmit(request);
  }
}
