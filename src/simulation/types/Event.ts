export interface SimEventData {
  animId?: string;
  reason?: string;
  callback?: () => void;
}

export type SimEventType =
  | 'REQUEST_START'
  | 'REQUEST_CREATED'
  | 'NODE_ARRIVE'
  | 'NODE_RECEIVED'
  | 'NODE_COMPLETE'
  | 'EDGE_TRAVEL'
  | 'REQUEST_COMPLETED'
  | 'REQUEST_FAILED';

export interface SimEvent {
  id: string;
  time: number;
  type: SimEventType;
  requestId: string;
  nodeId?: string;
  edgeId?: string;
  targetNodeId?: string;
  data?: SimEventData;
}
