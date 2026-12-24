import { useSimulationStore } from '@/store/simulationStore';
import { GraphBuilder, AdjacencyList } from './GraphBuilder';
import { SystemNode } from '@/store/canvasStore';
import { Edge } from '@xyflow/react';
import { MetricsAggregator } from '@/metrics/aggregator/MetricsAggregator';
import { failureEngineInstance } from '../failure/FailureEngine';

import { VirtualClock } from './VirtualClock';
import { EventQueue } from './EventQueue';
import { NodeRegistry } from './NodeRegistry';
import { Router } from './Router';
import { EventDispatcher } from './EventDispatcher';
import { SimEvent } from '../types/Event';
import { RequestState } from '../request/RequestState';
import { SimRequest } from '../request/SimRequest';
import { RequestFactory } from '../request/RequestFactory';
import { RequestGenerator } from '../request/RequestGenerator';
import { RequestLogger } from '../request/RequestLogger';
import { useScalingStore } from '@/store/scalingStore';

import { BaseNode } from '../nodes/BaseNode';
import { ClientNode } from '../nodes/ClientNode';
import { APINode } from '../nodes/APINode';
import { DatabaseNode } from '../nodes/DatabaseNode';
import { RedisNode } from '../nodes/RedisNode';
import { LoadBalancerNode } from '../nodes/LoadBalancerNode';
import { QueueNode } from '../nodes/QueueNode';
import { CDNNode } from '../nodes/CDNNode';
import { NetworkLink } from '../network/NetworkLink';

const MAX_UI_REQUESTS = 200;

export class SimulationEngine {
  private clock = new VirtualClock();
  private queue = new EventQueue();
  private registry = new NodeRegistry();
  private router = new Router();
  private dispatcher: EventDispatcher;

  private graph: AdjacencyList = {};
  private requestMap: Map<string, SimRequest> = new Map();
  private linkMap: Map<string, NetworkLink> = new Map();
  private requestCacheFlags: Map<string, boolean> = new Map();
  private activeNodeCounts: Record<string, number> = {};
  private processedNodeCounts: Record<string, number> = {};
  private requestActiveNode: Map<string, string> = new Map();
  private currentReplicas: Map<string, number> = new Map();
  private lastScaleTime: Map<string, number> = new Map();
  private dirtyRequestIds: Set<string> = new Set();
  private countersDirty = false;
  private lastUiSyncTime = 0;

  constructor() {
    this.dispatcher = new EventDispatcher(
      this.registry,
      (req, message, nodeId) => {
        this.handleRequestFailure(req, message, nodeId);
      },
      (req, nodeId) => {
        this.enterNode(req, nodeId);
      }
    );
  }

  public init(nodes: SystemNode[], edges: Edge[], preGeneratedEvents?: SimEvent[]): void {
    this.graph = GraphBuilder.build(nodes, edges);
    this.clock.reset();
    this.queue.reset();
    this.registry.clear();
    this.requestMap.clear();
    this.linkMap.clear();
    this.requestCacheFlags.clear();
    this.activeNodeCounts = {};
    this.processedNodeCounts = {};
    this.requestActiveNode.clear();
    this.currentReplicas.clear();
    this.lastScaleTime.clear();
    this.dirtyRequestIds.clear();
    this.countersDirty = false;
    this.lastUiSyncTime = 0;

    MetricsAggregator.init();
    failureEngineInstance.reset();
    failureEngineInstance.updateNodeHealth(this.graph, this.clock.now());

    const scalingStore = useScalingStore.getState();
    nodes.forEach((node) => {
      const simNode = this.createSimNode(node);
      const policy = scalingStore.scalingPolicies[node.id];
      const initialReplicas = policy?.enabled ? Math.max(1, policy.minReplicas) : 1;
      simNode.setReplicas(initialReplicas);
      this.currentReplicas.set(node.id, initialReplicas);
      this.lastScaleTime.set(node.id, -Infinity);
      scalingStore.setNodeReplicas(node.id, initialReplicas);
      this.registry.register(simNode);
    });

    edges.forEach((edge) => {
      const link = new NetworkLink(edge.id, edge.source, edge.target, this);
      this.linkMap.set(edge.id, link);

      const sourceNode = this.registry.get(edge.source);
      sourceNode?.addOutgoingLink(link);
    });

    const clientNode = nodes.find((n) => n.data?.type === 'client');
    if (!clientNode) return;

    const startEvents = preGeneratedEvents ?? (() => {
      const { virtualUsers, requestsPerVu, trafficPattern } = useScalingStore.getState();
      return RequestGenerator.generateEvents(virtualUsers, requestsPerVu, trafficPattern, clientNode.id);
    })();

    startEvents.forEach((e) => this.queue.push(e));

    const initialUiRequests: SimRequest[] = [];
    const isUiVisible = startEvents.length <= MAX_UI_REQUESTS;

    startEvents.forEach((evt, idx) => {
      const visible = isUiVisible || idx < MAX_UI_REQUESTS;
      const req = RequestFactory.create(evt.requestId, evt.time, visible);
      RequestLogger.append(req, evt.time, clientNode.id, 'Created');

      this.requestMap.set(req.id, req);
      MetricsAggregator.addEvent({
        type: 'RequestStarted',
        requestId: req.id,
        timestamp: evt.time,
      });
      if (visible) {
        initialUiRequests.push(req);
      }
    });

    useSimulationStore.getState().setRequests(initialUiRequests);
  }

