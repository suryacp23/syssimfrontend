import api from '@/lib/axios';
import { DiagramData } from '@/types/diagram';
import { LoadBalancerAlgo } from '@/store/scalingStore';

export interface SandboxHealthResponse {
  enabled: boolean;
  dockerAvailable: boolean;
  message: string;
}

export interface SandboxRunPayload {
  projectName: string;
  diagram: DiagramData;
  virtualUsers: number;
  requestsPerVu: number;
  loadBalancerAlgo: LoadBalancerAlgo;
  packetLossPercent: number;
  networkDelayMs: number;
}

export type SandboxState =
  | 'INITIALIZING'
  | 'STARTING'
  | 'HEALTH_CHECK'
  | 'LOAD_TESTING'
  | 'COMPLETED'
  | 'FAILED'
  | 'STOPPED';

export interface SandboxStatusResponse {
  runId: string;
  state: SandboxState;
  message: string;
  hostPort: number | null;
  entryService: string;
  totalRequests: number;
  completedRequests: number;
  failedRequests: number;
  minLatencyMs: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  maxLatencyMs: number;
  statusCodes: Record<string, number>;
  services: string[];
  logs: string[];
  startedAt: string;
  expiresAt: string;
}

export const sandboxService = {
  getHealth: async (): Promise<SandboxHealthResponse> => {
    const response = await api.get<SandboxHealthResponse>('/api/sandbox/health');
    return response.data;
  },

  startRun: async (payload: SandboxRunPayload): Promise<SandboxStatusResponse> => {
    const response = await api.post<SandboxStatusResponse>('/api/sandbox/run', payload);
    return response.data;
  },

  getStatus: async (runId: string): Promise<SandboxStatusResponse> => {
    const response = await api.get<SandboxStatusResponse>(`/api/sandbox/${runId}`);
    return response.data;
  },

  getLogs: async (runId: string): Promise<Record<string, string[]>> => {
    const response = await api.get<Record<string, string[]>>(`/api/sandbox/${runId}/logs`);
    return response.data;
  },

  stopRun: async (runId: string): Promise<SandboxStatusResponse> => {
    const response = await api.delete<SandboxStatusResponse>(`/api/sandbox/${runId}`);
    return response.data;
  },
};
