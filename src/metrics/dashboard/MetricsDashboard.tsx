"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { Download, GitCompareArrows, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useProject } from '@/hooks/useProjects';
import { cn } from '@/lib/utils';
import { useMetricsStore, type AggregateMetrics, type MetricAlert } from '@/store/metricsStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore } from '@/store/simulationStore';
import { getVerdict, type Verdict } from '../analysis/verdict';
import { TimelineChart } from '../charts/TimelineChart';
import { ComponentTable } from './ComponentTable';
import { RequestTraces } from './RequestTraces';

const TABS = ['Overview', 'Requests', 'Compare'] as const;
type Tab = (typeof TABS)[number];

const TONE: Record<Verdict['tone'], string> = {
  good: 'bg-emerald-400',
  warning: 'bg-amber-400',
  bad: 'bg-rose-500',
  neutral: 'bg-[var(--scene-dim)]',
};

const ms = (n: number) => `${Math.round(n).toLocaleString()} ms`;

export function MetricsDashboard() {
  const isOpen = useMetricsStore((s) => s.isFullDashboardOpen);
  return isOpen ? <Report /> : null;
}

/** The full report over the canvas: the verdict first, then the numbers, then the evidence. */
function Report() {
  const { metrics, history, nodeMetrics, alerts, pastRuns, saveRun, toggleFullDashboard } = useMetricsStore();
  const isCompleted = useSimulationStore((s) => s.isCompleted);
  const isDocker = useSimulationStore((s) => s.mode === 'docker');
  const estimate = useScalingStore((s) => s.estimatedMonthlyCost);
  const cost = isDocker ? undefined : estimate;
  const { data: project } = useProject(useParams().id as string);
  const name = project?.title ?? 'Simulation';
  const [tab, setTab] = useState<Tab>('Overview');
  const verdict = getVerdict(metrics, nodeMetrics, isCompleted);

  const id = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') toggleFullDashboard(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [toggleFullDashboard]);

  const onTabKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    setTab(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };

  const save = () => {
    saveRun(name, cost);
    toast.success('Saved. Change the design, run it again, and compare.');
  };
  const file = `simulation-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const downloadJson = () =>
    download(`${file}.json`, 'application/json', JSON.stringify({ name, date: new Date().toISOString(), metrics, components: nodeMetrics, timeline: history, events: alerts }, null, 2));
  const downloadCsv = () =>
    download(
      `${file}.csv`,
      'text/csv',
      [
        'Time (s),Average latency (ms),P95 latency (ms),P99 latency (ms),Requests per second,Active requests,Cache hits (%)',
        ...history.map((p) => [p.time, p.avgLatency, p.p95Latency, p.p99Latency, p.throughput, p.activeRequests, p.cacheHitRatio].join(',')),
      ].join('\n')
    );

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} className="fixed inset-0 z-50 flex flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-4 sm:px-6">
        <h1 id={`${id}-title`} className="mr-auto truncate font-semibold">
          {name} <span className="font-normal text-muted-foreground">report</span>
        </h1>
        {isCompleted && (
          <Button variant="outline" size="sm" className="cursor-pointer gap-1.5" onClick={save}>
            <GitCompareArrows className="h-3.5 w-3.5" />
            <span className="max-sm:sr-only">Save to compare</span>
          </Button>
        )}
        <Button variant="ghost" size="sm" className="cursor-pointer gap-1.5" onClick={downloadJson} aria-label="Download as JSON">
          <Download className="h-3.5 w-3.5" />
          JSON
        </Button>
        <Button variant="ghost" size="sm" className="cursor-pointer gap-1.5" onClick={downloadCsv} aria-label="Download the timeline as CSV">
          <Download className="h-3.5 w-3.5" />
          CSV
        </Button>
        <Button ref={closeRef} variant="ghost" size="icon" className="cursor-pointer" onClick={() => toggleFullDashboard(false)} aria-label="Close the report">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <section aria-live={isCompleted ? 'polite' : 'off'}>
            <h2 className="flex items-baseline gap-3 text-2xl font-semibold tracking-tight">
              <span className={cn('h-2.5 w-2.5 shrink-0 self-center rounded-full', TONE[verdict.tone])} />
              {verdict.title}
            </h2>
            <p className="mt-1 pl-[22px] text-muted-foreground">
              {verdict.detail}
              {!isCompleted && ' The run is not finished yet.'}
            </p>
          </section>

          <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5 border-y py-5 sm:grid-cols-4 lg:grid-cols-7">
            <Figure label="Succeeded" value={`${metrics.successRate}%`} />
            <Figure label="Average latency" value={ms(metrics.averageLatency)} />
            <Figure label="P95 latency" value={ms(metrics.p95Latency)} />
            <Figure label="P99 latency" value={ms(metrics.p99Latency)} />
            <Figure label="Most in a second" value={metrics.peakThroughput.toLocaleString()} />
            <Figure label="Cache hits" value={metrics.cacheHits + metrics.cacheMisses > 0 ? `${metrics.cacheHitRatio}%` : '–'} />
            <Figure label="Cost a month" value={cost === undefined ? '–' : `$${cost.toLocaleString()}`} />
          </dl>
          <Protection metrics={metrics} />

          <div role="tablist" aria-label="Parts of the report" onKeyDown={onTabKey} className="mb-7 mt-8 flex gap-6 border-b">
            {TABS.map((t) => (
              <button
                key={t}
                id={`${id}-${t}`}
                type="button"
                role="tab"
                aria-selected={tab === t}
                aria-controls={`${id}-panel`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
                className={cn(
                  '-mb-px cursor-pointer border-b-2 pb-2.5 text-sm font-medium',
                  tab === t ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {t}
                {t === 'Compare' && pastRuns.length > 0 && ` (${pastRuns.length})`}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`}>
            {tab === 'Overview' && (
              <div className="space-y-10">
                <div className="grid gap-8 lg:grid-cols-2">
                  <TimelineChart
                    title="Latency"
                    unit="ms"
                    data={history}
                    series={[
                      { key: 'p99Latency', name: 'P99', color: '#fb7185' },
                      { key: 'p95Latency', name: 'P95', color: '#fbbf24' },
                      { key: 'avgLatency', name: 'Average', color: '#60a5fa' },
                    ]}
                  />
                  <TimelineChart title="Requests finished per second" unit="/s" data={history} series={[{ key: 'throughput', name: 'Finished', color: '#34d399' }]} />
                </div>
                <Section title="Components">
                  {isDocker ? (
                    <p className="text-sm text-muted-foreground">
                      Real Docker measures whole requests, so there are no figures for each component.
                    </p>
                  ) : (
                    <ComponentTable nodes={nodeMetrics} />
                  )}
                </Section>
                {alerts.length > 0 && (
                  <Section title="What happened">
                    <Events alerts={alerts} />
                  </Section>
                )}
              </div>
            )}
            {tab === 'Requests' && <RequestTraces />}
            {tab === 'Compare' && <Compare current={{ ...metrics, cost }} canSave={isCompleted} onSave={save} />}
          </div>
        </div>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/** Retries, timeouts and circuit breakers, only when they did something. */
