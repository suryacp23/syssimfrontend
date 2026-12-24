import type { InstanceSize } from '@/types/node';

export interface ResourceConfig {
  maxWorkers: number;
  maxQueue: number;
}

const BASE_CAPACITY: Record<string, ResourceConfig> = {
  api: { maxWorkers: 10, maxQueue: 100 },
  database: { maxWorkers: 20, maxQueue: 100 },
  redis: { maxWorkers: 100, maxQueue: 500 },
  queue: { maxWorkers: 500, maxQueue: 10000 },
  kafka: { maxWorkers: 500, maxQueue: 10000 },
  loadBalancer: { maxWorkers: 5000, maxQueue: 50000 },
  cdn: { maxWorkers: 5000, maxQueue: 50000 },
};

const SIZE_MULTIPLIER: Record<InstanceSize, number> = { small: 1, medium: 2, large: 4 };

/** What a node can handle at once. The properties panel shows this and the engine enforces it. */
export function getCapacity(
  nodeType: string,
  replicas: number = 1,
  size: InstanceSize = 'small'
): ResourceConfig {
  const base = BASE_CAPACITY[nodeType] ?? BASE_CAPACITY.api;
  const factor = Math.max(1, replicas) * (SIZE_MULTIPLIER[size] ?? 1);
  return { maxWorkers: base.maxWorkers * factor, maxQueue: base.maxQueue * factor };
}
