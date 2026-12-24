export type SystemNodeType = 'client' | 'api' | 'database' | 'redis' | 'queue' | 'loadBalancer' | 'kafka' | 'cdn';

/** The caption below the drawing of a component: its name and its reading. */
export const CAPTION_HEIGHT = 40;

/** Sizes of a component on the canvas, caption included. */
export const NODE_SIZES = {
  small: { width: 150, height: 110 },
  medium: { width: 190, height: 130 },
  large: { width: 260, height: 162 },
} as const;
export const NODE_WIDTH = NODE_SIZES.medium.width;
export const NODE_HEIGHT = NODE_SIZES.medium.height;

export type InstanceSize = 'small' | 'medium' | 'large';

export interface SystemNodeData extends Record<string, unknown> {
  label: string;
  width?: number;
  height?: number;
  icon?: string;
  type: SystemNodeType;
  instanceSize?: InstanceSize;
}