  private createSimNode(node: SystemNode): BaseNode {
    const type = node.data?.type;
    const processingTime = node.data?.processingTime ? Number(node.data.processingTime) : undefined;

    switch (type) {
      case 'client':
        return new ClientNode(node.id, this);
      case 'api':
        return new APINode(node.id, this, 4, processingTime || 20);
      case 'database':
        return new DatabaseNode(node.id, this, 10, processingTime || 50);
      case 'redis':
        return new RedisNode(node.id, this);
      case 'loadBalancer':
        return new LoadBalancerNode(node.id, this);
      case 'queue':
        return new QueueNode(node.id, this, 100);
      case 'cdn':
        return new CDNNode(node.id, this);
      default:
        return new APINode(node.id, this, 4, processingTime || 20);
    }
  }

  public tick(realDeltaTimeMs: number, speedMultiplier: number): { completed: boolean } {
    const store = useSimulationStore.getState();
    if (!store.isRunning || store.isPaused) {
      return { completed: false };
    }

    const targetTime = this.clock.now() + realDeltaTimeMs * speedMultiplier;

    failureEngineInstance.updateNodeHealth(this.graph, targetTime);

    while (!this.queue.isEmpty()) {
      const peekEvent = this.queue.peek()!;
      if (peekEvent.time > targetTime) {
        break;
      }

      const event = this.queue.pop()!;
      // Advance virtual clock to the exact event timestamp so DES scheduling stays accurate.
      this.clock.advanceTo(event.time);

      if (event.type === 'EDGE_TRAVEL') {
        if (event.edgeId && event.data?.animId) {
          useSimulationStore.getState().removeAnimatingEdge(event.edgeId, event.data.animId);
        }
        continue;
      }

      const req = this.requestMap.get(event.requestId);
      if (req && (req.status === RequestState.FAILED || req.status === RequestState.COMPLETED)) {
        continue;
      }

      this.dispatcher.dispatch(event, (id) => this.requestMap.get(id));
    }

    this.clock.advanceTo(targetTime);
    this.evaluateAutoScaling(targetTime);

    const activeOrPending = Array.from(this.requestMap.values()).some(
      (r) => r.status !== RequestState.COMPLETED && r.status !== RequestState.FAILED
    );
    const completed = this.queue.isEmpty() && !activeOrPending;

    if (completed) {
      this.flushUiState(true);
      store.completeSimulation();
      MetricsAggregator.flush();
    } else {
      this.flushUiState(false);
      MetricsAggregator.updateTime(this.clock.now());
    }

    return { completed };
  }

  public scheduleEvent(event: SimEvent): void {
    this.queue.push(event);
  }

  public getVirtualTime(): number {
    return this.clock.now();
  }

