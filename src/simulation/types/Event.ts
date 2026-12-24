export interface SimEventData {
  animId?: string;
  callback?: () => void;
}

export type SimEventType =
  | 'REQUEST_CREATED'
  | 'REQUEST_RETRY'
  | 'REQUEST_TIMEOUT'
  | 'NODE_ARRIVE'
  | 'NODE_COMPLETE'
  | 'QUEUE_TIMEOUT'
  | 'EDGE_TRAVEL';

export interface SimEvent {
  id: string;
  time: number;
  type: SimEventType;
  requestId: string;
  nodeId?: string;
  edgeId?: string;
  /** The try this event belongs to. Events left over from an earlier try are ignored. */
  attempt?: number;
  data?: SimEventData;
}
