import type { Edge } from '@xyflow/react';
import { MetricsAggregator } from '@/metrics/aggregator/MetricsAggregator';
import { performanceAnalyzerInstance } from '@/metrics/analysis/PerformanceAnalyzer';
import type { SystemNode } from '@/store/canvasStore';
import { useFailureStore } from '@/store/failureStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore, type NodeLive } from '@/store/simulationStore';
import type { InstanceSize } from '@/types/node';

import { failureEngineInstance, type FailureKind } from '../failure/FailureEngine';
import { getBackoffMs } from '../failure/RetryPolicy';
import { costCalculatorInstance } from '../load/CostCalculator';
import {
  DEFAULT_CACHE_HIT_RATE,
  DEFAULT_EDGE_LATENCY_MS,
  DEFAULT_PROCESSING_MS,
  numberSetting,
} from '../load/defaults';
import { getCapacity } from '../load/ResourceManager';
import { NetworkLink } from '../network/NetworkLink';
import { APINode } from '../nodes/APINode';
import type { BaseNode } from '../nodes/BaseNode';
import { CDNNode } from '../nodes/CDNNode';
import { ClientNode } from '../nodes/ClientNode';
import { DatabaseNode } from '../nodes/DatabaseNode';
import { LoadBalancerNode } from '../nodes/LoadBalancerNode';
import { QueueNode } from '../nodes/QueueNode';
import { RedisNode } from '../nodes/RedisNode';
import { WorkerNode, type NodeSettings } from '../nodes/WorkerNode';
import { RequestFactory } from '../request/RequestFactory';
import { RequestGenerator } from '../request/RequestGenerator';
import { RequestLogger } from '../request/RequestLogger';
import { UserTracker, type Crowd } from '../request/UserTracker';
import { RequestState } from '../request/RequestState';
import type { SimRequest } from '../request/SimRequest';
import type { SimEvent } from '../types/Event';
import { EventQueue } from './EventQueue';
import { GraphBuilder, type AdjacencyList } from './GraphBuilder';
import { NodeRegistry } from './NodeRegistry';
import { Random } from './Random';
import { VirtualClock } from './VirtualClock';

/** So many requests, spread over the whole run, are listed and logged. The rest only count in the metrics. */
const MAX_UI_REQUESTS = 200;
/** Pulses shown in one cable at a time, evenly spread. More would melt into one line of light. */
const MAX_PULSES_PER_EDGE = 5;
/** A request that takes this many steps is going round in a circle. */
const MAX_HOPS = 100;

export class SimulationEngine {
  private readonly clock = new VirtualClock();
  private readonly queue = new EventQueue();
  private readonly registry = new NodeRegistry();
  private readonly rng = new Random();

  private graph: AdjacencyList = {};
  private clientId = '';
  private requests = new Map<string, SimRequest>();
  /** Requests that have not completed or failed yet. */
  private openRequests = 0;

  /** The node each request is at, and the node it is travelling to. It is never in both. */
  private atNode = new Map<string, string>();
  private inTransit = new Map<string, string>();
  /** The calls components still have to make for a request, the innermost component last. */
  private pendingCalls = new Map<string, { callerId: string; links: NetworkLink[] }[]>();
  private readonly users = new UserTracker();
  private activeCounts: Record<string, number> = {};
  private transitCounts: Record<string, number> = {};
  private processedCounts: Record<string, number> = {};
  private lastPulseAt = new Map<string, number>();

  private replicas = new Map<string, number>();
  private lastScaleTime = new Map<string, number>();

  private dirtyRequestIds = new Set<string>();
  private countersDirty = false;
  /** Smoothed requests per second of each node, and what it was measured from. */
  private rates = new Map<string, number>();
  private lastRateSample = { time: 0, processed: {} as Record<string, number> };
  private lastUiSyncTime = 0;