  public getGraph(): AdjacencyList {
    return this.graph;
  }

  public getNode(id: string): BaseNode | undefined {
    return this.registry.get(id);
  }

  public getRouter(): Router {
    return this.router;
  }

  private evaluateAutoScaling(nowMs: number): void {
    const scalingStore = useScalingStore.getState();
    const policies = scalingStore.scalingPolicies;

    for (const [nodeId, policy] of Object.entries(policies)) {
      if (!policy?.enabled) continue;
      const simNode = this.registry.get(nodeId);
      if (!simNode) continue;

      const { cpuUtilization, queued } = simNode.getMetrics();
      const observed = policy.metric === 'queue' ? queued : cpuUtilization;
      const minReplicas = Math.max(1, policy.minReplicas);
      const maxReplicas = Math.max(minReplicas, policy.maxReplicas);
      const current = this.currentReplicas.get(nodeId) ?? minReplicas;
      const last = this.lastScaleTime.get(nodeId) ?? -Infinity;

      // Scale OUT when observed metric meets/exceeds threshold after cooldown.
      if (observed >= policy.threshold && current < maxReplicas && nowMs - last >= policy.scaleOutCooldownMs) {
        const next = current + 1;
        this.applyReplicaChange(nodeId, simNode, next, nowMs, 'ScaleOut');
        continue;
      }

      // Scale IN (return) when load drops below low watermark after cooldown.
      const scaleInThreshold = policy.metric === 'queue' ? 0 : Math.min(25, Math.max(10, policy.threshold * 0.35));
      if (observed <= scaleInThreshold && current > minReplicas && nowMs - last >= policy.scaleInCooldownMs) {
        const next = current - 1;
        this.applyReplicaChange(nodeId, simNode, next, nowMs, 'ScaleIn');
      }
    }
  }

  private applyReplicaChange(
    nodeId: string,
    simNode: BaseNode,
    nextReplicas: number,
    nowMs: number,
    type: 'ScaleOut' | 'ScaleIn'
  ): void {
    simNode.setReplicas(nextReplicas);
    this.currentReplicas.set(nodeId, nextReplicas);
    this.lastScaleTime.set(nodeId, nowMs);
    useScalingStore.getState().setNodeReplicas(nodeId, nextReplicas);
    MetricsAggregator.addEvent({
      type,
      nodeId,
      nodeName: this.getNodeName(nodeId),
      timestamp: nowMs,
      replicas: nextReplicas,
    });
  }

  public enterNode(request: SimRequest, nodeId: string): void {
    const prevNode = this.requestActiveNode.get(request.id);
    if (prevNode && prevNode !== nodeId) {
      this.leaveNode(request, prevNode, false);
    }
    request.currentNode = nodeId;
    if (request.path[request.path.length - 1] !== nodeId) {
      request.path.push(nodeId);
    }
    if (this.requestActiveNode.get(request.id) !== nodeId) {
      this.requestActiveNode.set(request.id, nodeId);
      const nextActive = (this.activeNodeCounts[nodeId] ?? 0) + 1;
      this.activeNodeCounts[nodeId] = nextActive;
      MetricsAggregator.registerNodeActiveCount(
        nodeId,
        this.getNodeName(nodeId),
        this.getNodeType(nodeId),
        nextActive
      );
      this.countersDirty = true;
    }
    if (request.isUIVisible) {
      this.dirtyRequestIds.add(request.id);
    }
  }

  public leaveNode(request: SimRequest, nodeId: string, countProcessed: boolean = true): void {
    if (this.requestActiveNode.get(request.id) === nodeId) {
      this.requestActiveNode.delete(request.id);
      this.leaveNodeById(nodeId, countProcessed);
    } else if (countProcessed) {
      this.processedNodeCounts[nodeId] = (this.processedNodeCounts[nodeId] ?? 0) + 1;
      this.countersDirty = true;
    }
    if (request.currentNode === nodeId) {
      request.currentNode = null;
    }
  }

