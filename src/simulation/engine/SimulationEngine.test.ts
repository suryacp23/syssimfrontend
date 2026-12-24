import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { SystemNode } from '@/store/canvasStore';
import { useFailureStore } from '@/store/failureStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore } from '@/store/simulationStore';
import { DEFAULT_PROCESSING_MS } from '../load/defaults';
import { DEFAULT_SCALING_POLICY } from '../load/ScalingPolicy';
import { SimulationEngine } from './SimulationEngine';

const node = (id: string, type: string, data: Record<string, unknown> = {}): SystemNode =>
  ({ id, type: 'custom', position: { x: 0, y: 0 }, data: { label: id, type, ...data } }) as SystemNode;

/** edges('client>api', 'api>db'), each taking 10ms so queues and timeouts decide the result. */
const edges = (...pairs: string[]): Edge[] =>
  pairs.map((pair) => {
    const [source, target] = pair.split('>');
    return { id: pair, source, target, data: { latencyMs: 10 } };
  });

function start(nodes: SystemNode[], links: Edge[]): SimulationEngine {
  const engine = new SimulationEngine();
  expect(useSimulationStore.getState().startSimulation(nodes, links)).toBe(true);
  engine.init(nodes, links);
  return engine;
}

function run(nodes: SystemNode[], links: Edge[], onTick?: (now: number) => void) {
  const engine = start(nodes, links);
  let ticks = 0;
  while (!engine.tick(50, 1).completed) {
    onTick?.(engine.getVirtualTime());
    if (++ticks > 20000) throw new Error('The run never finished');
  }
  const { metrics, nodeMetrics, recommendations } = useMetricsStore.getState();
  return { engine, metrics, nodeMetrics, recommendations };
}

const processed = (id: string) => useSimulationStore.getState().processedNodes[id] ?? 0;
const load = (virtualUsers: number, requestsPerVu: number) =>
  useScalingStore.setState({ virtualUsers, requestsPerVu });
const config = useFailureStore.getState().setConfig;

const chain = [node('client', 'client'), node('api', 'api'), node('db', 'database')];
const chainEdges = edges('client>api', 'api>db');

beforeEach(() => {
  useScalingStore.setState({
    virtualUsers: 10,
    requestsPerVu: 5,
    trafficPattern: { type: 'constant' },
    loadBalancerAlgo: 'roundRobin',
    scalingPolicies: {},
    nodeReplicas: {},
  });
  useFailureStore.getState().resetFailures();
  useSimulationStore.getState().resetSimulation();
});

describe('a healthy run', () => {
  it('completes every request with the exact latency of its path', () => {
    const { metrics } = run(chain, chainEdges);
    expect(metrics).toMatchObject({
      totalRequests: 50,
      completedRequests: 50,
      failedRequests: 0,
      activeRequests: 0,
    });
    // 10ms edge + 15ms API + 10ms edge + 50ms database
    expect(metrics.minLatency).toBe(85);
    expect(metrics.maxLatency).toBe(85);
  });

  it('gives the same result every time', () => {
    const nodes = [...chain, node('cache', 'redis')];
    const links = edges('client>api', 'api>cache', 'cache>db');
    config({ packetLoss: 20, retryCount: 1 });
    const first = run(nodes, links).metrics;
    expect(run(nodes, links).metrics).toEqual(first);
  });

  it('counts a request as started when it is sent, not at the beginning of the run', () => {
    const engine = start(chain, chainEdges);
    for (let i = 0; i < 20; i++) engine.tick(50, 1);
    expect(engine.getVirtualTime()).toBe(1000);
    expect(processed('client')).toBeGreaterThan(0);
    expect(processed('client')).toBeLessThan(50);
  });

  it('records requests from the whole run, so that late failures can be looked at', () => {
    load(100, 10);
    run(chain, chainEdges, (now) => {
      if (now >= 8000) config({ databaseDown: true });
    });
    const { requests } = useSimulationStore.getState();
    expect(requests).toHaveLength(200);
    expect(requests.some((r) => r.status === 'FAILED')).toBe(true);
    expect(requests.every((r) => r.logs.length > 0)).toBe(true);
  });

  it('estimates a monthly cost', () => {
    run(chain, chainEdges);
    expect(useScalingStore.getState().estimatedMonthlyCost).toBe(60); // API 20 + database 40
  });
});

