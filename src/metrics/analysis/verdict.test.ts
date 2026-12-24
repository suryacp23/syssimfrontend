import { describe, expect, it } from 'vitest';
import { useMetricsStore, type AggregateMetrics, type NodeMetricsSummary } from '@/store/metricsStore';
import { getVerdict } from './verdict';

const metrics = (m: Partial<AggregateMetrics>): AggregateMetrics => ({ ...useMetricsStore.getInitialState().metrics, ...m });
const node = (nodeId: string, n: Partial<NodeMetricsSummary> = {}): NodeMetricsSummary => ({
  nodeId,
  nodeName: nodeId,
  nodeType: 'api',
  processedRequests: 0,
  averageLatency: 0,
  cacheHits: 0,
  cacheMisses: 0,
  activeRequests: 0,
  dequeued: 0,
  dropped: 0,
  ...n,
});

describe('getVerdict', () => {
  it('has nothing to say before the first request finishes', () => {
    expect(getVerdict(metrics({}), {}, false).tone).toBe('neutral');
  });

  it('names the slowest component when all is well', () => {
    const nodes = { api: node('API', { averageLatency: 15 }), db: node('Database', { averageLatency: 50 }) };
    const verdict = getVerdict(metrics({ completedRequests: 1000 }), nodes, true);
    expect(verdict).toMatchObject({ tone: 'good', title: 'All 1,000 requests got an answer' });
    expect(verdict.detail).toContain('Database took the most time, 50 ms');
  });

  it('names the full component as the bottleneck, not the slowest one', () => {
    const nodes = { api: node('API', { averageLatency: 900 }), db: node('Database', { averageLatency: 50, dropped: 300 }) };
    const verdict = getVerdict(metrics({ completedRequests: 700, failedRequests: 300 }), nodes, true);
    expect(verdict).toMatchObject({ tone: 'bad', title: '300 of 1,000 requests failed' });
    expect(verdict.detail).toContain('Database was full and turned away 300');
  });

  it('explains timeouts, and calls a few failures a warning', () => {
    const nodes = { db: node('Database', { averageLatency: 500 }) };
    const verdict = getVerdict(metrics({ completedRequests: 990, failedRequests: 10, timeoutCount: 10 }), nodes, true);
    expect(verdict.tone).toBe('warning');
    expect(verdict.detail).toContain('timed out. Database was the slowest');
  });
});