  public init(nodes: SystemNode[], edges: Edge[]): void {
    this.graph = GraphBuilder.build(nodes, edges);
    this.clock.reset();
    this.queue.reset();
    this.registry.clear();
    this.rng.reset();
    this.requests.clear();
    this.openRequests = 0;
    this.atNode.clear();
    this.inTransit.clear();
    this.pendingCalls.clear();
    this.users.reset();
    this.activeCounts = {};
    this.transitCounts = {};
    this.processedCounts = {};
    this.lastPulseAt.clear();
    this.replicas.clear();
    this.lastScaleTime.clear();
    this.dirtyRequestIds.clear();
    this.countersDirty = false;
    this.lastUiSyncTime = 0;
    this.rates.clear();
    this.lastRateSample = { time: 0, processed: {} };

    MetricsAggregator.init();
    failureEngineInstance.reset();
    failureEngineInstance.updateNodeHealth(this.graph, 0);

    const { scalingPolicies, setNodeReplicas } = useScalingStore.getState();
    for (const node of nodes) {
      const simNode = this.createSimNode(node);
      const policy = scalingPolicies[node.id];
      const replicas = policy?.enabled ? Math.max(1, policy.minReplicas) : 1;
      simNode.setReplicas(replicas);
      this.replicas.set(node.id, replicas);
      setNodeReplicas(node.id, replicas);
      this.registry.register(simNode);
    }
    this.updateCost();

    for (const edge of edges) {
      const latency = numberSetting(edge.data?.latencyMs, DEFAULT_EDGE_LATENCY_MS);
      this.registry
        .get(edge.source)
        ?.addOutgoingLink(new NetworkLink(edge.id, edge.source, edge.target, this, latency));
    }

    this.clientId = nodes.find((n) => n.data?.type === 'client')?.id ?? '';
    if (this.clientId) this.loadTraffic();
  }

  private loadTraffic(): void {
    const { virtualUsers, requestsPerVu, trafficPattern } = useScalingStore.getState();
    const events = RequestGenerator.generateEvents(
      virtualUsers,
      requestsPerVu,
      trafficPattern,
      this.clientId
    );

    const every = Math.ceil(events.length / MAX_UI_REQUESTS);
    events.forEach((event, index) => {
      const request = RequestFactory.create(event.requestId, event.time, index % every === 0);
      this.requests.set(request.id, request);
      this.scheduleEvent(event);
    });
    this.openRequests = events.length;
    useSimulationStore
      .getState()
      .setRequests([...this.requests.values()].filter((r) => r.isUIVisible).map((r) => ({ ...r })));
  }

  private createSimNode(node: SystemNode): BaseNode {
    const type = String(node.data?.type ?? 'api');
    if (type === 'client') return new ClientNode(node.id, this);

    const settings: NodeSettings = {
      type,
      size: (node.data?.instanceSize as InstanceSize | undefined) ?? 'small',
      processingMs: numberSetting(
        node.data?.processingTime,
        DEFAULT_PROCESSING_MS[type] ?? DEFAULT_PROCESSING_MS.api
      ),
      cacheHitRate: numberSetting(node.data?.cacheHitRate, DEFAULT_CACHE_HIT_RATE),
    };
    switch (type) {
      case 'database':
        return new DatabaseNode(node.id, this, settings);
      case 'redis':
        return new RedisNode(node.id, this, settings);
      case 'loadBalancer':
        return new LoadBalancerNode(node.id, this, settings);
      case 'queue':
      case 'kafka':
        return new QueueNode(node.id, this, settings);
      case 'cdn':
        return new CDNNode(node.id, this, settings);
      default:
        return new APINode(node.id, this, settings);
    }
  }

  public tick(realDeltaTimeMs: number, speedMultiplier: number): { completed: boolean } {
    const store = useSimulationStore.getState();
    if (!store.isRunning || store.isPaused || store.isCompleted) {
      return { completed: store.isCompleted };
    }

    const targetTime = this.clock.now() + realDeltaTimeMs * speedMultiplier;
    failureEngineInstance.updateNodeHealth(this.graph, this.clock.now());

    while (this.openRequests > 0 && !this.queue.isEmpty() && this.queue.peek()!.time <= targetTime) {
      const event = this.queue.pop()!;
      // Move the clock to each event, not to the end of the frame, so delays stay exact.
      this.clock.advanceTo(event.time);
      this.handleEvent(event);
    }

    if (this.openRequests === 0) {
      // What is left in the queue belongs to finished requests: unused timeouts and dots.
      this.queue.reset();
      this.flushUiState(true);
      MetricsAggregator.flush();
      const { nodeMetrics, metrics, setRecommendations } = useMetricsStore.getState();
      setRecommendations(performanceAnalyzerInstance.analyze(nodeMetrics, metrics));
      store.completeSimulation();
      return { completed: true };
    }

    this.clock.advanceTo(targetTime);
    this.evaluateAutoScaling(targetTime);
    this.flushUiState(false);
    MetricsAggregator.updateTime(targetTime);
    return { completed: false };
  }

