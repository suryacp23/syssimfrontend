export type SystemNodeType = 'client' | 'api' | 'database' | 'redis' | 'queue' | 'loadBalancer' | 'kafka' | 'cdn';

/** Size of a new component. Below the compact height there is only room for a small picture. */
export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 130;
export const COMPACT_NODE_HEIGHT = 96;

export type InstanceSize = 'small' | 'medium' | 'large';

export interface SystemNodeData extends Record<string, unknown> {
  label: string;
  width?: number;
  height?: number;
  icon?: string;
  type: SystemNodeType;
  instanceSize?: InstanceSize;
}
