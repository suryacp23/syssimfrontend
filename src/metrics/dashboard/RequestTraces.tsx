"use client";

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { RequestState } from '@/simulation/request/RequestState';
import type { SimRequest } from '@/simulation/request/SimRequest';
import { useCanvasStore } from '@/store/canvasStore';
import { useSimulationStore } from '@/store/simulationStore';

type Filter = 'all' | RequestState.COMPLETED | RequestState.FAILED;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: RequestState.COMPLETED, label: 'Succeeded' },
  { value: RequestState.FAILED, label: 'Failed' },
];

const ms = (n: number) => `${Math.round(n).toLocaleString()} ms`;

/** Follows single requests from step to step. */
export function RequestTraces() {
  const { requests, selectedRequestId, setSelectedRequestId } = useSimulationStore();
  const isDocker = useSimulationStore((s) => s.mode === 'docker');
  const [filter, setFilter] = useState<Filter>('all');
  const nodes = useCanvasStore((s) => (s.activeProjectId ? s.projects[s.activeProjectId]?.nodes : undefined)) ?? [];
  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;

  const shown = requests.filter((r) => filter === 'all' || r.status === filter);
  const selected = shown.find((r) => r.id === selectedRequestId) ?? shown[0];

  return (
    <div className="grid gap-8 md:grid-cols-[260px_1fr]">
      <div>
        <p className="mb-3 text-xs text-muted-foreground">{isDocker ? `The last ${requests.length} requests in the container logs.` : `${requests.length} requests, spread over the run, are recorded step by step.`}</p>
        <div className="mb-2 flex gap-1" role="group" aria-label="Show requests">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cn('cursor-pointer rounded-md px-2.5 py-1.5 text-xs', filter === f.value ? 'bg-accent font-medium' : 'text-muted-foreground hover:text-foreground')}
            >
              {f.label}
            </button>
          ))}
        </div>
        <ul className="-mx-2 max-h-72 overflow-y-auto md:max-h-[60vh]">
          {shown.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                aria-current={r.id === selected?.id || undefined}
                onClick={() => setSelectedRequestId(r.id)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-sm tabular-nums hover:bg-accent',
                  r.id === selected?.id && 'bg-accent'
                )}
              >
                <span className="flex items-center gap-2">
                  <span className={cn('h-1.5 w-1.5 rounded-full', r.status === 'COMPLETED' ? 'bg-emerald-400' : r.status === 'FAILED' ? 'bg-rose-500' : 'bg-sky-400')} />
                  {r.id}
                  {r.status === 'FAILED' && <span className="sr-only">failed</span>}
                </span>
                <span className="text-muted-foreground">{r.latency > 0 ? ms(r.latency) : ''}</span>
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 && (
          <p className="py-6 text-sm text-muted-foreground">
            {filter === RequestState.FAILED ? 'None of the recorded requests failed.' : 'Nothing to show yet.'}
          </p>
        )}
      </div>

      {selected && <Trace request={selected} nameOf={nameOf} />}
    </div>
  );
}

/** Every step of one request. The bar shows when it began and how long until the next one. */
function Trace({ request, nameOf }: { request: SimRequest; nameOf: (id: string) => string }) {
  const total = Math.max(1, request.latency, ...request.logs.map((l) => l.timestamp - request.createdAt));
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold">
        {request.id}{' '}
        <span className="font-normal text-muted-foreground">
          {request.status === 'FAILED' ? 'failed after' : 'took'} {ms(request.latency)}
          {request.retryCount > 0 && `, ${request.retryCount} ${request.retryCount === 1 ? 'retry' : 'retries'}`}
        </span>
      </h3>
      <ol className="mt-4">
        {request.logs.map((log, i) => {
          const start = log.timestamp - request.createdAt;
          const end = request.logs[i + 1] ? request.logs[i + 1].timestamp - request.createdAt : start;
          return (
            <li key={i} className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-border/60 py-2 text-sm last:border-0 lg:grid-cols-[minmax(220px,2fr)_70px_3fr] lg:items-center">
              <span>
                <span className="font-medium">{nameOf(log.nodeId)}</span>{' '}
                <span className="text-muted-foreground">{log.event}</span>
              </span>
              <span className="text-right tabular-nums text-muted-foreground">{ms(start)}</span>
              <span className="relative col-span-2 mt-1.5 h-1.5 rounded-full bg-[var(--scene-dim)]/30 lg:col-span-1 lg:mt-0" aria-hidden="true">
                <span
                  className={cn('absolute h-full min-w-1 rounded-full', i === request.logs.length - 1 && request.status === 'FAILED' ? 'bg-rose-500' : 'bg-sky-400')}
                  style={{ left: `${Math.min(99, (start / total) * 100)}%`, width: `${((end - start) / total) * 100}%` }}
                />
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