  public leaveNodeById(nodeId: string, countProcessed: boolean = true): void {
    const nextActive = Math.max(0, (this.activeNodeCounts[nodeId] ?? 0) - 1);
    this.activeNodeCounts[nodeId] = nextActive;
    if (countProcessed) {
      this.processedNodeCounts[nodeId] = (this.processedNodeCounts[nodeId] ?? 0) + 1;
    }
    MetricsAggregator.registerNodeActiveCount(
      nodeId,
      this.getNodeName(nodeId),
      this.getNodeType(nodeId),
      nextActive
    );
    this.countersDirty = true;
  }

  private flushUiState(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastUiSyncTime < 100) {
      return;
    }
    this.lastUiSyncTime = now;

    const store = useSimulationStore.getState();
    if (this.countersDirty) {
      store.setNodeCounters({ ...this.activeNodeCounts }, { ...this.processedNodeCounts });
      this.countersDirty = false;
    }

    if (this.dirtyRequestIds.size > 0) {
      const patches: Record<string, Partial<SimRequest>> = {};
      for (const reqId of this.dirtyRequestIds) {
        const req = this.requestMap.get(reqId);
        if (req) {
          patches[reqId] = {
            status: req.status,
            currentNode: req.currentNode,
            nextNode: req.nextNode,
            path: [...req.path],
            latency: req.latency,
            logs: [...req.logs],
          };
        }
      }
      this.dirtyRequestIds.clear();
      store.patchRequests(patches);
    }
  }

  public log(request: SimRequest, nodeId: string, message: string): void {
    RequestLogger.append(request, this.clock.now(), nodeId, message);
    if (request.isUIVisible) {
      this.dirtyRequestIds.add(request.id);
    }
  }

  public completeRequest(
    request: SimRequest,
    status: RequestState,
    message: string,
    nodeId: string
  ): void {
    const activeNode = this.requestActiveNode.get(request.id);
    if (activeNode) {
      this.leaveNode(request, activeNode, false);
    }

    request.status = status;
    request.currentNode = null;
    request.completedAt = this.clock.now();
    request.latency = Math.round(request.completedAt - request.createdAt);

    this.log(request, nodeId, message);

    if (request.isUIVisible) {
      this.dirtyRequestIds.delete(request.id);
      useSimulationStore.getState().updateRequest(request.id, {
        status,
        currentNode: null,
        path: [...request.path],
        latency: request.latency,
        logs: [...request.logs],
      });
    }

    if (status === RequestState.COMPLETED) {
      MetricsAggregator.addEvent({
        type: 'RequestCompleted',
        requestId: request.id,
        latency: request.latency,
        timestamp: this.clock.now(),
      });
    } else {
      MetricsAggregator.addEvent({
        type: 'RequestFailed',
        requestId: request.id,
        timestamp: this.clock.now(),
      });
    }
  }

  public startEdgeAnimation(edgeId: string, requestId: string, arrivalTime: number): void {
    const animId = `anim-${requestId}-${edgeId}-${this.clock.now()}`;
    useSimulationStore.getState().addAnimatingEdge(edgeId, requestId, animId);

    this.scheduleEvent({
      id: `evt-edge-clear-${requestId}-${edgeId}`,
      time: arrivalTime,
      type: 'EDGE_TRAVEL',
      requestId,
      edgeId,
      data: { animId },
    });
  }

  public setCacheDecision(requestId: string, hit: boolean): void {
    this.requestCacheFlags.set(requestId, hit);
  }

  public getCacheDecision(requestId: string): boolean {
    if (!this.requestCacheFlags.has(requestId)) {
      this.requestCacheFlags.set(requestId, Math.random() < 0.8);
    }
    return this.requestCacheFlags.get(requestId)!;
  }

  public handleRequestFailure(req: SimRequest, message: string, nodeId: string): void {
    this.completeRequest(req, RequestState.FAILED, message, nodeId);
  }

  public getNodeType(nodeId: string): string {
    return this.graph[nodeId]?.node?.data?.type || 'api';
  }

  public getNodeName(nodeId: string): string {
    return this.graph[nodeId]?.node?.data?.label || nodeId;
  }
}

export const simulatorInstance = new SimulationEngine();
