import { Node, Edge } from '@xyflow/react';
import type { ProjectSettings } from '@/lib/projectSettings';
import { SystemNodeData } from './node';

export interface DiagramData {
  nodes: Node<SystemNodeData>[];
  edges: Edge[];
  settings?: ProjectSettings | null;
}
