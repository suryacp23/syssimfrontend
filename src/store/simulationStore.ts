import { create } from 'zustand';
import { SystemNode } from './canvasStore';
import { Edge } from '@xyflow/react';
import { SimRequest } from '@/simulation/request/SimRequest';
import { RequestState } from '@/simulation/request/RequestState';
import { GraphBuilder } from '@/simulation/engine/GraphBuilder';

export interface SimMetrics {
  totalRequests: number;
  completed: number;
  failed: number;
  avgLatency: number;
  minLatency: number;
  maxLatency: number;
  cacheHits: number;
  cacheMisses: number;
}

const initialMetrics: SimMetrics = {
  totalRequests: 0,
  completed: 0,
  failed: 0,
  avgLatency: 0,
  minLatency: 0,
  maxLatency: 0,
  cacheHits: 0,
  cacheMisses: 0,
};

/** What a component is doing right now, for the picture on its node. */
export interface NodeLive {
  /** Requests finished per second of simulated time, smoothed. */
  rate: number;
  /** Share of its capacity in use, 0 to 1. */
  utilization: number;
  workers: number;
  waiting: number;
  /** Cache hits in percent, for Redis and CDN. */
  hitRate?: number;
  /** Load balancer: the component it picked last. */
  lastTargetId?: string;
}

export type SimulationMode = 'des' | 'docker';

interface SimulationState {
  isRunning: boolean;
  isPaused: boolean;
  isCompleted: boolean;
  mode: SimulationMode;
  requests: SimRequest[];
  activeNodes: Record<string, number>;
  animatingEdges: Record<string, { id: string; requestId: string; durationMs?: number }[]>;
  processedNodes: Record<string, number>;
  nodeLive: Record<string, NodeLive>;
  metrics: SimMetrics;
  speed: number;
  selectedRequestId: string | null;
  validationErrors: string[];

  startSimulation: (nodes: SystemNode[], edges: Edge[]) => boolean;
  startDockerMirror: () => void;
  pauseSimulation: () => void;
  resumeSimulation: () => void;
  resetSimulation: () => void;
  completeSimulation: () => void;
  setSpeed: (speed: number) => void;
  setSelectedRequestId: (id: string | null) => void;

  setRequests: (requests: SimRequest[]) => void;
  updateRequest: (requestId: string, updates: Partial<SimRequest>) => void;
  setNodeLive: (nodeLive: Record<string, NodeLive>) => void;
  setNodeCounters: (activeNodes: Record<string, number>, processedNodes: Record<string, number>) => void;
  patchRequests: (patches: Record<string, Partial<SimRequest>>) => void;
  incrementActiveNode: (nodeId: string) => void;
  decrementActiveNode: (nodeId: string) => void;
  incrementProcessedNode: (nodeId: string) => void;
  addAnimatingEdge: (edgeId: string, requestId: string, animId: string, durationMs?: number) => void;
  removeAnimatingEdge: (edgeId: string, animId: string) => void;
  setValidationErrors: (errors: string[]) => void;
}

