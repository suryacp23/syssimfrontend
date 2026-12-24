"use client";

import { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { AlertCircle, Clock, Power, Server } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { DEFAULT_CACHE_HIT_RATE, numberSetting } from '@/simulation/load/defaults';
import { useCanvasStore } from '@/store/canvasStore';
import { useFailureStore } from '@/store/failureStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore, type NodeLive } from '@/store/simulationStore';
import { COMPACT_NODE_HEIGHT, NODE_HEIGHT, NODE_WIDTH, type SystemNodeData, type SystemNodeType } from '@/types/node';
import { SCENES } from './scenes/scenes';

/** What a component is for, shown while nothing is running. */
const PURPOSE: Record<SystemNodeType, string> = {
  client: 'Sends the requests',
  api: 'Runs your code',
  loadBalancer: 'Spreads the traffic',
  database: 'Stores the data',
  redis: 'Answers from memory',
  queue: 'Holds work for later',
  kafka: 'Keeps a log of events',
  cdn: 'Answers close to the user',
};

const IDLE: NodeLive = { rate: 0, utilization: 0, workers: 0, waiting: 0 };

const HANDLE = 'w-2 h-2 !bg-primary/50 !border-background z-20';

export function CustomNode({ id, data, selected }: { id: string; data: SystemNodeData; selected: boolean }) {
  const [isHovered, setIsHovered] = useState(false);
  const { isRunning, isPaused, isCompleted, isDocker, speed } = useSimulationStore(
    useShallow((s) => ({
      isRunning: s.isRunning,
      isPaused: s.isPaused,
      isCompleted: s.isCompleted,
      isDocker: s.mode === 'docker',
      speed: s.speed,
    }))
  );
  const activeCount = useSimulationStore((s) => s.activeNodes[id] || 0);
  const processedCount = useSimulationStore((s) => s.processedNodes[id] || 0);
  const live = useSimulationStore(useShallow((s) => s.nodeLive[id] ?? IDLE));
  const health = useFailureStore((s) => s.healthStatus[id] ?? 'healthy');
  const isSwitchedOff = useFailureStore((s) => Boolean(s.downNodes[id]));
  const toggleNodeDown = useFailureStore((s) => s.toggleNodeDown);
  const replicas = useScalingStore((s) => s.nodeReplicas[id] || 1);
  const targetIds = useCanvasStore(
    useShallow((s) =>
      data.type === 'loadBalancer' && s.activeProjectId
        ? (s.projects[s.activeProjectId]?.edges ?? []).filter((e) => e.source === id).map((e) => e.target)
        : []
    )
  );
  const targetName = useCanvasStore((s) =>
    live.lastTargetId && s.activeProjectId
      ? s.projects[s.activeProjectId]?.nodes.find((n) => n.id === live.lastTargetId)?.data.label
      : undefined
  );

  const width = data.width || NODE_WIDTH;
  const height = data.height || NODE_HEIGHT;
  const isCompact = height < COMPACT_NODE_HEIGHT;
  const Scene = SCENES[data.type] ?? SCENES.api;

  const isLive = isRunning && !isCompleted;
  const isDown = isSwitchedOff || (isRunning && health === 'unavailable');
  // A Docker run reports only how many requests are at each container.
  const isWorking = isDocker ? activeCount > 0 : live.rate > 0 || activeCount > 0;
  const isPreview = isHovered && !isRunning && !isDown;
  const load = isDocker ? Math.min(1, activeCount / 10) : live.utilization;

  let sceneSpeed = 0;
  if (isPreview) sceneSpeed = 1;
  else if (isLive && !isPaused && !isDown && isWorking) sceneSpeed = (0.7 + load * 1.8) * Math.sqrt(speed);

  const hitSetting = numberSetting(data.cacheHitRate, DEFAULT_CACHE_HIT_RATE);

  return (
    <div
      className="group relative"
      style={{ width, height }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {replicas > 1 &&
        Array.from({ length: Math.min(replicas - 1, 3) }).map((_, idx) => (
          <div
            key={idx}
            className="pointer-events-none absolute inset-0 rounded-xl border-2 border-blue-500/40 bg-card transition-all duration-300"
            style={{
              transform: `translate(${(idx + 1) * 6}px, ${(idx + 1) * 6}px)`,
              zIndex: -1 - idx,
              opacity: 1 - idx * 0.2,
            }}
          />
        ))}

      <div
        className={cn(
          'node-scene absolute inset-0 z-10 flex overflow-hidden rounded-xl border-2 bg-card shadow-sm transition-[border-color,box-shadow] duration-300',
          isCompact ? 'items-center gap-2 px-2' : 'flex-col',
          borderClass(isDown, isLive && isWorking, load, selected)
        )}
      >
        <div
          className={cn(
            'min-h-0 text-foreground transition-[opacity,filter] duration-300',
            isCompact ? 'h-8 w-14 shrink-0' : 'w-full flex-1 px-2 pt-2',
            isDown && 'opacity-35 grayscale'
          )}
        >
          <Scene
            speed={sceneSpeed}
            utilization={isPreview ? 0.5 : isDown ? 0 : load}
            waiting={isDown ? 0 : live.waiting}
            hitRate={live.hitRate ?? hitSetting}
            targets={targetIds.length}
            target={live.lastTargetId ? targetIds.indexOf(live.lastTargetId) : 0}
          />
        </div>

        <div className={cn('min-w-0', isCompact ? 'flex-1' : 'w-full shrink-0 px-3 pb-2 pt-1')}>
          <div className="truncate text-sm font-semibold leading-tight" title={data.label}>
            {data.label}
          </div>
          {(!isCompact || isRunning || isDown) && (
            <div
              className={cn(
                'truncate text-[11px] leading-snug tabular-nums',
                isDown ? 'font-semibold text-red-500' : live.waiting > 0 ? 'text-amber-500' : 'text-muted-foreground'
              )}
            >
              {isDown
                ? isSwitchedOff
                  ? 'Switched off'
                  : 'Not accepting requests'
                : isRunning && !isDocker
                  ? describe(data.type, live, processedCount, isCompleted, targetName)
                  : isRunning
                    ? `${activeCount} active, ${processedCount} done`
                    : PURPOSE[data.type]}
            </div>
          )}
        </div>
      </div>

      <Handle type="target" position={Position.Top} id="top" className={HANDLE} />
      <Handle type="target" position={Position.Left} id="left" className={HANDLE} />
      <Handle type="source" position={Position.Bottom} id="bottom" className={HANDLE} />
      <Handle type="source" position={Position.Right} id="right" className={HANDLE} />

      {!isDown && health === 'slow' && <HealthBadge icon={Clock} label="Slow network" className="text-yellow-500" />}
      {!isDown && health === 'degraded' && <HealthBadge icon={AlertCircle} label="CPU overload" className="text-orange-500" />}

      {data.type !== 'client' && !isDocker && !isCompleted && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleNodeDown(id);
          }}
          title={isSwitchedOff ? 'Switch back on' : 'Switch off, as if it had crashed'}
          aria-label={`${isSwitchedOff ? 'Switch on' : 'Switch off'} ${data.label}`}
          aria-pressed={isSwitchedOff}
          className={cn(
            'nodrag nopan absolute -right-2 -top-2 z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border bg-background shadow-sm transition-opacity focus-visible:opacity-100',
            isSwitchedOff
              ? 'border-red-500 text-red-500 opacity-100'
              : 'border-border text-muted-foreground opacity-0 hover:border-red-500 hover:text-red-500 group-hover:opacity-100'
          )}
        >
          <Power className="h-3.5 w-3.5" />
        </button>
      )}

      {replicas > 1 && (
        <div className="absolute -bottom-3 right-2 z-30 flex items-center gap-1 rounded-sm border border-blue-600 bg-blue-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
          <Server className="h-2.5 w-2.5" />
          {replicas} copies
        </div>
      )}
    </div>
  );
}

