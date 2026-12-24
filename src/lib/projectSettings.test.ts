import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFailureStore } from '@/store/failureStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useScalingStore } from '@/store/scalingStore';
import { DEFAULT_SCALING_POLICY } from '@/simulation/load/ScalingPolicy';
import { applySettings, readSettings, watchSettings } from './projectSettings';

beforeEach(() => applySettings());

const changeEverything = () => {
  useScalingStore.getState().setVirtualUsers(777);
  useScalingStore.getState().setLoadBalancerAlgo('random');
  useScalingStore.getState().setScalingPolicy('api', { ...DEFAULT_SCALING_POLICY, enabled: true });
  useFailureStore.getState().setConfig({ redisDown: true, retryCount: 2 });
  useFailureStore.getState().toggleNodeDown('db');
  useMetricsStore.getState().saveRun('Shop', 60);
};

describe('project settings', () => {
  it('survive being saved as JSON and opened again', () => {
    changeEverything();
    const saved = JSON.parse(JSON.stringify(readSettings()));
    applySettings();
    expect(readSettings()).not.toEqual(saved);
    applySettings(saved);
    expect(readSettings()).toEqual(saved);
  });

  it('do not leak into a project that has none saved', () => {
    const defaults = readSettings();
    changeEverything();
    applySettings(null);
    expect(readSettings()).toEqual(defaults);
  });

  it('count as changed when a setting changes, not when live numbers do', () => {
    const onChange = vi.fn();
    const stop = watchSettings(onChange);
    useFailureStore.getState().setNodeHealth('api', 'slow');
    useScalingStore.getState().setNodeReplicas('api', 3);
    useMetricsStore.getState().resetMetrics();
    expect(onChange).not.toHaveBeenCalled();

    useScalingStore.getState().setRequestsPerVu(3);
    useFailureStore.getState().toggleNodeDown('api');
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    useScalingStore.getState().setRequestsPerVu(4);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
