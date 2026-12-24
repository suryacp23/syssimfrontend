"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Container, Play, Square, RefreshCw, AlertCircle, CheckCircle2, Loader2, Terminal, Camera, Activity } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useCanvasStore } from '@/store/canvasStore';
import { useScalingStore } from '@/store/scalingStore';
import { useFailureStore } from '@/store/failureStore';
import { useSimulationStore } from '@/store/simulationStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useProject } from '@/hooks/useProjects';
import { getApiErrorMessage } from '@/lib/errors';
import {
  countServiceRequestLines,
  createMirrorTracker,
  disposeMirrorTracker,
  syncLiveDockerToCanvas,
} from '@/lib/sandboxLiveSync';
import {
  SandboxHealthResponse,
  SandboxStatusResponse,
  sandboxService,
} from '@/services/sandboxService';

interface RealSandboxDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ACTIVE_STATES = new Set(['INITIALIZING', 'STARTING', 'HEALTH_CHECK', 'LOAD_TESTING']);

export function RealSandboxDialog({ open, onOpenChange }: RealSandboxDialogProps) {
  const { id } = useParams();
  const projectId = typeof id === 'string' ? id : '';
  const { data: project } = useProject(projectId);

  const activeProjectId = useCanvasStore((state) => state.activeProjectId);
  const projects = useCanvasStore((state) => state.projects);
  const virtualUsers = useScalingStore((state) => state.virtualUsers);
  const requestsPerVu = useScalingStore((state) => state.requestsPerVu);
  const loadBalancerAlgo = useScalingStore((state) => state.loadBalancerAlgo);
  const failureConfig = useFailureStore((state) => state.config);

  const [health, setHealth] = useState<SandboxHealthResponse | null>(null);
  const [run, setRun] = useState<SandboxStatusResponse | null>(null);
  const [serviceLogs, setServiceLogs] = useState<Record<string, string[]>>({});
  const [showTerminals, setShowTerminals] = useState(true);
  const [isChecking, setIsChecking] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mirrorTrackerRef = useRef(createMirrorTracker());
  const serviceLogsRef = useRef<Record<string, string[]>>({});

  useEffect(() => {
    serviceLogsRef.current = serviceLogs;
  }, [serviceLogs]);

  // After leaving the project nobody can see or stop the containers any more, so stop them here.
  const isMountedRef = useRef(true);
  const openRunIdRef = useRef<string | null>(null);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      disposeMirrorTracker(mirrorTrackerRef.current);
      if (openRunIdRef.current) sandboxService.stopRun(openRunIdRef.current).catch(() => undefined);
    };
  }, []);

  const cappedVus = Math.max(1, Math.min(50, virtualUsers));
  const cappedReqs = Math.max(1, Math.min(20, requestsPerVu));

  const checkDocker = async () => {
    setIsChecking(true);
    setError(null);
    try {
      const res = await sandboxService.getHealth();
      setHealth(res);
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Unable to reach backend sandbox endpoint.'));
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    sandboxService
      .getHealth()
      .then((res) => {
        if (active) setHealth(res);
      })
      .catch((err: unknown) => {
        if (active) setError(getApiErrorMessage(err, 'Unable to reach backend sandbox endpoint.'));
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Keep polling status even when modal is minimized so the live canvas stays mirrored.
  useEffect(() => {
    if (!run || !ACTIVE_STATES.has(run.state)) return;
    let active = true;
    const timer = setInterval(() => {
      sandboxService
        .getStatus(run.runId)
        .then((next) => {
          if (!active) return;
          setRun(next);
          const canvasData = activeProjectId ? projects[activeProjectId] : undefined;
          if (canvasData) {
            syncLiveDockerToCanvas(
              next,
              serviceLogsRef.current,
              canvasData.nodes,
              canvasData.edges,
              mirrorTrackerRef.current
            );
          }
        })
        .catch(() => {
          // Ignore transient polling failures while tearing down
        });
    }, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [run, activeProjectId, projects]);

  const latestRef = useRef({ run, canvas: activeProjectId ? projects[activeProjectId] : undefined });
  useEffect(() => {
    latestRef.current = { run, canvas: activeProjectId ? projects[activeProjectId] : undefined };
  }, [run, activeProjectId, projects]);

  const runId = run?.runId;
  const isActiveRun = run !== null && ACTIVE_STATES.has(run.state);

  // Reads the container logs, one request at a time. It must not depend on `run` itself: that
  // changes every second, and reading the logs takes longer, so no answer would ever be used.
  useEffect(() => {
    if (!runId || (!open && !isActiveRun)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const fetchLogs = async () => {
      try {
        const logs = await sandboxService.getLogs(runId);
        if (!active) return;
        setServiceLogs(logs);
        const { run: latest, canvas } = latestRef.current;
        if (latest && canvas) {
          syncLiveDockerToCanvas(latest, logs, canvas.nodes, canvas.edges, mirrorTrackerRef.current);
        }
      } catch {
        // Read-only view: a failed read must not disturb the run. The next one may work.
      }
      if (active && isActiveRun) timer = setTimeout(fetchLogs, 1500);
    };

    fetchLogs();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, runId, isActiveRun]);

  const handleStart = async () => {
    const data = activeProjectId ? projects[activeProjectId] : undefined;
    if (!data || data.nodes.length === 0) {
      setError('Add nodes to the canvas before starting a real Docker run.');
      return;
    }

    setIsBusy(true);
    setError(null);
    setServiceLogs({});
    disposeMirrorTracker(mirrorTrackerRef.current);
    mirrorTrackerRef.current = createMirrorTracker();
    try {
      const started = await sandboxService.startRun({
        projectName: project?.title ?? 'sysdesign-sim',
        diagram: { nodes: data.nodes, edges: data.edges },
        virtualUsers: cappedVus,
        requestsPerVu: cappedReqs,
        loadBalancerAlgo,
        packetLossPercent: failureConfig.packetLoss,
        networkDelayMs: failureConfig.networkDelay,
      });
      if (!isMountedRef.current) {
        sandboxService.stopRun(started.runId).catch(() => undefined);
        return;
      }
      openRunIdRef.current = started.runId;
      useSimulationStore.getState().startDockerMirror();
      setRun(started);
      syncLiveDockerToCanvas(started, {}, data.nodes, data.edges, mirrorTrackerRef.current);
      toast.success('Real Docker sandbox starting & mirroring live to canvas');
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Failed to start Docker sandbox.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleStop = async () => {
    if (!run) return;
    setIsBusy(true);
    try {
      const stopped = await sandboxService.stopRun(run.runId);
      setRun(stopped);
      openRunIdRef.current = null;
      toast.info('Sandbox containers stopped.');
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, 'Failed to stop sandbox containers.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleCaptureSnapshot = () => {
    if (!run) return;
    const total = run.completedRequests + run.failedRequests;
    const successRate = total > 0 ? Math.round((run.completedRequests / total) * 1000) / 10 : 0;
    const nodeMetrics = Object.fromEntries(
      run.services.map((svc) => [
        svc,
        {
          nodeId: svc,
          nodeName: svc,
          nodeType: svc.includes('db') || svc.includes('postgres') ? 'database' : svc.includes('redis') ? 'redis' : svc.includes('queue') ? 'queue' : svc.includes('lb') ? 'loadBalancer' : svc.includes('cdn') ? 'cdn' : 'api',
          processedRequests: countServiceRequestLines(serviceLogs[svc] ?? []),
          averageLatency: run.avgLatencyMs,
          cacheHits: 0,
          cacheMisses: 0,
          activeRequests: 0,
          dequeued: 0,
          dropped: 0,
        },
      ])
    );

    useMetricsStore.getState().addSnapshotRun({
      id: `docker-${run.runId}`,
      timestamp: new Date().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
      projectName: `${project?.title ?? 'Sandbox'} (Real Docker)`,
      metrics: {
        totalRequests: run.totalRequests,
        activeRequests: Math.max(0, run.totalRequests - total),
        completedRequests: run.completedRequests,
        failedRequests: run.failedRequests,
        successRate,
        averageLatency: run.avgLatencyMs,
        minLatency: run.minLatencyMs,
        maxLatency: run.maxLatencyMs,
        medianLatency: run.avgLatencyMs,
        p95Latency: run.p95LatencyMs,
        p99Latency: run.p99LatencyMs,
        currentThroughput: 0,
        averageThroughput: 0,
        peakThroughput: 0,
        cacheHits: 0,
        cacheMisses: 0,
        cacheHitRatio: 0,
        retryCount: 0,
        timeoutCount: 0,
        circuitBreakerTrips: 0,
      },
      nodeMetrics,
      recommendations: [],
    });
    toast.success('Real Docker snapshot saved to Observability → Compare');
  };

  const handleShowLiveCanvas = () => {
    const data = activeProjectId ? projects[activeProjectId] : undefined;
    if (run && data) {
      syncLiveDockerToCanvas(
        run,
        serviceLogsRef.current,
        data.nodes,
        data.edges,
        mirrorTrackerRef.current
      );
    }
    onOpenChange(false);
    toast.info('Showing real Docker metrics & traces live on canvas');
  };

  const isRunning = run !== null && ACTIVE_STATES.has(run.state);
  const canStart = Boolean(health?.enabled && health?.dockerAvailable && !isRunning && !isBusy);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`sm:max-w-6xl w-[calc(100vw-2rem)] flex flex-col overflow-hidden p-5 gap-3 ${
          run ? 'h-[90vh]' : 'max-h-[90vh]'
        }`}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Container className="w-5 h-5 text-cyan-500" />
            Real Docker Sandbox Run (Local Only)
          </DialogTitle>
          <DialogDescription>
            Spawns pinned containers on an isolated Docker network, runs real concurrent HTTP load, and displays read-only per-container terminals (zero impact on running services).
          </DialogDescription>
        </DialogHeader>

        {/* Docker daemon status */}
        <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            {health?.enabled && health?.dockerAvailable ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <span>{health ? health.message : 'Checking Docker availability...'}</span>
          </div>
          <Button variant="outline" size="sm" onClick={checkDocker} disabled={isChecking} className="h-7 gap-1 text-xs cursor-pointer">
            <RefreshCw className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
            Recheck
          </Button>
        </div>

        {/* Summary & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
          <div className="text-muted-foreground">
            Load capped for local safety: <strong className="text-foreground">{cappedVus} VUs × {cappedReqs} reqs ({cappedVus * cappedReqs} total)</strong> · Algo: <strong className="text-foreground">{loadBalancerAlgo}</strong>
          </div>
          <div className="flex items-center gap-2">
            {run && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCaptureSnapshot}
                  className="gap-1.5 text-xs cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Snapshot
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleShowLiveCanvas}
                  className="gap-1.5 text-xs cursor-pointer border-blue-500/30 text-blue-600 dark:text-blue-400"
                >
                  <Activity className="w-3.5 h-3.5" />
                  Live Canvas View
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowTerminals((prev) => !prev)}
                  className="gap-1.5 text-xs cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  {showTerminals ? 'Hide Terminals' : 'Show Terminals'}
                </Button>
              </>
            )}
            {isRunning ? (
              <Button variant="destructive" size="sm" onClick={handleStop} disabled={isBusy} className="gap-1.5 cursor-pointer">
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop &amp; Tear Down
              </Button>
            ) : (
              <Button size="sm" onClick={handleStart} disabled={!canStart} className="gap-1.5 bg-cyan-600 hover:bg-cyan-700 text-white cursor-pointer">
                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                Start Real Containers
              </Button>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {run && (
          <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
              <span className="font-mono">Run: <strong>{run.runId}</strong> · State: <strong>{run.state}</strong></span>
              {run.hostPort && <span className="font-mono text-muted-foreground">http://127.0.0.1:{run.hostPort}</span>}
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
              <MetricBox label="OK" value={run.completedRequests} className="text-emerald-600 dark:text-emerald-400" />
              <MetricBox label="Fail" value={run.failedRequests} className="text-destructive" />
              <MetricBox label="Avg" value={`${run.avgLatencyMs}ms`} />
              <MetricBox label="P95" value={`${run.p95LatencyMs}ms`} />
              <MetricBox label="P99" value={`${run.p99LatencyMs}ms`} />
              <MetricBox label="Max" value={`${run.maxLatencyMs}ms`} />
            </div>

            <div className="text-[11px] text-muted-foreground px-1">
              Containers ({run.services.length}): <span className="font-mono text-foreground">{run.services.join(', ')}</span>
              {Object.keys(run.statusCodes).length > 0 && (
                <> · Status: <span className="font-mono text-foreground">{Object.entries(run.statusCodes).map(([k, v]) => `${k}=${v}`).join(' ')}</span></>
              )}
            </div>

            {/* Per-container read-only live terminals */}
            {showTerminals && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {run.services.map((service) => {
                  const lines = serviceLogs[service] ?? [];
                  const reqCount = countServiceRequestLines(lines);
                  return (
                    <div
                      key={service}
                      className="flex flex-col rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden"
                    >
                      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-zinc-800 bg-zinc-900/90 text-[10px] font-mono">
                        <span className="flex items-center gap-1.5 font-bold text-zinc-200 truncate">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
                          {service}
                        </span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          {reqCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold">
                              {reqCount} req
                            </span>
                          )}
                          <span className="text-zinc-500 uppercase">read-only</span>
                        </span>
                      </div>
                      <pre className="h-40 overflow-y-auto p-2.5 text-[10px] leading-relaxed font-mono text-emerald-300/90 whitespace-pre-wrap break-all">
                        {lines.length > 0 ? lines.join('\n') : 'Waiting for container logs...'}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Orchestrator summary terminal */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden shrink-0">
              <div className="px-2.5 py-1.5 border-b border-zinc-800 bg-zinc-900/90 text-[10px] font-mono font-bold text-zinc-300">
                orchestrator (docker compose + load runner)
              </div>
              <pre className="h-36 overflow-y-auto p-2.5 text-[10px] leading-relaxed font-mono text-zinc-200 whitespace-pre-wrap break-all">
                {run.logs.join('\n') || 'Waiting for logs...'}
              </pre>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function MetricBox({ label, value, className = '' }: { label: string; value: string | number; className?: string }) {
  return (
    <div className="rounded-lg border bg-muted/30 p-2">
      <div className="text-[10px] font-bold uppercase text-muted-foreground">{label}</div>
      <div className={`text-sm font-extrabold font-mono ${className}`}>{value}</div>
    </div>
  );
}
