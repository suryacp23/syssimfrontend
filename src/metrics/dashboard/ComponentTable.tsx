import { cn } from '@/lib/utils';
import type { NodeMetricsSummary } from '@/store/metricsStore';

/** What each component did, with the one that turned requests away or took longest at the top. */
export function ComponentTable({ nodes }: { nodes: Record<string, NodeMetricsSummary> }) {
  const rows = Object.values(nodes)
    .filter((n) => n.nodeType !== 'client')
    .sort((a, b) => b.dropped - a.dropped || b.averageLatency - a.averageLatency);
  const longest = Math.max(1, ...rows.map((n) => n.averageLatency));

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">No component has handled a request yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-2 pr-4 text-left font-medium">Component</th>
            <th className="px-4 py-2 text-right font-medium">Handled</th>
            <th className="px-4 py-2 text-right font-medium">Turned away</th>
            <th className="px-4 py-2 text-right font-medium">Cache hits</th>
            <th className="w-2/5 py-2 pl-4 text-left font-medium">Average time, waiting included</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((n) => {
            const lookups = n.cacheHits + n.cacheMisses;
            return (
              <tr key={n.nodeId} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-2.5 pr-4 text-left font-medium">
                  {n.nodeName}
                </th>
                <td className="px-4 py-2.5 text-right">{n.processedRequests.toLocaleString()}</td>
                <td className={cn('px-4 py-2.5 text-right', n.dropped > 0 ? 'font-semibold text-rose-400' : 'text-muted-foreground')}>
                  {n.dropped > 0 ? n.dropped.toLocaleString() : '–'}
                </td>
                <td className="px-4 py-2.5 text-right text-muted-foreground">
                  {lookups > 0 ? `${Math.round((n.cacheHits / lookups) * 100)}%` : '–'}
                </td>
                <td className="py-2.5 pl-4">
                  <div className="flex items-center gap-3">
                    <span className="w-16 shrink-0">{n.averageLatency.toLocaleString()} ms</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--scene-dim)]/40">
                      <span
                        className={cn('block h-full rounded-full', n.dropped > 0 ? 'bg-rose-500' : 'bg-sky-400')}
                        style={{ width: `${(n.averageLatency / longest) * 100}%` }}
                      />
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