  private handleEvent(event: SimEvent): void {
    if (event.type === 'EDGE_TRAVEL') {
      this.endEdgeAnimation(event);
      return;
    }

    const request = this.requests.get(event.requestId);
    if (!request || isFinished(request) || event.attempt !== request.retryCount) return;

    switch (event.type) {
      case 'REQUEST_CREATED':
        this.users.requestStarted(request);
        MetricsAggregator.addEvent({
          type: 'RequestStarted',
          requestId: request.id,
          timestamp: event.time,
        });
        this.arrive(request, event.nodeId!);
        break;
      case 'REQUEST_RETRY':
      case 'NODE_ARRIVE':
        this.arrive(request, event.nodeId!);
        break;
      case 'NODE_COMPLETE':
        event.data?.callback?.();
        break;
      case 'QUEUE_TIMEOUT':
        if (this.registry.get(event.nodeId!)?.isWaiting(request)) {
          this.failRequest(request, 'timeout', 'Waited too long for a free connection.', event.nodeId);
        }
        break;
      case 'REQUEST_TIMEOUT':
        this.failRequest(request, 'timeout', 'Request timed out.', this.atNode.get(request.id));
        break;
    }
  }

  private arrive(request: SimRequest, nodeId: string): void {
    this.leaveTransit(request);
    const node = this.registry.get(nodeId);
    if (!node) {
      this.completeRequest(request, RequestState.FAILED, 'The target no longer exists.', nodeId);
      return;
    }
    if (request.path.length >= MAX_HOPS) {
      this.completeRequest(request, RequestState.FAILED, 'Routing loop: the request kept going in a circle.', nodeId);
      return;
    }
    if (!failureEngineInstance.tryPassBreaker(nodeId, this.clock.now())) {
      this.failRequest(request, 'circuitOpen', `Circuit open: ${this.getNodeName(nodeId)} refused the request.`, nodeId);
      return;
    }
    if (failureEngineInstance.isDown(nodeId)) {
      this.failRequest(request, 'unavailable', `${this.getNodeName(nodeId)} is down.`, nodeId);
      return;
    }

    request.currentNode = nodeId;
    request.nextNode = null;
    request.path.push(nodeId);
    this.atNode.set(request.id, nodeId);
    this.changeActive(nodeId, 1);
    this.markDirty(request);
    node.receive(request);
  }

  public scheduleEvent(event: SimEvent): void {
    this.queue.push({ ...event, attempt: this.requests.get(event.requestId)?.retryCount ?? 0 });
  }

  /** Starts the clock for one try. A timeout of 0 means wait forever. */
  public startTimeout(request: SimRequest): void {
    const { timeout } = useFailureStore.getState().config;
    if (timeout <= 0) return;
    this.scheduleEvent({
      id: `evt-timeout-${request.id}-${request.retryCount}`,
      time: this.clock.now() + timeout,
      type: 'REQUEST_TIMEOUT',
      requestId: request.id,
    });
  }

  /** A node did its work. `latency` includes the time spent waiting for a worker. */
  public nodeFinished(request: SimRequest, nodeId: string, latency: number): void {
    failureEngineInstance.recordSuccess(nodeId);
    this.leaveNode(request);
    this.processedCounts[nodeId] = (this.processedCounts[nodeId] ?? 0) + 1;
    MetricsAggregator.addEvent({
      type: 'NodeVisited',
      nodeId,
      nodeName: this.getNodeName(nodeId),
      nodeType: this.getNodeType(nodeId),
      latency: Math.round(latency),
      timestamp: this.clock.now(),
    });
  }