function HealthBadge({ icon: Icon, label, className }: { icon: typeof Clock; label: string; className: string }) {
  return (
    <span title={label} className={cn('absolute -left-2 -top-2 z-30 rounded-full bg-background p-0.5', className)}>
      <Icon className="h-4 w-4" />
    </span>
  );
}

/** The border shows how full a component is: green, amber from 60%, red from 90%. */
function borderClass(isDown: boolean, isWorking: boolean, load: number, selected: boolean): string {
  const ring = selected ? 'ring-2 ring-blue-500/40' : '';
  if (isDown) return cn('border-red-600/70', ring);
  if (!isWorking) return cn(selected ? 'border-blue-500' : 'border-border group-hover:border-zinc-400 dark:group-hover:border-zinc-500', ring);
  if (load >= 0.9) return cn('border-rose-500 shadow-[0_0_18px_rgba(239,68,68,0.45)]', ring);
  if (load >= 0.6) return cn('border-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.3)]', ring);
  return cn('border-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.2)]', ring);
}

/** What the component is doing, in a few words. */
function describe(
  type: SystemNodeType,
  live: NodeLive,
  processed: number,
  isCompleted: boolean,
  targetName: string | undefined
): string {
  if (isCompleted) return `${processed.toLocaleString()} requests done`;
  if (live.waiting > 0) return `Full, ${live.waiting.toLocaleString()} waiting`;
  const perSecond = `${live.rate.toLocaleString()}/s`;
  const used = `${Math.round(live.utilization * 100)}% used`;
  switch (type) {
    case 'client':
      return `Sending ${perSecond}`;
    case 'loadBalancer':
      return targetName ? `${perSecond}, now ${targetName}` : perSecond;
    case 'redis':
    case 'cdn':
      return live.hitRate === undefined ? perSecond : `${perSecond}, ${live.hitRate}% hits`;
    case 'queue':
    case 'kafka':
      return `${perSecond} passed on`;
    default:
      return `${perSecond}, ${used}`;
  }
}
