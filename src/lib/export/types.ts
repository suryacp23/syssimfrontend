import { Edge } from '@xyflow/react';
import { SystemNode } from '@/store/canvasStore';
import { InstanceSize } from '@/types/node';
import { TrafficPattern } from '@/simulation/load/TrafficPattern';
import { ScalingPolicy } from '@/simulation/load/ScalingPolicy';
import { LoadBalancerAlgo } from '@/store/scalingStore';
import { FailureConfig } from '@/store/failureStore';

export interface ExportInput {
  projectName: string;
  nodes: readonly SystemNode[];
  edges: readonly Edge[];
  virtualUsers: number;
  requestsPerVu: number;
  trafficPattern: TrafficPattern;
  loadBalancerAlgo: LoadBalancerAlgo;
  scalingPolicies: Readonly<Record<string, ScalingPolicy>>;
  nodeReplicas: Readonly<Record<string, number>>;
  failureConfig: FailureConfig;
}

export interface ExportArtifact {
  id: string;
  label: string;
  filename: string;
  language: string;
  content: string;
}

export interface ResourceSpec {
  cpus: string;
  memoryMb: number;
  k8sCpuRequest: string;
  k8sCpuLimit: string;
  k8sMemRequest: string;
  k8sMemLimit: string;
  weight: number;
}

export const RESOURCE_BY_SIZE: Record<InstanceSize, ResourceSpec> = {
  small: {
    cpus: '0.5',
    memoryMb: 256,
    k8sCpuRequest: '100m',
    k8sCpuLimit: '500m',
    k8sMemRequest: '128Mi',
    k8sMemLimit: '256Mi',
    weight: 1,
  },
  medium: {
    cpus: '1.0',
    memoryMb: 512,
    k8sCpuRequest: '250m',
    k8sCpuLimit: '1000m',
    k8sMemRequest: '256Mi',
    k8sMemLimit: '512Mi',
    weight: 2,
  },
  large: {
    cpus: '2.0',
    memoryMb: 1024,
    k8sCpuRequest: '500m',
    k8sCpuLimit: '2000m',
    k8sMemRequest: '512Mi',
    k8sMemLimit: '1Gi',
    weight: 4,
  },
};

export const PINNED_IMAGES = {
  node: 'node:22-alpine',
  nginx: 'nginx:1.27-alpine',
  redis: 'redis:7.4-alpine',
  postgres: 'postgres:16-alpine',
  rabbitmq: 'rabbitmq:3.13-management-alpine',
  kafka: 'apache/kafka:3.8.0',
} as const;

export function toDnsName(raw: string, fallback: string = 'svc'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  if (!cleaned) return fallback;
  return /^[a-z]/.test(cleaned) ? cleaned : `n-${cleaned}`.slice(0, 48);
}

export function buildServiceNameMap(nodes: readonly SystemNode[]): Map<string, string> {
  const map = new Map<string, string>();
  const used = new Set<string>();

  for (const node of nodes) {
    const base = toDnsName(String(node.data?.label || node.id), node.data?.type || 'svc');
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base.slice(0, 44)}-${suffix++}`;
    }
    used.add(candidate);
    map.set(node.id, candidate);
  }
  return map;
}

export function getInstanceSize(node: SystemNode): InstanceSize {
  const raw = node.data?.instanceSize;
  if (raw === 'medium' || raw === 'large') return raw;
  return 'small';
}

export function getProcessingTimeMs(node: SystemNode): number {
  const raw = Number(node.data?.processingTime);
  if (Number.isFinite(raw) && raw >= 0) return Math.round(raw);
  switch (node.data?.type) {
    case 'cdn': return 10;
    case 'loadBalancer': return 5;
    case 'redis': return 5;
    case 'queue': return 40;
    case 'kafka': return 25;
    case 'database': return 60;
    default: return 20;
  }
}

export function getOutgoingTargets(nodeId: string, edges: readonly Edge[]): string[] {
  return edges.filter((e) => e.source === nodeId).map((e) => e.target);
}

export function findEntryNode(nodes: readonly SystemNode[], edges: readonly Edge[]): SystemNode | undefined {
  const client = nodes.find((n) => n.data?.type === 'client');
  if (client) {
    const targets = getOutgoingTargets(client.id, edges);
    const first = nodes.find((n) => targets.includes(n.id));
    if (first) return first;
  }
  return (
    nodes.find((n) => n.data?.type === 'cdn') ??
    nodes.find((n) => n.data?.type === 'loadBalancer') ??
    nodes.find((n) => n.data?.type === 'api')
  );
}

export function defaultPortForType(type: string): number {
  switch (type) {
    case 'redis': return 6379;
    case 'database': return 5432;
    case 'queue': return 5672;
    case 'kafka': return 9092;
    case 'loadBalancer':
    case 'cdn': return 80;
    default: return 8080;
  }
}

export function indentLines(text: string, spaces: number): string {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => (line.length > 0 ? `${pad}${line}` : line))
    .join('\n');
}