function Protection({ metrics }: { metrics: AggregateMetrics }) {
  const parts = [
    metrics.retryCount > 0 && `${metrics.retryCount.toLocaleString()} retries`,
    metrics.timeoutCount > 0 && `${metrics.timeoutCount.toLocaleString()} timeouts`,
    metrics.circuitBreakerTrips > 0 && `circuit breaker opened ${metrics.circuitBreakerTrips === 1 ? 'once' : `${metrics.circuitBreakerTrips} times`}`,
  ].filter(Boolean);
  return parts.length > 0 ? <p className="mt-3 text-sm text-muted-foreground">Along the way: {parts.join(', ')}.</p> : null;
}

function Events({ alerts }: { alerts: MetricAlert[] }) {
  return (
    <ol className="text-sm">
      {alerts.map((a) => (
        <li key={a.id} className="flex items-baseline gap-3 border-b border-border/60 py-2 last:border-0">
          <span className="w-10 shrink-0 text-right tabular-nums text-muted-foreground">{a.timestamp} s</span>
          <span className={cn('h-1.5 w-1.5 shrink-0 self-center rounded-full', a.type === 'error' ? 'bg-rose-500' : a.type === 'warning' ? 'bg-amber-400' : 'bg-sky-400')} />
          <span>{a.message}</span>
        </li>
      ))}
    </ol>
  );
}

type Result = AggregateMetrics & { cost?: number };

const COLUMNS: { label: string; value: (m: Result) => number | undefined; show: (n: number) => string; best: 'high' | 'low' }[] = [
  { label: 'Succeeded', value: (m) => m.successRate, show: (n) => `${n}%`, best: 'high' },
  { label: 'Average', value: (m) => m.averageLatency, show: ms, best: 'low' },
  { label: 'P95', value: (m) => m.p95Latency, show: ms, best: 'low' },
  { label: 'P99', value: (m) => m.p99Latency, show: ms, best: 'low' },
  { label: 'Most in a second', value: (m) => m.peakThroughput, show: (n) => n.toLocaleString(), best: 'high' },
  { label: 'Cost a month', value: (m) => m.cost, show: (n) => `$${n.toLocaleString()}`, best: 'low' },
];

function Compare({ current, canSave, onSave }: { current: Result; canSave: boolean; onSave: () => void }) {
  const pastRuns = useMetricsStore((s) => s.pastRuns);
  if (pastRuns.length === 0) {
    return (
      <div className="max-w-md py-4">
        <h3 className="font-semibold">Compare two designs</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Save this run, change something on the canvas, and run it again. Both results then stand here side by side.
        </p>
        <Button size="sm" className="mt-4 cursor-pointer" disabled={!canSave} onClick={onSave}>
          Save this run
        </Button>
        {!canSave && <p className="mt-2 text-xs text-muted-foreground">You can save it when it has finished.</p>}
      </div>
    );
  }

  const rows = [{ id: 'current', name: 'This run', metrics: current }, ...pastRuns.map((r) => ({ id: r.id, name: `${r.projectName}, ${r.timestamp}`, metrics: { ...r.metrics, cost: r.cost } })).reverse()];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b">
            <th className="py-2 pr-4 text-left font-medium">Run</th>
            {COLUMNS.map((c) => (
              <th key={c.label} className="px-4 py-2 text-right font-medium">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60 last:border-0">
              <th scope="row" className="py-2.5 pr-4 text-left font-medium">{row.name}</th>
              {COLUMNS.map((c) => {
                const all = rows.map((r) => c.value(r.metrics)).filter((v) => v !== undefined);
                const value = c.value(row.metrics);
                const isBest = new Set(all).size > 1 && value === (c.best === 'high' ? Math.max(...all) : Math.min(...all));
                return (
                  <td key={c.label} className={cn('px-4 py-2.5 text-right', isBest ? 'font-semibold text-emerald-400' : 'text-muted-foreground')}>
                    {value === undefined ? '–' : c.show(value)}
                    {isBest && <span className="sr-only"> (best)</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted-foreground">Green is the best value in its column.</p>
    </div>
  );
}

function download(name: string, type: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