describe('the crowd of users', () => {
  it('follows each user, and counts every open request once', () => {
    load(20, 5);
    const engine = start(chain, chainEdges);
    const seen = new Set<string>();
    while (!engine.tick(5, 1).completed) {
      const { dots, open, byType } = engine.describeCrowd(20, 400);
      expect(dots).toHaveLength(20);
      expect(Object.values(byType).reduce((a, b) => a + b, 0)).toBe(open);
      expect(dots.filter((d) => d.type).length).toBe(open);
      dots.forEach((d) => d.type && seen.add(`${d.type}${d.isTravelling ? ' ahead' : ''}`));
    }
    expect([...seen].sort()).toEqual(['api', 'api ahead', 'database', 'database ahead']);
    const { open, most } = engine.describeCrowd(20, 400);
    expect(open).toBe(0);
    expect(most).toBeGreaterThan(0);
  });

  it('shows failed users for a moment, and picks users evenly from a large crowd', () => {
    load(1000, 2);
    config({ databaseDown: true });
    const engine = start(chain, chainEdges);
    let failed = 0;
    for (let i = 0; i < 20; i++) {
      engine.tick(50, 1);
      const { dots } = engine.describeCrowd(1000, 100);
      expect(dots).toHaveLength(100);
      failed = Math.max(failed, dots.filter((d) => d.hasFailed).length);
    }
    expect(failed).toBeGreaterThan(0);
  });
});

describe('load and capacity', () => {
  it('sends more per second when there are more virtual users', () => {
    load(10, 5);
    const few = run(chain, chainEdges).metrics.peakThroughput;
    load(100, 5);
    expect(run(chain, chainEdges).metrics.peakThroughput).toBeGreaterThan(few * 5);
  });

  it('drops requests when a small API is overloaded, and a large one copes', () => {
    load(1500, 3);
    const withSize = (instanceSize: string) =>
      run([node('client', 'client'), node('api', 'api', { instanceSize })], edges('client>api'));
    const small = withSize('small');
    expect(small.nodeMetrics.api.dropped).toBeGreaterThan(0);
    expect(small.recommendations.length).toBeGreaterThan(0);
    expect(withSize('large').metrics.failedRequests).toBe(0);
  });

  it('adds replicas under load, up to the maximum', () => {
    load(1500, 5);
    useScalingStore.getState().setScalingPolicy('api', {
      ...DEFAULT_SCALING_POLICY,
      enabled: true,
      maxReplicas: 3,
      scaleOutCooldownMs: 200,
    });
    let most = 0;
    run([node('client', 'client'), node('api', 'api')], edges('client>api'), () => {
      most = Math.max(most, useScalingStore.getState().nodeReplicas.api);
    });
    expect(most).toBe(3);
  });

  it('times out a query that waits too long, and keeps the pool usable', () => {
    load(60, 1);
    config({ timeout: 0 });
    // 20 connections, 3s a query: the third batch would wait 6s, over the 5s limit.
    const nodes = [
      node('client', 'client'),
      node('api', 'api'),
      node('db', 'database', { processingTime: 3000 }),
    ];
    const { engine, metrics } = run(nodes, chainEdges);
    expect(metrics.completedRequests).toBe(40);
    expect(metrics.timeoutCount).toBe(20);
    expect(engine.getNode('db')!.getMetrics()).toEqual({ cpuUtilization: 0, queued: 0 });
  });
});

