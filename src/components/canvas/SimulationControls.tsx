"use client";

import React from 'react';
import { useSimulationStore } from '@/store/simulationStore';
import { useCanvasStore } from '@/store/canvasStore';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Play, Pause, RotateCcw, AlertTriangle, Activity, Zap, ServerCog, Container } from 'lucide-react';
import { simulatorInstance } from '@/simulation/engine/SimulationEngine';
import { useMetricsStore } from '@/store/metricsStore';
import { FailurePanel } from '../failure/FailurePanel';
import { LoadPanel } from '../scaling/LoadPanel';
import { ExportInfraDialog } from './ExportInfraDialog';
import { RealSandboxDialog } from './RealSandboxDialog';

export function SimulationControls() {
  const { 
    isRunning, 
    isPaused, 
    isCompleted,
    speed, 
    validationErrors,
    startSimulation, 
    pauseSimulation, 
    resumeSimulation, 
    resetSimulation,
    setSpeed 
  } = useSimulationStore();

  const [showFailurePanel, setShowFailurePanel] = React.useState(false);
  const [showLoadPanel, setShowLoadPanel] = React.useState(false);
  const [showExportDialog, setShowExportDialog] = React.useState(false);
  const [showSandboxDialog, setShowSandboxDialog] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        (showFailurePanel || showLoadPanel) &&
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setShowFailurePanel(false);
        setShowLoadPanel(false);
      }
    };

    // Use capture phase to catch the event before React Flow swallows it
    document.addEventListener('mousedown', handleClickOutside, { capture: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, { capture: true });
    };
  }, [showFailurePanel, showLoadPanel]);

  const { activeProjectId, projects } = useCanvasStore();
  const nodes = activeProjectId ? projects[activeProjectId]?.nodes || [] : [];
  const edges = activeProjectId ? projects[activeProjectId]?.edges || [] : [];

  const handleRun = () => {
    if (startSimulation(nodes, edges)) simulatorInstance.init(nodes, edges);
  };

  const handlePauseToggle = () => {
    if (isPaused) {
      resumeSimulation();
    } else {
      pauseSimulation();
    }
  };

  const handleReset = () => {
    resetSimulation();
  };

  return (
    // One element around both parts, so that a click in either does not count as a click outside
    <div ref={containerRef} className="contents">
      <div className="absolute left-4 top-4 z-20">
        {showLoadPanel && !isRunning && <LoadPanel />}
        {showFailurePanel && !isCompleted && <FailurePanel />}
      </div>

      <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2">
      {/* Validation Errors Alert */}
      {validationErrors.length > 0 && (
        <div className="flex flex-col gap-1.5 p-3 rounded-xl bg-card border border-rose-500/50 text-xs max-w-sm shadow-lg animate-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>This design cannot run yet</span>
          </div>
          <ul className="list-disc pl-4 space-y-1 font-medium">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Main Controls Panel */}
      <div className="bg-card border shadow-lg rounded-xl p-1.5 flex items-center gap-1.5">
        {isCompleted ? (
          <>
            <div className="flex items-center gap-2 px-2 text-sm font-medium text-emerald-400 select-none whitespace-nowrap">
              <span>Report Ready</span>
            </div>
            <div className="w-px h-5 bg-border" />
            <Button
              onClick={() => useMetricsStore.getState().toggleFullDashboard(true)}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Full report</span>
            </Button>
            <div className="w-px h-5 bg-border" />
            <Button
              onClick={handleReset}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Close & Reset</span>
            </Button>
          </>
        ) : !isRunning ? (
          <>
            <Button 
              onClick={handleRun}
              size="sm"
              className="gap-1.5 cursor-pointer font-semibold"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Run Simulation</span>
            </Button>
            
            <div className="w-px h-5 bg-border" />
            
            <Button
              onClick={() => {
                setShowLoadPanel(!showLoadPanel);
                setShowFailurePanel(false);
              }}
              variant="ghost"
              size="sm"
              className={cn('gap-1.5 cursor-pointer', showLoadPanel && 'bg-accent')}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Load & Scale</span>
            </Button>

            <Button
              onClick={() => {
                setShowFailurePanel(!showFailurePanel);
                setShowLoadPanel(false);
              }}
              variant="ghost"
              size="sm"
              className={cn('gap-1.5 cursor-pointer', showFailurePanel && 'bg-accent')}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Chaos</span>
            </Button>

            <Button
              onClick={() => setShowExportDialog(true)}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <ServerCog className="w-3.5 h-3.5" />
              <span>Export K8s</span>
            </Button>

            <Button
              onClick={() => setShowSandboxDialog(true)}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <Container className="w-3.5 h-3.5" />
              <span>Real Docker</span>
            </Button>
          </>
        ) : (
          <>
            <Button
              onClick={handlePauseToggle}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  <span>Pause</span>
                </>
              )}
            </Button>

            <Button
              onClick={handleReset}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </Button>

            <div className="w-px h-5 bg-border" />

            <Button
              onClick={() => useMetricsStore.getState().toggleFullDashboard(true)}
              variant="ghost"
              size="sm"
              className="gap-1.5 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Full report</span>
            </Button>

            <div className="w-px h-5 bg-border" />

            <Button
              onClick={() => setShowFailurePanel(!showFailurePanel)}
              variant="ghost"
              size="sm"
              className={cn('gap-1.5 cursor-pointer', showFailurePanel && 'bg-accent')}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Chaos</span>
            </Button>
          </>
        )}

        {isRunning && !isCompleted && (
          <>
            <div className="w-px h-5 bg-border" />
            
            <div className="flex items-center gap-1 select-none">
              <span className="text-xs text-muted-foreground mx-1.5">Speed</span>
              {[0.5, 1, 2, 5].map((s) => (
                <button
                  key={s}
                  onClick={() => setSpeed(s)}
                  className={`px-2 py-1 rounded-md text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                    speed === s
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      </div>

      <ExportInfraDialog open={showExportDialog} onOpenChange={setShowExportDialog} />
      <RealSandboxDialog open={showSandboxDialog} onOpenChange={setShowSandboxDialog} />
    </div>
  );
}
