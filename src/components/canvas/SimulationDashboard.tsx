"use client";

import React from 'react';
import { ChevronRight, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { SimRequest } from '@/simulation/request/SimRequest';
import { useCanvasStore } from '@/store/canvasStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore } from '@/store/simulationStore';

const ms = (value: number) => `${Math.round(value).toLocaleString()} ms`;

/** The results beside the canvas, during and after a run. */
export function SimulationDashboard() {
  const { isRunning, isCompleted, isPaused, requests, selectedRequestId, setSelectedRequestId } = useSimulationStore();
  const isDocker = useSimulationStore((s) => s.mode === 'docker');
  const metrics = useMetricsStore((s) => s.metrics);
  const recommendations = useMetricsStore((s) => s.recommendations);
  const openReport = useMetricsStore((s) => s.toggleFullDashboard);
  const planned = useScalingStore((s) => s.virtualUsers * s.requestsPerVu);
  const cost = useScalingStore((s) => s.estimatedMonthlyCost);
  const { activeProjectId, projects } = useCanvasStore();

  if (!isRunning) return null;

  const nodes = activeProjectId ? projects[activeProjectId]?.nodes || [] : [];
  const nameOf = (nodeId: string) => nodes.find((n) => n.id === nodeId)?.data?.label || nodeId;
  const selected = requests.find((r) => r.id === selectedRequestId);

  const finished = metrics.completedRequests + metrics.failedRequests;
  // Requests start one by one, so count against the whole planned load while running.
  const total = isCompleted ? metrics.totalRequests : Math.max(planned, metrics.totalRequests);
  const share = (n: number) => `${total > 0 ? (n / total) * 100 : 0}%`;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l bg-card p-4">
      <section>
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">{isCompleted ? 'Finished' : isPaused ? 'Paused' : 'Running'}</h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            {finished.toLocaleString()} of {total.toLocaleString()} requests
          </span>
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-[var(--scene-dim)]">
          <div className="bg-emerald-400 transition-[width] duration-200" style={{ width: share(metrics.completedRequests) }} />
          <div className="bg-rose-500 transition-[width] duration-200" style={{ width: share(metrics.failedRequests) }} />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          <Figure label="Succeeded" value={finished > 0 ? `${metrics.successRate}%` : '–'} />
          <Figure
            label="Failed"
            value={metrics.failedRequests.toLocaleString()}
            className={metrics.failedRequests > 0 ? 'text-rose-400' : undefined}
          />
          <Figure label="Average latency" value={ms(metrics.averageLatency)} />
          <Figure label="P95 latency" value={ms(metrics.p95Latency)} />
          <Figure label="In flight" value={metrics.activeRequests.toLocaleString()} />
          <Figure
            label="Cache hits"
            value={metrics.cacheHits + metrics.cacheMisses > 0 ? `${metrics.cacheHitRatio}%` : '–'}
          />
          {isCompleted && !isDocker && <Figure label="Estimated cost" value={`$${cost.toLocaleString()} a month`} />}
        </div>

        <Button variant="outline" size="sm" className="mt-4 w-full cursor-pointer" onClick={() => openReport(true)}>
          Open full report
        </Button>
      </section>

      {isCompleted && recommendations.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold">What to improve</h3>
          <div className="space-y-2">
            {recommendations.map((rec, i) => (
              <div key={i} className="rounded-lg bg-[var(--bench)] p-3 text-xs leading-relaxed">
                <div className={cn('flex items-center gap-1.5 font-medium', rec.severity === 'high' ? 'text-rose-400' : 'text-amber-400')}>
                  <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
                  {rec.nodeName}
                </div>
                <p className="mt-1">{rec.issue}</p>
                <p className="mt-1 text-muted-foreground">{rec.recommendation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {selected ? (
        <RequestDetail request={selected} nameOf={nameOf} onClose={() => setSelectedRequestId(null)} />
      ) : (
        <section className="flex min-h-40 flex-1 flex-col">
          <h3 className="mb-1 text-sm font-semibold">Recorded requests</h3>
          <div className="-mx-2 min-h-0 flex-1 overflow-y-auto">
            {requests.map((request) => (
              <button
                key={request.id}
                type="button"
                onClick={() => setSelectedRequestId(request.id)}
                className="flex w-full cursor-pointer items-center justify-between rounded-md px-2 py-1.5 text-left text-xs tabular-nums hover:bg-accent"
              >
                <span className="flex items-center gap-2">
                  <span className={cn('h-1.5 w-1.5 rounded-full', lampOf(request))} />
                  {request.id}
                </span>
                <span className="text-muted-foreground">{request.latency > 0 ? ms(request.latency) : ''}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}

function Figure({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('text-lg font-semibold leading-6 tabular-nums', className)}>{value}</div>
    </div>
  );
}

function RequestDetail({
  request,
  nameOf,
  onClose,
}: {
  request: SimRequest;
  nameOf: (id: string) => string;
  onClose: () => void;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <span className={cn('h-1.5 w-1.5 rounded-full', lampOf(request))} />
          {request.id}
        </h3>
        <button type="button" onClick={onClose} aria-label="Back to the list" className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1 text-xs">
        {request.path.map((nodeId, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
            <span>{nameOf(nodeId)}</span>
          </React.Fragment>
        ))}
      </div>
      <ol className="space-y-1.5 border-l pl-3 text-xs leading-snug">
        {request.logs.map((log, i) => (
          <li key={i}>
            <span className="tabular-nums text-muted-foreground">{ms(log.timestamp - request.createdAt)}</span>{' '}
            <span className="font-medium">{nameOf(log.nodeId)}</span>{' '}
            <span className="text-muted-foreground">{log.event}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function lampOf(request: SimRequest): string {
  if (request.status === 'COMPLETED') return 'bg-emerald-400';
  if (request.status === 'FAILED') return 'bg-rose-500';
  if (request.status === 'CREATED') return 'bg-[var(--scene-dim)]';
  return 'bg-sky-400';
}