describe('load balancing', () => {
  const nodes = (a: Record<string, unknown> = {}) => [
    node('client', 'client'),
    node('lb', 'loadBalancer'),
    node('a', 'api', a),
    node('b', 'api'),
  ];
  const links = edges('client>lb', 'lb>a', 'lb>b');

  it('round robin splits evenly', () => {
    run(nodes(), links);
    expect([processed('a'), processed('b')]).toEqual([25, 25]);
  });

  it('weighted round robin follows instance size', () => {
    useScalingStore.setState({ loadBalancerAlgo: 'weightedRoundRobin' });
    run(nodes({ instanceSize: 'large' }), links);
    expect([processed('a'), processed('b')]).toEqual([40, 10]);
  });

  it('least connections prefers the faster server', () => {
    load(100, 5);
    useScalingStore.setState({ loadBalancerAlgo: 'leastConnections' });
    run(nodes({ processingTime: 400 }), links);
    expect(processed('b')).toBeGreaterThan(processed('a') * 2);
  });

  it('routes around a server that is switched off, and uses it again when it is back', () => {
    useFailureStore.getState().toggleNodeDown('b');
    run(nodes(), links);
    expect([processed('a'), processed('b')]).toEqual([50, 0]);

    const { metrics } = run(nodes(), links, (now) => {
      if (now > 2000 && useFailureStore.getState().downNodes.b) useFailureStore.getState().toggleNodeDown('b');
    });
    expect(processed('b')).toBeGreaterThan(0);
    expect(metrics.failedRequests).toBe(0);
  });

  it('tells the canvas which server was picked last', () => {
    const engine = start(nodes(), links);
    for (let i = 0; i < 40; i++) engine.tick(50, 1);
    expect(['a', 'b']).toContain(engine.getNode('lb')!.getDetails().lastTargetId);
  });

  it('sends nothing to a crashed server', () => {
    config({ serverCrash: true });
    const { metrics } = run(nodes(), links);
    expect([processed('a'), processed('b')]).toEqual([0, 50]);
    expect(metrics.failedRequests).toBe(0);
  });
});

describe('caching', () => {
  const nodes = (cacheHitRate: number) => [...chain, node('cache', 'redis', { cacheHitRate })];

  it('follows the hit rate of the node', () => {
    const links = edges('client>api', 'api>cache', 'cache>db');
    expect(run(nodes(100), links).metrics).toMatchObject({ cacheHits: 50, cacheMisses: 0 });
    expect(run(nodes(0), links).metrics).toMatchObject({ cacheHits: 0, cacheMisses: 50 });
  });

  it('reads the database through the API when the cache has no link of its own', () => {
    const { metrics } = run(nodes(0), edges('client>api', 'api>cache', 'api>db'));
    expect(metrics.failedRequests).toBe(0);
    expect(processed('db')).toBe(50);
  });
});

describe('several connections', () => {
  const services = [node('client', 'client'), node('api', 'api'), node('db', 'database'), node('queue', 'queue'), node('mail', 'api')];
  const links = edges('client>api', 'api>db', 'api>queue', 'queue>mail');

  it('calls every connected service, one after another', () => {
    const { metrics } = run(services, links);
    expect(metrics).toMatchObject({ totalRequests: 50, completedRequests: 50, activeRequests: 0 });
    expect(['api', 'db', 'queue', 'mail'].map(processed)).toEqual([50, 50, 50, 50]);
    // Each with its 10ms edge: API 25, database 60, the queue, mail service 25
    expect(metrics.minLatency).toBe(25 + 60 + 10 + DEFAULT_PROCESSING_MS.queue + 25);
  });

  it('fails the request when one of the services is down, and starts over on a retry', () => {
    useFailureStore.getState().toggleNodeDown('mail');
    config({ retryCount: 1 });
    expect(run(services, links).metrics).toMatchObject({ completedRequests: 0, failedRequests: 50, retryCount: 50 });
    expect([processed('api'), processed('db')]).toEqual([100, 100]);
  });

  it('skips the database after a cache hit, but still calls the other services', () => {
    const nodes = (cacheHitRate: number) => [...services, node('cache', 'redis', { cacheHitRate })];
    const withCache = [...edges('api>cache'), ...links];
    expect(run(nodes(100), withCache).metrics.failedRequests).toBe(0);
    expect([processed('db'), processed('queue')]).toEqual([0, 50]);
    expect(run(nodes(0), withCache).metrics.failedRequests).toBe(0);
    expect([processed('db'), processed('queue')]).toEqual([50, 50]);
  });

  it('reads the database once when the cache and the API are both linked to it', () => {
    const nodes = [...chain, node('cache', 'redis', { cacheHitRate: 0 })];
    expect(run(nodes, edges('client>api', 'api>cache', 'api>db', 'cache>db')).metrics.failedRequests).toBe(0);
    expect(processed('db')).toBe(50);
  });

  it('sends a queued message to one consumer, and a Kafka event to all', () => {
    const withBroker = (type: string) => {
      run([node('client', 'client'), node('broker', type), node('a', 'api'), node('b', 'api')], edges('client>broker', 'broker>a', 'broker>b'));
      return [processed('a'), processed('b')];
    };
    expect(withBroker('queue')).toEqual([25, 25]);
    expect(withBroker('kafka')).toEqual([50, 50]);
  });

  it('goes back to the caller for services nested behind other services', () => {
    const nodes = ['a', 'b', 'c', 'd'].map((id) => node(id, 'api'));
    run([node('client', 'client'), ...nodes], edges('client>a', 'a>b', 'b>c', 'a>d'));
    expect(['a', 'b', 'c', 'd'].map(processed)).toEqual([50, 50, 50, 50]);
    const [first] = useSimulationStore.getState().requests;
    expect(first.path).toEqual(['client', 'a', 'b', 'c', 'a', 'd']);
  });
});

