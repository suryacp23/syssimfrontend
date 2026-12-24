"use client";

import { useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { Power } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { DEFAULT_CACHE_HIT_RATE, numberSetting } from '@/simulation/load/defaults';
import { useCanvasStore } from '@/store/canvasStore';
import { useFailureStore } from '@/store/failureStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore, type NodeLive } from '@/store/simulationStore';
import { CAPTION_HEIGHT, NODE_HEIGHT, NODE_WIDTH, type SystemNodeData, type SystemNodeType } from '@/types/node';
import { PURPOSE, SCENES } from './scenes/scenes';

const IDLE: NodeLive = { rate: 0, utilization: 0, workers: 0, waiting: 0 };

type State = 'idle' | 'working' | 'busy' | 'full' | 'down';

const LAMP: Record<State, string> = {
  idle: 'bg-[var(--scene-dim)]',
  working: 'bg-emerald-400',
  busy: 'bg-amber-400',
  full: 'bg-rose-500',
  down: 'bg-rose-500',
};

/** Light on the bench behind the machine. */
const GLOW: Record<State, string> = {
  idle: 'transparent',
  working: 'transparent',
  busy: 'rgb(251 191 36 / 0.16)',
  full: 'rgb(244 63 94 / 0.26)',
  down: 'transparent',
};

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
  const processed = useSimulationStore((s) => s.processedNodes[id]);
  const processedCount = processed || 0;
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
  const machineHeight = Math.max(48, (data.height || NODE_HEIGHT) - CAPTION_HEIGHT);
  const Scene = SCENES[data.type] ?? SCENES.api;

  const isLive = isRunning && !isCompleted;
  const isDown = isSwitchedOff || (isRunning && health === 'unavailable');
  // A Docker run reports only how many requests are at each container.
  const isWorking = isLive && !isDown && (isDocker ? activeCount > 0 : live.rate > 0 || activeCount > 0);
  const isPreview = isHovered && !isRunning && !isDown;
  const load = isDocker ? Math.min(1, activeCount / 10) : live.utilization;

  let state: State = 'idle';
  if (isDown) state = 'down';
  else if (isWorking) state = load >= 0.9 ? 'full' : load >= 0.6 ? 'busy' : 'working';

  let sceneSpeed = 0;
  if (isPreview) sceneSpeed = 1;
  else if (isWorking && !isPaused) sceneSpeed = (0.7 + load * 1.8) * Math.sqrt(speed);

  const scene = {
    utilization: isPreview ? 0.5 : isDown ? 0 : load,
    waiting: isDown ? 0 : live.waiting,
    hitRate: live.hitRate ?? (isDocker ? undefined : numberSetting(data.cacheHitRate, DEFAULT_CACHE_HIT_RATE)),
    targets: targetIds.length,
    target: live.lastTargetId ? targetIds.indexOf(live.lastTargetId) : 0,
  };

  const reading = isDown
    ? isSwitchedOff
      ? 'Switched off'
      : 'Not accepting requests'
    : isRunning && !isDocker
      ? describe(data.type, live, processedCount, isCompleted, targetName)
      : isRunning
        ? processed === undefined
          ? 'Real container'
          : `${activeCount} active, ${processedCount} done`
        : PURPOSE[data.type];

  const side = { top: machineHeight / 2 };
  const bottom = { top: machineHeight, bottom: 'auto', transform: 'translate(-50%, -50%)' };

  return (
    <div
      className="group relative"
      style={{ width }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div className="relative text-foreground" style={{ height: machineHeight }}>
        <div
          className="pointer-events-none absolute -inset-4 transition-[background] duration-500"
          style={{ background: `radial-gradient(closest-side, ${GLOW[state]}, transparent)` }}
        />
        {/* Copies made by auto-scaling stand behind the machine */}
        {Array.from({ length: Math.min(replicas - 1, 3) }).map((_, i) => (
          <div
            key={i}
            className="pointer-events-none absolute inset-0"
            style={{ transform: `translate(${(i + 1) * 7}px, ${(i + 1) * -6}px)`, opacity: 0.4 - i * 0.12 }}
          >
            <Scene speed={0} {...scene} />
          </div>
        ))}
        <div className={cn('absolute inset-0 transition-[opacity,filter] duration-300', isDown && 'opacity-30 grayscale')}>
          <Scene speed={sceneSpeed} {...scene} />
        </div>
      </div>

      {/* The cable from the bottom socket runs behind this, so it needs the colour of the bench */}
      <div className="relative z-10 mx-auto w-fit max-w-full rounded-md bg-[var(--bench)] px-2 text-center">
        <div className="flex items-center justify-center gap-1.5">
          <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-300', LAMP[state])} />
          <span className="truncate text-[13px] font-semibold leading-5" title={data.label}>
            {data.label}
          </span>
        </div>
        <div
          className={cn(
            'truncate text-[11.5px] leading-4 tabular-nums',
            state === 'down' || state === 'full'
              ? 'font-medium text-rose-400'
              : state === 'busy'
                ? 'text-amber-400'
                : 'text-muted-foreground'
          )}
        >
          {reading}
          {replicas > 1 && !isDown && <span className="text-sky-400"> · {replicas} copies</span>}
        </div>
      </div>

      {selected && (
        <div className="pointer-events-none absolute -inset-x-3 -inset-y-2.5 rounded-xl border border-dashed border-sky-400/70" />
      )}

      <Handle type="target" position={Position.Top} id="top" className="socket" />
      <Handle type="target" position={Position.Left} id="left" className="socket" style={side} />
      <Handle type="source" position={Position.Bottom} id="bottom" className="socket" style={bottom} />
      <Handle type="source" position={Position.Right} id="right" className="socket" style={side} />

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
            'nodrag nopan absolute -right-3 -top-3 z-30 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border bg-card shadow-md transition-opacity focus-visible:opacity-100',
            isSwitchedOff
              ? 'border-rose-500 text-rose-400 opacity-100'
              : 'border-border text-muted-foreground opacity-0 hover:border-rose-500 hover:text-rose-400 group-hover:opacity-100'
          )}
        >
          <Power className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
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
  switch (type) {
    case 'client':
      return `Sending ${perSecond}`;
    case 'loadBalancer':
      return targetName ? `${perSecond} → ${targetName}` : perSecond;
    case 'redis':
    case 'cdn':
      return live.hitRate === undefined ? perSecond : `${perSecond}, ${live.hitRate}% hits`;
    case 'queue':
    case 'kafka':
      return `${perSecond} passed on`;
    default:
      return `${perSecond}, ${Math.round(live.utilization * 100)}% used`;
  }
}