  /**
   * A try failed. The request is sent again from the client while retries are left, otherwise it
   * fails for good. `nodeId` is the node to blame, or undefined when it was on the network.
   */
  public failRequest(request: SimRequest, kind: FailureKind, message: string, nodeId?: string): void {
    const now = this.clock.now();
    this.registry.get(this.atNode.get(request.id) ?? '')?.cancel(request);
    this.pendingCalls.delete(request.id);
    this.leaveNode(request);
    this.leaveTransit(request);

    if (kind === 'timeout') {
      MetricsAggregator.addEvent({ type: 'RequestTimeout', requestId: request.id, timestamp: now });
    }
    if (nodeId && failureEngineInstance.recordFailure(nodeId, kind, now)) {
      MetricsAggregator.addEvent({
        type: 'CircuitOpened',
        nodeId,
        nodeName: this.getNodeName(nodeId),
        timestamp: now,
      });
    }

    const at = nodeId ?? this.clientId;
    if (request.retryCount >= useFailureStore.getState().config.retryCount) {
      this.completeRequest(request, RequestState.FAILED, message, at);
      return;
    }

    request.retryCount += 1;
    request.status = RequestState.WAITING;
    request.path = [];
    const wait = getBackoffMs(request.retryCount, this.rng.next());
    this.log(request, at, `${message} Retrying in ${wait}ms.`);
    MetricsAggregator.addEvent({ type: 'RequestRetried', requestId: request.id, timestamp: now });
    this.scheduleEvent({
      id: `evt-retry-${request.id}-${request.retryCount}`,
      time: now + wait,
      type: 'REQUEST_RETRY',
      requestId: request.id,
      nodeId: this.clientId,
    });
  }

  // --- One request, several services ----------------------------------------------------------

  /** Sends the request to each link, one after another. It is answered when all of them have answered. */
  public callAll(request: SimRequest, callerId: string, links: NetworkLink[]): void {
    const calls = this.pendingCalls.get(request.id) ?? [];
    calls.push({ callerId, links: [...links] });
    this.pendingCalls.set(request.id, calls);
    this.makeNextCall(request);
  }

  /** Goes back to the last component with a call left to make, and makes it. */
  private makeNextCall(request: SimRequest): boolean {
    const calls = this.pendingCalls.get(request.id) ?? [];
    while (calls.length > 0) {
      const { callerId, links } = calls[calls.length - 1];
      const link = links.shift();
      if (link) {
        if (request.path[request.path.length - 1] !== callerId) request.path.push(callerId);
        link.transmit(request);
        return true;
      }
      calls.pop();
    }
    this.pendingCalls.delete(request.id);
    return false;
  }

  /** Whether the component that made the last call has more to make. */
  public hasCallsLeft(request: SimRequest): boolean {
    return (this.pendingCalls.get(request.id)?.at(-1)?.links.length ?? 0) > 0;
  }

  /** The cache gave the answer, so whoever asked it does not read the database any more. */
  public skipDatabaseCalls(request: SimRequest): void {
    const last = this.pendingCalls.get(request.id)?.at(-1);
    if (last) last.links = last.links.filter((link) => this.getNodeType(link.getTargetNodeId()) !== 'database');
  }

  /** A component answered, or the request failed for good. */
  public completeRequest(request: SimRequest, status: RequestState, message: string, nodeId: string): void {
    if (isFinished(request)) return;
    this.leaveNode(request);
    this.leaveTransit(request);
    if (status === RequestState.COMPLETED && this.pendingCalls.has(request.id)) {
      if (this.hasCallsLeft(request)) this.log(request, nodeId, message);
      if (this.makeNextCall(request)) return;
    }
    this.pendingCalls.delete(request.id);

    const now = this.clock.now();
    request.status = status;
    request.currentNode = null;
    request.nextNode = null;
    request.completedAt = now;
    request.latency = Math.round(now - request.createdAt);
    this.log(request, nodeId, message);
    this.openRequests -= 1;
    this.users.requestEnded(request);

    MetricsAggregator.addEvent(
      status === RequestState.COMPLETED
        ? { type: 'RequestCompleted', requestId: request.id, latency: request.latency, timestamp: now }
        : { type: 'RequestFailed', requestId: request.id, timestamp: now }
    );

    if (!request.isUIVisible) {
      this.requests.delete(request.id);
      return;
    }
    this.dirtyRequestIds.delete(request.id);
    useSimulationStore.getState().updateRequest(request.id, toUiPatch(request));
  }

  // --- Where requests are -------------------------------------------------------------------

  public enterTransit(request: SimRequest, targetId: string): void {
    this.inTransit.set(request.id, targetId);
    this.transitCounts[targetId] = (this.transitCounts[targetId] ?? 0) + 1;
    this.markDirty(request);
  }

  private leaveTransit(request: SimRequest): void {
    const targetId = this.inTransit.get(request.id);
    if (targetId === undefined) return;
    this.inTransit.delete(request.id);
    this.transitCounts[targetId] -= 1;
  }

