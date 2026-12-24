import {
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  type EdgeProps,
} from '@xyflow/react';
import { Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCanvasStore } from '@/store/canvasStore';
import { useFailureStore } from '@/store/failureStore';
import { useSimulationStore } from '@/store/simulationStore';
import { CAPTION_HEIGHT, type SystemNodeType } from '@/types/node';
import { SIGNAL_COLORS } from './scenes/scenes';

const DEFAULT_TRAVEL_MS = 400;
/** Length of the light travelling through the cable. */
const PULSE_PX = 30;

/** A cable between two components. Every request sent through it shows as a pulse of light. */
export function CustomEdge(props: EdgeProps) {
  const { id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, selected, label, data } = props;
  const { removeEdge, setSelectedEdgeId } = useCanvasStore();
  const pulses = useSimulationStore((s) => s.animatingEdges[id]);
  const speed = useSimulationStore((s) => s.speed);
  const isPaused = useSimulationStore((s) => s.isPaused);
  const isRunning = useSimulationStore((s) => s.isRunning);
  const isTargetDown = useFailureStore(
    (s) => Boolean(s.downNodes[target]) || (isRunning && s.healthStatus[target] === 'unavailable')
  );
  const sourceType = useCanvasStore((s) =>
    s.activeProjectId
      ? (s.projects[s.activeProjectId]?.nodes.find((n) => n.id === source)?.data.type as SystemNodeType | undefined)
      : undefined
  );

  const [path, labelX, labelY] = cablePath(props);
  const signal = isTargetDown ? '#fb7185' : SIGNAL_COLORS[sourceType ?? 'client'];
  // The path is measured as 100 units, so the pulse needs its share of the real length.
  const length = Math.max(1, Math.abs(targetX - sourceX) + Math.abs(targetY - sourceY));
  // On a short cable the pulses must stay short too, or they melt into one line.
  const pulse = Math.min(11, (PULSE_PX / length) * 100);
  const text = label || (data?.label as string | undefined);
  const center = {
    position: 'absolute' as const,
    transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
    pointerEvents: 'all' as const,
  };

  return (
    <>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={isTargetDown ? 0.55 : 1}>
        <path d={path} className="cable-outline" strokeWidth={selected ? 9 : 7.5} stroke={selected ? '#38bdf8' : 'var(--cable-edge)'} />
        <path id={id} d={path} className="react-flow__edge-path cable" />
        <path d={path} stroke="var(--cable-shine)" strokeWidth={1} />
      </g>

      {pulses?.map((p) => (
        <g
          key={p.id}
          fill="none"
          stroke={signal}
          strokeLinecap="round"
          className="pointer-events-none"
          style={{
            ['--pulse' as string]: pulse,
            ['--travel' as string]: `${(p.durationMs ?? DEFAULT_TRAVEL_MS) / speed}ms`,
            ['--play' as string]: isPaused ? 'paused' : 'running',
          }}
        >
          <path d={path} pathLength={100} className="cable-pulse" strokeWidth={11} opacity={0.28} />
          <path d={path} pathLength={100} className="cable-pulse" strokeWidth={3.5} />
        </g>
      ))}

      <Plug x={sourceX} y={sourceY} position={sourcePosition} color={selected ? '#38bdf8' : undefined} />
      <Plug x={targetX} y={targetY} position={targetPosition} color={selected ? '#38bdf8' : undefined} />

      {/* Easier to click than the cable itself */}
      <path d={path} fill="none" strokeOpacity={0} strokeWidth={22} className="react-flow__edge-interaction cursor-pointer" />

      <EdgeLabelRenderer>
        {selected && !isRunning ? (
          <button
            type="button"
            title="Remove this cable"
            aria-label="Remove this cable"
            style={center}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              removeEdge(id);
            }}
            className="nodrag nopan z-50 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-rose-500/60 bg-card text-rose-400 shadow-md hover:bg-rose-500 hover:text-white"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : (
          text && (
            <div
              style={center}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedEdgeId(id);
              }}
              className={cn('nodrag nopan cursor-pointer whitespace-nowrap rounded-md border bg-card px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground')}
            >
              {text}
            </div>
          )
        )}
      </EdgeLabelRenderer>
    </>
  );
}

function cablePath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps) {
  const ends = { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition };
  if (data?.type === 'bezier') return getBezierPath(ends);
  if (data?.type === 'straight') return getStraightPath(ends);

  // A cable going down starts behind the caption of its component. Bend it only below that.
  const belowCaption = sourceY + CAPTION_HEIGHT + 14;
  const goesDown = sourcePosition === Position.Bottom && targetPosition === Position.Top && targetY - 16 > belowCaption;
  return getSmoothStepPath({
    ...ends,
    borderRadius: 18,
    centerY: goesDown ? Math.max((sourceY + targetY) / 2, belowCaption) : undefined,
  });
}

const PLUG_ANGLE: Record<Position, number> = {
  [Position.Top]: 0,
  [Position.Right]: 90,
  [Position.Bottom]: 180,
  [Position.Left]: 270,
};

/** The end of a cable, pointing into its component. */
function Plug({ x, y, position, color = 'var(--plug)' }: { x: number; y: number; position: Position; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${PLUG_ANGLE[position]})`} className="pointer-events-none">
      <path d="M-2.5 1v4M2.5 1v4" stroke="var(--cable-shine)" strokeWidth={1.5} strokeLinecap="round" />
      <path d="M-6 -3h12v-5a3 3 0 0 0-3-3h-6a3 3 0 0 0-3 3z" fill={color} stroke="var(--cable-edge)" strokeWidth={1.5} strokeLinejoin="round" />
    </g>
  );
}
