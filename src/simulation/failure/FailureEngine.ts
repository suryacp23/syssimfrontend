import { useFailureStore, type FailureConfig, type NodeHealthStatus } from '@/store/failureStore';
import type { AdjacencyList } from '../engine/GraphBuilder';
import { CircuitBreaker } from './CircuitBreaker';

/** Why a request failed on its way. The circuit breaker counts only the node's own faults. */
export type FailureKind = 'unavailable' | 'overflow' | 'timeout' | 'circuitOpen' | 'packetLoss';

const NODE_FAULTS: ReadonlySet<FailureKind> = new Set<FailureKind>(['unavailable', 'overflow', 'timeout']);
const CPU_OVERLOAD_DELAY_MS = 150;

export class FailureEngine {
  private readonly breaker = new CircuitBreaker();
  private downNodes = new Set<string>();

  public reset(): void {
    this.downNodes.clear();
    this.breaker.reset();
  }

  public updateNodeHealth(graph: AdjacencyList, now: number): void {
    const { config, healthStatus, downNodes, setNodeHealth } = useFailureStore.getState();
    const nodes = Object.values(graph).map(({ node }) => node);
    // "Server crash" takes down the first API server, so a load balancer can route around it.
    const crashedId = config.serverCrash
      ? nodes.find((node) => node.data?.type === 'api')?.id
      : undefined;

    this.downNodes = new Set(
      nodes
        .filter((node) => node.id === crashedId || downNodes[node.id] || isTypeDown(node.data?.type, config))
        .map((node) => node.id)
    );

    for (const node of nodes) {
      const status = this.getStatus(node.id, now, config);
      if (healthStatus[node.id] !== status) setNodeHealth(node.id, status);
    }
  }

  public isDown(nodeId: string): boolean {
    return this.downNodes.has(nodeId);
  }

  /** Whether a load balancer's health check would keep this node in rotation. */
  public isAccepting(nodeId: string, now: number): boolean {
    return !this.isDown(nodeId) && !(isBreakerOn() && this.breaker.isBlocking(nodeId, now));
  }

  public tryPassBreaker(nodeId: string, now: number): boolean {
    return !isBreakerOn() || this.breaker.tryPass(nodeId, now);
  }

  public recordSuccess(nodeId: string): void {
    if (isBreakerOn()) this.breaker.recordSuccess(nodeId);
  }

  /** Returns true when this failure opened the node's circuit. */
  public recordFailure(nodeId: string, kind: FailureKind, now: number): boolean {
    return isBreakerOn() && NODE_FAULTS.has(kind) && this.breaker.recordFailure(nodeId, now);
  }

  public getAddedLatency(): number {
    const { networkDelay, cpuOverload } = useFailureStore.getState().config;
    return networkDelay + (cpuOverload ? CPU_OVERLOAD_DELAY_MS : 0);
  }

  public isPacketLost(random: number): boolean {
    return random < useFailureStore.getState().config.packetLoss / 100;
  }

  private getStatus(nodeId: string, now: number, config: FailureConfig): NodeHealthStatus {
    if (!this.isAccepting(nodeId, now)) return 'unavailable';
    if (config.cpuOverload) return 'degraded';
    if (config.networkDelay > 0) return 'slow';
    return 'healthy';
  }
}

function isBreakerOn(): boolean {
  return useFailureStore.getState().config.circuitBreakerEnabled;
}

function isTypeDown(type: string | undefined, config: FailureConfig): boolean {
  switch (type) {
    case 'database':
      return config.databaseDown;
    case 'redis':
      return config.redisDown;
    case 'queue':
      return config.queueFailure;
    case 'kafka':
      return config.kafkaFailure;
    default:
      return false;
  }
}

export const failureEngineInstance = new FailureEngine();
