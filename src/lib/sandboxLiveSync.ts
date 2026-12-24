import { Edge } from '@xyflow/react';
import { SystemNode } from '@/store/canvasStore';
import { buildServiceNameMap } from '@/lib/export/types';
import { SandboxStatusResponse } from '@/services/sandboxService';
import { useSimulationStore } from '@/store/simulationStore';
import { useMetricsStore, AggregateMetrics, TimeSeriesDataPoint } from '@/store/metricsStore';
import { SimRequest } from '@/simulation/request/SimRequest';
import { RequestState } from '@/simulation/request/RequestState';

const API_LOG_RE = /^\[([^\]]+)\]\s+\S+\s+(\S+)\s+->\s+(\d{3})\s+\((\d+)ms\)(?:\s+downstream=\[([^\]]*)\])?/;
const NGINX_LOG_RE = /"GET\s+\/(?!health)[^"]*"\s+(\d{3})/;

export function countServiceRequestLines(lines: readonly string[]): number {
  let count = 0;
  for (const line of lines) {
    if (API_LOG_RE.test(line) || NGINX_LOG_RE.test(line)) {
      count += 1;
    }
  }
  return count;
}

export interface MirrorTracker {
  history: TimeSeriesDataPoint[];
  lastCompleted: number;
  lastFailed: number;
  seenTraceKeys: Set<string>;
  lastServiceCounts: Record<string, number>;
  elapsedSec: number;
  activeAnimTimers: number[];
}

export function createMirrorTracker(): MirrorTracker {
  return {
    history: [],
    lastCompleted: 0,
    lastFailed: 0,
    seenTraceKeys: new Set(),
    lastServiceCounts: {},
    elapsedSec: 0,
    activeAnimTimers: [],
  };
}

export function disposeMirrorTracker(tracker: MirrorTracker): void {
  for (const timer of tracker.activeAnimTimers) {
    clearTimeout(timer);
  }
  tracker.activeAnimTimers = [];
}

/**
 * Mirrors live Real Docker sandbox status and per-container logs directly onto
 * the canvas and Observability stores without running fake DES simulation math.
 */
