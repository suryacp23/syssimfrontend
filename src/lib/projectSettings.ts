import { useFailureStore, type FailureConfig } from '@/store/failureStore';
import { useMetricsStore, type SimulationRun } from '@/store/metricsStore';
import { useScalingStore, type LoadBalancerAlgo } from '@/store/scalingStore';
import type { ScalingPolicy } from '@/simulation/load/ScalingPolicy';
import type { TrafficPattern } from '@/simulation/load/TrafficPattern';

/** Everything about a project that is not drawn on the canvas. It is saved with the diagram. */
export interface ProjectSettings {
  virtualUsers: number;
  requestsPerVu: number;
  trafficPattern: TrafficPattern;
  loadBalancerAlgo: LoadBalancerAlgo;
  scalingPolicies: Record<string, ScalingPolicy>;
  failures: FailureConfig;
  downNodes: Record<string, boolean>;
  /** Results kept to compare designs. */
  runs: SimulationRun[];
}

export function readSettings(): ProjectSettings {
  const { virtualUsers, requestsPerVu, trafficPattern, loadBalancerAlgo, scalingPolicies } = useScalingStore.getState();
  const { config, downNodes } = useFailureStore.getState();
  const { pastRuns } = useMetricsStore.getState();
  return { virtualUsers, requestsPerVu, trafficPattern, loadBalancerAlgo, scalingPolicies, failures: config, downNodes, runs: pastRuns };
}

/** Fills the panels with the settings of a project. What was never saved gets its default. */
export function applySettings(saved?: Partial<ProjectSettings> | null): void {
  const scaling = useScalingStore.getInitialState();
  const failures = useFailureStore.getInitialState();
  useScalingStore.setState({
    virtualUsers: saved?.virtualUsers ?? scaling.virtualUsers,
    requestsPerVu: saved?.requestsPerVu ?? scaling.requestsPerVu,
    trafficPattern: saved?.trafficPattern ?? scaling.trafficPattern,
    loadBalancerAlgo: saved?.loadBalancerAlgo ?? scaling.loadBalancerAlgo,
    scalingPolicies: saved?.scalingPolicies ?? {},
    nodeReplicas: {},
    estimatedMonthlyCost: 0,
    generationLogs: [],
  });
  useFailureStore.setState({
    config: { ...failures.config, ...saved?.failures },
    downNodes: saved?.downNodes ?? {},
    healthStatus: {},
  });
  useMetricsStore.setState({ pastRuns: saved?.runs ?? [] });
}

export function isSameSettings(a: ProjectSettings, b: ProjectSettings): boolean {
  return (Object.keys(a) as (keyof ProjectSettings)[]).every((key) => a[key] === b[key]);
}

/** Calls back when a setting changes, but not for the live numbers in the same stores. */
export function watchSettings(onChange: () => void): () => void {
  let last = readSettings();
  const check = () => {
    const now = readSettings();
    if (isSameSettings(now, last)) return;
    last = now;
    onChange();
  };
  const stops = [useScalingStore.subscribe(check), useFailureStore.subscribe(check), useMetricsStore.subscribe(check)];
  return () => stops.forEach((stop) => stop());
}