  private leaveNode(request: SimRequest): void {
    const nodeId = this.atNode.get(request.id);
    if (nodeId === undefined) return;
    this.atNode.delete(request.id);
    request.currentNode = null;
    this.changeActive(nodeId, -1);
  }

  private changeActive(nodeId: string, by: 1 | -1): void {
    this.activeCounts[nodeId] = (this.activeCounts[nodeId] ?? 0) + by;
    this.countersDirty = true;
    MetricsAggregator.registerNodeActiveCount(
      nodeId,
      this.getNodeName(nodeId),
      this.getNodeType(nodeId),
      this.activeCounts[nodeId]
    );
  }

  /** The node this request visited just before the one it is leaving now. */
  public getCaller(request: SimRequest): BaseNode | undefined {
    return this.registry.get(request.path[request.path.length - 2] ?? '');
  }

  /** Where the requests of up to `maxUsers` users are right now, and how many are at each kind of component. */
  public describeCrowd(users: number, maxUsers: number): Crowd {
    return this.users.describe(users, maxUsers, this.clock.now(), (request) => {
      const target = this.inTransit.get(request.id);
      const nodeId = target ?? this.atNode.get(request.id);
      // In neither place: it failed, and waits at the client to be sent again.
      return { type: nodeId ? this.getNodeType(nodeId) : 'client', isTravelling: target !== undefined || !nodeId };
    });
  }

  // --- What nodes may ask -------------------------------------------------------------------

  public getVirtualTime(): number {
    return this.clock.now();
  }

  public random(): number {
    return this.rng.next();
  }

  public getNode(id: string): BaseNode | undefined {
    return this.registry.get(id);
  }

  public getNodeType(nodeId: string): string {
    return this.graph[nodeId]?.node.data?.type || 'api';
  }

  public getNodeName(nodeId: string): string {
    return this.graph[nodeId]?.node.data?.label || nodeId;
  }

  public isAccepting(nodeId: string): boolean {
    return failureEngineInstance.isAccepting(nodeId, this.clock.now());
  }

  /** Requests at a node or on their way to it. */
  public getNodeLoad(nodeId: string): number {
    return (this.activeCounts[nodeId] ?? 0) + (this.transitCounts[nodeId] ?? 0);
  }

  public getNodeWeight(nodeId: string): number {
    const size = (this.graph[nodeId]?.node.data?.instanceSize as InstanceSize | undefined) ?? 'small';
    return getCapacity(this.getNodeType(nodeId), this.replicas.get(nodeId) ?? 1, size).maxWorkers;
  }

  // --- Auto-scaling -------------------------------------------------------------------------

  private evaluateAutoScaling(now: number): void {
    const { scalingPolicies } = useScalingStore.getState();

    for (const [nodeId, policy] of Object.entries(scalingPolicies)) {
      const node = policy?.enabled ? this.registry.get(nodeId) : undefined;
      if (!node) continue;

      const { cpuUtilization, queued } = node.getMetrics();
      const observed = policy.metric === 'queue' ? queued : cpuUtilization;
      const min = Math.max(1, policy.minReplicas);
      const max = Math.max(min, policy.maxReplicas);
      const current = this.replicas.get(nodeId) ?? min;
      const sinceLast = now - (this.lastScaleTime.get(nodeId) ?? -Infinity);
      // Scale in well below the scale-out mark, so the node does not flap between two sizes.
      const lowMark = policy.metric === 'queue' ? 0 : Math.min(25, Math.max(10, policy.threshold * 0.35));

      if (observed >= policy.threshold && current < max && sinceLast >= policy.scaleOutCooldownMs) {
        this.scaleTo(node, current + 1, now, 'ScaleOut');
      } else if (observed <= lowMark && current > min && sinceLast >= policy.scaleInCooldownMs) {
        this.scaleTo(node, current - 1, now, 'ScaleIn');
      }
    }
  }

  private scaleTo(node: BaseNode, replicas: number, now: number, type: 'ScaleOut' | 'ScaleIn'): void {
    const nodeId = node.getNodeId();
    node.setReplicas(replicas);
    this.replicas.set(nodeId, replicas);
    this.lastScaleTime.set(nodeId, now);
    useScalingStore.getState().setNodeReplicas(nodeId, replicas);
    this.updateCost();
    MetricsAggregator.addEvent({
      type,
      nodeId,
      nodeName: this.getNodeName(nodeId),
      timestamp: now,
      replicas,
    });
  }

