import { SimEvent } from '../types/Event';
import { SimRequest } from '../request/SimRequest';
import { RequestState } from '../request/RequestState';
import { NodeRegistry } from './NodeRegistry';
import { failureEngineInstance } from '../failure/FailureEngine';

export class EventDispatcher {
  private registry: NodeRegistry;
  private onFailure?: (request: SimRequest, message: string, nodeId: string) => void;
  private onEnterNode?: (request: SimRequest, nodeId: string) => void;

  constructor(
    registry: NodeRegistry,
    onFailure?: (request: SimRequest, message: string, nodeId: string) => void,
    onEnterNode?: (request: SimRequest, nodeId: string) => void
  ) {
    this.registry = registry;
    this.onFailure = onFailure;
    this.onEnterNode = onEnterNode;
  }

  public dispatch(event: SimEvent, getRequest: (id: string) => SimRequest | undefined): void {
    const request = getRequest(event.requestId);
    if (!request) return;

    if (event.type === 'REQUEST_FAILED') {
      if (request.status === RequestState.QUEUED && this.onFailure) {
        this.onFailure(request, event.data?.reason ?? 'Request failed', event.nodeId ?? 'system');
      }
      return;
    }

    if (event.nodeId) {
      const node = this.registry.get(event.nodeId);
      if (node) {
        const isArrival =
          event.type === 'NODE_ARRIVE' ||
          event.type === 'NODE_RECEIVED' ||
          event.type === 'REQUEST_START' ||
          event.type === 'REQUEST_CREATED';
        if (isArrival && failureEngineInstance.getNodeStatus(event.nodeId, event.time) === 'unavailable') {
          if (this.onFailure) {
            this.onFailure(request, `Node ${event.nodeId} is unavailable`, event.nodeId);
          }
          return;
        }
        if (isArrival && this.onEnterNode) {
          this.onEnterNode(request, event.nodeId);
        }
        node.receive(event, request);
      }
    }
  }
}