describe('failures', () => {
  it('fails everything when the database is down', () => {
    config({ databaseDown: true });
    expect(run(chain, chainEdges).metrics).toMatchObject({
      completedRequests: 0,
      failedRequests: 50,
    });
  });

  it('retries lost packets and saves most of the requests', () => {
    config({ packetLoss: 30 });
    const without = run(chain, chainEdges).metrics;
    config({ retryCount: 5 });
    const withRetries = run(chain, chainEdges).metrics;
    expect(without.retryCount).toBe(0);
    expect(withRetries.retryCount).toBeGreaterThan(0);
    expect(withRetries.failedRequests).toBeLessThan(without.failedRequests);
  });

  it('counts each request once, however often it was retried', () => {
    config({ databaseDown: true, retryCount: 3 });
    expect(run(chain, chainEdges).metrics).toMatchObject({
      totalRequests: 50,
      failedRequests: 50,
      retryCount: 150,
    });
  });

  it('times out slow requests and frees their workers', () => {
    config({ timeout: 100 });
    const nodes = [node('client', 'client'), node('api', 'api', { processingTime: 500 })];
    const { engine, metrics } = run(nodes, edges('client>api'));
    expect(metrics).toMatchObject({ completedRequests: 0, failedRequests: 50, timeoutCount: 50 });
    expect(engine.getNode('api')!.getMetrics().cpuUtilization).toBe(0);
    expect(engine.getNodeLoad('api')).toBe(0);
  });

  it('opens the circuit, then recovers when the database comes back', () => {
    load(10, 15);
    config({ databaseDown: true, circuitBreakerEnabled: true });
    const { metrics } = run(chain, chainEdges, (now) => {
      if (now >= 3000) config({ databaseDown: false });
    });
    expect(metrics.circuitBreakerTrips).toBe(1);
    expect(metrics.failedRequests).toBeGreaterThan(0);
    expect(metrics.completedRequests).toBeGreaterThan(50);
  });

  it('stops a request that goes round in a circle', () => {
    load(1, 1);
    const nodes = [node('client', 'client'), node('a', 'api'), node('b', 'api')];
    expect(run(nodes, edges('client>a', 'a>b', 'b>a')).metrics.failedRequests).toBe(1);
  });
});

it('handles a 100,000-request run', () => {
  load(1000, 100);
  const { metrics } = run([node('client', 'client'), node('api', 'api', { instanceSize: 'large' })], edges('client>api'));
  expect(metrics).toMatchObject({ totalRequests: 100000, failedRequests: 0 });
}, 30000);