export const useSimulationStore = create<SimulationState>((set) => ({
  isRunning: false,
  isPaused: false,
  isCompleted: false,
  mode: 'des',
  requests: [],
  activeNodes: {},
  animatingEdges: {},
  processedNodes: {},
  nodeLive: {},
  metrics: initialMetrics,
  speed: 1,
  selectedRequestId: null,
  validationErrors: [],

  startSimulation: (nodes, edges) => {
    const errors = GraphBuilder.validate(nodes, edges);
    if (errors.length > 0) {
      set({ validationErrors: errors, isRunning: false });
      return false;
    }

    set({
      validationErrors: [],
      isRunning: true,
      isPaused: false,
      isCompleted: false,
      mode: 'des',
      requests: [],
      activeNodes: {},
      animatingEdges: {},
      processedNodes: {},
      nodeLive: {},
      selectedRequestId: null,
      metrics: initialMetrics,
    });
    return true;
  },

  startDockerMirror: () => {
    set({
      validationErrors: [],
      isRunning: true,
      isPaused: false,
      isCompleted: false,
      mode: 'docker',
      requests: [],
      activeNodes: {},
      animatingEdges: {},
      processedNodes: {},
      nodeLive: {},
      selectedRequestId: null,
      metrics: initialMetrics,
    });
  },

  pauseSimulation: () => {
    set({ isPaused: true });
  },

  resumeSimulation: () => {
    set({ isPaused: false });
  },

  resetSimulation: () => {
    set({
      isRunning: false,
      isPaused: false,
      isCompleted: false,
      mode: 'des',
      requests: [],
      activeNodes: {},
      animatingEdges: {},
      processedNodes: {},
      nodeLive: {},
      selectedRequestId: null,
      validationErrors: [],
      metrics: initialMetrics,
    });
  },

  completeSimulation: () => {
    set({
      isCompleted: true,
      isPaused: false,
      animatingEdges: {},
    });
  },

  setSpeed: (speed) => {
    set({ speed });
  },

  setSelectedRequestId: (selectedRequestId) => {
    set({ selectedRequestId });
  },

  setRequests: (requests) => {
    set({ requests });
  },

  setNodeLive: (nodeLive) => {
    set({ nodeLive });
  },

  setNodeCounters: (activeNodes, processedNodes) => {
    set({ activeNodes, processedNodes });
  },

  patchRequests: (patches) => {
    set((state) => {
      let changed = false;
      const updated = state.requests.map((req) => {
        const patch = patches[req.id];
        if (!patch) return req;
        changed = true;
        return { ...req, ...patch };
      });
      return changed ? { requests: updated } : state;
    });
  },

  updateRequest: (requestId, updates) => {
    set((state) => {
      let nextMetrics = state.metrics;

      const updatedRequests = state.requests.map((req) => {
        if (req.id !== requestId) return req;
        const nextReq = { ...req, ...updates };

        const transitioned =
          req.status !== nextReq.status &&
          (nextReq.status === RequestState.COMPLETED || nextReq.status === RequestState.FAILED);

        if (transitioned) {
          const isCompleted = nextReq.status === RequestState.COMPLETED;
          const nextCompleted = isCompleted ? state.metrics.completed + 1 : state.metrics.completed;
          const nextFailed = !isCompleted ? state.metrics.failed + 1 : state.metrics.failed;
          const lat = nextReq.latency || 0;

          let nextMin = state.metrics.minLatency;
          let nextMax = state.metrics.maxLatency;
          let nextAvg = state.metrics.avgLatency;

          if (isCompleted) {
            nextMin = nextMin === 0 ? lat : Math.min(nextMin, lat);
            nextMax = Math.max(nextMax, lat);
            nextAvg = Math.round(
              (state.metrics.avgLatency * (nextCompleted - 1) + lat) / nextCompleted
            );
          }

          let nextHits = state.metrics.cacheHits;
          let nextMisses = state.metrics.cacheMisses;
          const logStr = nextReq.logs.map((l) => l.event).join(', ');
          if (logStr.includes('Cache Hit')) {
            nextHits += 1;
          } else if (logStr.includes('Cache Miss')) {
            nextMisses += 1;
          }

          nextMetrics = {
            ...state.metrics,
            completed: nextCompleted,
            failed: nextFailed,
            minLatency: nextMin,
            maxLatency: nextMax,
            avgLatency: nextAvg,
            cacheHits: nextHits,
            cacheMisses: nextMisses,
          };
        }

        return nextReq;
      });

      return { requests: updatedRequests, metrics: nextMetrics };
    });
  },

  incrementActiveNode: (nodeId) => {
    set((state) => ({
      activeNodes: {
        ...state.activeNodes,
        [nodeId]: (state.activeNodes[nodeId] || 0) + 1,
      },
    }));
  },

  decrementActiveNode: (nodeId) => {
    set((state) => ({
      activeNodes: {
        ...state.activeNodes,
        [nodeId]: Math.max(0, (state.activeNodes[nodeId] || 0) - 1),
      },
    }));
  },

  incrementProcessedNode: (nodeId) => {
    set((state) => ({
      processedNodes: {
        ...state.processedNodes,
        [nodeId]: (state.processedNodes[nodeId] || 0) + 1,
      },
    }));
  },

  addAnimatingEdge: (edgeId, requestId, animId, durationMs) => {
    set((state) => {
      const edgeAnims = state.animatingEdges[edgeId] || [];
      return {
        animatingEdges: {
          ...state.animatingEdges,
          [edgeId]: [...edgeAnims, { id: animId, requestId, durationMs }],
        },
      };
    });
  },

  removeAnimatingEdge: (edgeId, animId) => {
    set((state) => {
      const edgeAnims = state.animatingEdges[edgeId] || [];
      return {
        animatingEdges: {
          ...state.animatingEdges,
          [edgeId]: edgeAnims.filter((anim) => anim.id !== animId),
        },
      };
    });
  },

  setValidationErrors: (validationErrors) => {
    set({ validationErrors });
  },
}));