export function syncLiveDockerToCanvas(
  run: SandboxStatusResponse,
  serviceLogs: Readonly<Record<string, readonly string[]>>,
  nodes: readonly SystemNode[],
  edges: readonly Edge[],
  tracker: MirrorTracker
): void {
  const nameMap = buildServiceNameMap(nodes);
  const serviceToNode = new Map<string, SystemNode>();
  for (const node of nodes) {
    const svc = nameMap.get(node.id);
    if (svc) serviceToNode.set(svc, node);
  }

  const isActive =
    run.state === 'INITIALIZING' ||
    run.state === 'STARTING' ||
    run.state === 'HEALTH_CHECK' ||
    run.state === 'LOAD_TESTING';

  const doneCount = run.completedRequests + run.failedRequests;
  const inFlight = isActive ? Math.max(0, run.totalRequests - doneCount) : 0;
  const prevDone = tracker.lastCompleted + tracker.lastFailed;
  const deltaDone = Math.max(0, doneCount - prevDone);

  const activeNodes: Record<string, number> = {};
  const processedNodes: Record<string, number> = {};
  const newlyActiveServiceNames = new Set<string>();

  for (const svc of run.services) {
    const node = serviceToNode.get(svc);
    const lines = serviceLogs[svc] ?? [];
    const loggedCount = countServiceRequestLines(lines);
    const prevCount = tracker.lastServiceCounts[svc] ?? 0;

    if (loggedCount > prevCount) {
      newlyActiveServiceNames.add(svc);
    }
    tracker.lastServiceCounts[svc] = loggedCount;

    const nodeActive = isActive && run.state === 'LOAD_TESTING' ? Math.max(0, loggedCount - prevCount) : 0;

    if (node) {
      // The logs hold the last lines only, so just the entry point has a true total.
      if (svc === run.entryService) processedNodes[node.id] = doneCount;
      activeNodes[node.id] = svc === run.entryService ? Math.min(inFlight, 50) : nodeActive;
    }
  }

  // Update client node count to reflect real requests sent by the load generator.
  const clientNode = nodes.find((n) => n.data?.type === 'client');
  if (clientNode) {
    processedNodes[clientNode.id] = doneCount;
    activeNodes[clientNode.id] = inFlight;
  }

  // Parse real HTTP request traces and real Redis HIT/MISS counts from API container logs.
  const realRequests: SimRequest[] = [];
  let totalCacheHits = 0;
  let totalCacheMisses = 0;
  for (const svc of run.services) {
    const apiNode = serviceToNode.get(svc);
    const lines = serviceLogs[svc] ?? [];
    for (const line of lines) {
      const match = API_LOG_RE.exec(line);
      if (!match) continue;
      const [, isoTs, urlPath, statusStr, latencyStr, downstreamRaw] = match;
      const statusCode = Number(statusStr);
      const latency = Number(latencyStr);
      const isHit = Boolean(downstreamRaw?.includes('REDIS_HIT'));
      const isMiss = Boolean(downstreamRaw?.includes('REDIS_MISS_SET'));
      if (isHit) totalCacheHits += 1;
      if (isMiss) totalCacheMisses += 1;
      const name = `${svc} ${isoTs.slice(11, 23)}`;
      const sameName = realRequests.filter((r) => r.id === name || r.id.startsWith(`${name} (`)).length;
      const traceId = sameName > 0 ? `${name} (${sameName + 1})` : name;
      const downstreamServices = (downstreamRaw ?? '')
        .split(',')
        .map((entry) =>
          entry
            .trim()
            .replace(/^(https?|redis|pg|amqp):\/\//, '')
            .split(':')[0]
        )
        .filter(Boolean);

      const called = downstreamServices.map((ds) => {
        const target = serviceToNode.get(ds);
        const cache = target?.data?.type === 'redis' && (isHit ? ' (hit)' : isMiss ? ' (miss)' : '');
        return `${target?.data?.label ?? ds}${cache || ''}`;
      });
      const pathIds: string[] = [];
      if (clientNode) pathIds.push(clientNode.id);
      if (apiNode) pathIds.push(apiNode.id);
      for (const ds of downstreamServices) {
        const dsNode = serviceToNode.get(ds);
        if (dsNode && !pathIds.includes(dsNode.id)) pathIds.push(dsNode.id);
      }

      // The container writes its log line when it has answered.
      const tsMs = (Date.parse(isoTs) || Date.now()) - latency;
      realRequests.push({
        id: traceId,
        status: statusCode >= 200 && statusCode < 400 ? RequestState.COMPLETED : RequestState.FAILED,
        createdAt: tsMs,
        startedAt: tsMs,
        completedAt: tsMs + latency,
        currentNode: null,
        nextNode: null,
        path: pathIds,
        latency,
        cpuTime: latency,
        queueTime: 0,
        networkTime: 0,
        databaseTime: 0,
        cacheHit: isHit,
        retryCount: 0,
        logs: [
          { timestamp: tsMs, nodeId: apiNode?.id ?? svc, event: `Received ${urlPath}.` },
          {
            timestamp: tsMs + latency,
            nodeId: apiNode?.id ?? svc,
            event: `Answered HTTP ${statusCode}${called.length > 0 ? ` after calling ${called.join(', ')}` : ''}.`,
          },
        ],
        isUIVisible: true,
      });
    }
  }

  // Trigger brief edge animations for links whose endpoints just handled real traffic.
  const simStore = useSimulationStore.getState();
  simStore.setNodeCounters(activeNodes, processedNodes);

  if (isActive && (newlyActiveServiceNames.size > 0 || deltaDone > 0)) {
    for (const edge of edges) {
      const srcSvc = nameMap.get(edge.source);
      const tgtSvc = nameMap.get(edge.target);
      const srcHit = srcSvc ? newlyActiveServiceNames.has(srcSvc) : deltaDone > 0;
      const tgtHit = tgtSvc ? newlyActiveServiceNames.has(tgtSvc) : false;
      if (!srcHit && !tgtHit) continue;

      const animId = `dkr-anim-${edge.id}-${Date.now()}`;
      simStore.addAnimatingEdge(edge.id, run.runId, animId);
      const timer = window.setTimeout(() => {
        useSimulationStore.getState().removeAnimatingEdge(edge.id, animId);
      }, 450);
      tracker.activeAnimTimers.push(timer);
    }
  }

  if (totalCacheHits + totalCacheMisses > 0) {
    const hitRate = Math.round((totalCacheHits / (totalCacheHits + totalCacheMisses)) * 100);
    const caches = nodes.filter((n) => n.data?.type === 'redis');
    simStore.setNodeLive(
      Object.fromEntries(caches.map((n) => [n.id, { rate: 0, utilization: 0, workers: 0, waiting: 0, hitRate }]))
    );
  }
  if (realRequests.length > 0) {
    simStore.setRequests(realRequests.slice(-200));
  }

  // Update global Observability metrics store directly from Real Docker numbers.
  const successRate = doneCount > 0 ? Math.round((run.completedRequests / doneCount) * 1000) / 10 : 0;
  const totalCacheOps = totalCacheHits + totalCacheMisses;
  const cacheHitRatio = totalCacheOps > 0 ? Math.round((totalCacheHits / totalCacheOps) * 100) : 0;
  tracker.elapsedSec += 1;
  tracker.history = [
    ...tracker.history,
    {
      time: tracker.elapsedSec,
      avgLatency: run.avgLatencyMs,
      p95Latency: run.p95LatencyMs,
      p99Latency: run.p99LatencyMs,
      throughput: deltaDone,
      activeRequests: inFlight,
      cacheHitRatio,
    },
  ].slice(-60);

  const avgThroughput =
    tracker.elapsedSec > 0 ? Math.round((run.completedRequests / tracker.elapsedSec) * 10) / 10 : 0;
  const peakThroughput = tracker.history.reduce((max, p) => Math.max(max, p.throughput), 0);

  const aggregate: AggregateMetrics = {
    totalRequests: run.totalRequests,
    activeRequests: inFlight,
    completedRequests: run.completedRequests,
    failedRequests: run.failedRequests,
    successRate,
    averageLatency: run.avgLatencyMs,
    minLatency: run.minLatencyMs,
    maxLatency: run.maxLatencyMs,
    medianLatency: run.avgLatencyMs,
    p95Latency: run.p95LatencyMs,
    p99Latency: run.p99LatencyMs,
    currentThroughput: deltaDone,
    averageThroughput: avgThroughput,
    peakThroughput,
    cacheHits: totalCacheHits,
    cacheMisses: totalCacheMisses,
    cacheHitRatio,
    retryCount: 0,
    timeoutCount: 0,
    circuitBreakerTrips: 0,
  };

  useMetricsStore.getState().setMetricsData(aggregate, tracker.history, {}, []);

  tracker.lastCompleted = run.completedRequests;
  tracker.lastFailed = run.failedRequests;

  if (!isActive) {
    simStore.completeSimulation();
  }
}