  private updateCost(): void {
    useScalingStore
      .getState()
      .setEstimatedMonthlyCost(costCalculatorInstance.calculateMonthlyCost(this.graph));
  }

  // --- What the screen shows ----------------------------------------------------------------

  public log(request: SimRequest, nodeId: string, message: string): void {
    if (!request.isUIVisible) return;
    RequestLogger.append(request, this.clock.now(), nodeId, message);
    this.dirtyRequestIds.add(request.id);
  }

  private markDirty(request: SimRequest): void {
    if (request.isUIVisible) this.dirtyRequestIds.add(request.id);
  }

  public startEdgeAnimation(edgeId: string, request: SimRequest, arrivalTime: number): void {
    const now = this.clock.now();
    const durationMs = arrivalTime - now;
    const sinceLast = now - (this.lastPulseAt.get(edgeId) ?? -Infinity);
    if (sinceLast < durationMs / MAX_PULSES_PER_EDGE) return;
    this.lastPulseAt.set(edgeId, now);

    const animId = `anim-${request.id}-${edgeId}-${now}`;
    useSimulationStore.getState().addAnimatingEdge(edgeId, request.id, animId, durationMs);
    this.scheduleEvent({
      id: `evt-edge-clear-${animId}`,
      time: arrivalTime,
      type: 'EDGE_TRAVEL',
      requestId: request.id,
      edgeId,
      data: { animId },
    });
  }

  private endEdgeAnimation(event: SimEvent): void {
    if (!event.edgeId || !event.data?.animId) return;
    useSimulationStore.getState().removeAnimatingEdge(event.edgeId, event.data.animId);
  }

  private describeNodes(finished: boolean): Record<string, NodeLive> {
    const now = this.clock.now();
    const seconds = (now - this.lastRateSample.time) / 1000;
    const live: Record<string, NodeLive> = {};

    for (const node of this.registry.getAll()) {
      const id = node.getNodeId();
      const done = (this.processedCounts[id] ?? 0) - (this.lastRateSample.processed[id] ?? 0);
      const before = this.rates.get(id) ?? 0;
      const rate = finished ? 0 : seconds > 0 ? before + (done / seconds - before) * 0.3 : before;
      this.rates.set(id, rate);

      const { cpuUtilization, queued } = node.getMetrics();
      const details = node.getDetails();
      const workSeconds = node instanceof WorkerNode ? node.settings.processingMs / 1000 : 0;
      // Fast components look idle in most samples, so go by the work they get through as well.
      const byRate = details.workers > 0 ? (rate * workSeconds) / details.workers : 0;
      live[id] = {
        ...details,
        rate: Math.round(rate),
        waiting: queued,
        utilization: finished ? 0 : queued > 0 ? 1 : Math.min(1, Math.max(cpuUtilization / 100, byRate)),
      };
    }
    this.lastRateSample = { time: now, processed: { ...this.processedCounts } };
    return live;
  }

  private flushUiState(force: boolean): void {
    const now = Date.now();
    if (!force && now - this.lastUiSyncTime < 100) return;
    this.lastUiSyncTime = now;

    const store = useSimulationStore.getState();
    if (this.countersDirty) {
      store.setNodeCounters({ ...this.activeCounts }, { ...this.processedCounts });
      this.countersDirty = false;
    }
    store.setNodeLive(this.describeNodes(force));
    if (this.dirtyRequestIds.size > 0) {
      const patches: Record<string, Partial<SimRequest>> = {};
      for (const id of this.dirtyRequestIds) {
        const request = this.requests.get(id);
        if (request) patches[id] = toUiPatch(request);
      }
      this.dirtyRequestIds.clear();
      store.patchRequests(patches);
    }
  }
}

function isFinished(request: SimRequest): boolean {
  return request.status === RequestState.COMPLETED || request.status === RequestState.FAILED;
}

/** Copies of what the panels show, because the engine keeps changing the original. */
function toUiPatch(request: SimRequest): Partial<SimRequest> {
  return {
    status: request.status,
    currentNode: request.currentNode,
    nextNode: request.nextNode,
    path: [...request.path],
    latency: request.latency,
    completedAt: request.completedAt,
    cacheHit: request.cacheHit,
    retryCount: request.retryCount,
    logs: [...request.logs],
  };
}

export const simulatorInstance = new SimulationEngine();
