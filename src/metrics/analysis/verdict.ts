import type { AggregateMetrics, NodeMetricsSummary } from '@/store/metricsStore';

export interface Verdict {
  tone: 'good' | 'warning' | 'bad' | 'neutral';
  title: string;
  detail: string;
}

/** The result of a run in one sentence, and the component that explains it. */
export function getVerdict(
  metrics: AggregateMetrics,
  nodes: Record<string, NodeMetricsSummary>,
  isCompleted: boolean
): Verdict {
  const finished = metrics.completedRequests + metrics.failedRequests;
  if (finished === 0) {
    return { tone: 'neutral', title: 'No results yet', detail: 'Numbers appear as soon as the first requests finish.' };
  }

  const list = Object.values(nodes).filter((n) => n.nodeType !== 'client');
  const most = (value: (n: NodeMetricsSummary) => number) =>
    list.reduce<NodeMetricsSummary | undefined>((a, b) => (!a || value(b) > value(a) ? b : a), undefined);
  const count = (n: number) => n.toLocaleString();

  if (metrics.failedRequests === 0) {
    const slowest = most((n) => n.averageLatency);
    return {
      tone: 'good',
      title: isCompleted ? `All ${count(finished)} requests got an answer` : `All ${count(finished)} requests so far got an answer`,
      detail:
        slowest && slowest.averageLatency > 0
          ? `${slowest.nodeName} took the most time, ${count(slowest.averageLatency)} ms a request.`
          : `They took ${count(metrics.averageLatency)} ms on average.`,
    };
  }

  const share = metrics.failedRequests / finished;
  const fullest = most((n) => n.dropped);
  let detail =
    list.length > 0
      ? 'A component was down, or requests got lost on the network.'
      : 'The Real Docker window counts the answers by status code.';
  if (fullest && fullest.dropped > 0) {
    detail = `${fullest.nodeName} was full and turned away ${count(fullest.dropped)}. That is the bottleneck.`;
  } else if (metrics.timeoutCount > 0) {
    const slowest = most((n) => n.averageLatency);
    detail = `Requests waited too long and timed out${slowest ? `. ${slowest.nodeName} was the slowest component` : ''}.`;
  }
  return {
    tone: share >= 0.05 ? 'bad' : 'warning',
    title: `${count(metrics.failedRequests)} of ${count(finished)} requests failed`,
    detail,
  };
}
