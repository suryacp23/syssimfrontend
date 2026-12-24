"use client";

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { simulatorInstance } from '@/simulation/engine/SimulationEngine';
import { Random } from '@/simulation/engine/Random';
import type { Crowd, UserDot } from '@/simulation/request/UserTracker';
import { useCanvasStore } from '@/store/canvasStore';
import { useScalingStore } from '@/store/scalingStore';
import { useSimulationStore } from '@/store/simulationStore';
import type { SystemNodeType } from '@/types/node';
import { SIGNAL_COLORS } from './scenes/scenes';

/** Side of the square of dots, in pixels. */
const SIZE = 184;
/** More dots than this would be too small to tell apart. A larger crowd is sampled evenly. */
const MAX_DOTS = 400;
/** In a smaller window the square would lie on top of the diagram, so it starts folded. */
const ROOMY_WINDOW = 1200;
/** The numbers would be unreadable if they changed with every frame. */
const NUMBERS_EVERY_MS = 200;

const NAMES: Record<SystemNodeType, string> = {
  client: 'Sending again',
  cdn: 'CDN',
  loadBalancer: 'Load balancer',
  api: 'API',
  redis: 'Redis',
  database: 'Database',
  queue: 'Queue',
  kafka: 'Kafka',
};

/** The users as a square of dots. Each dot has the colour of the component its request is at. */
export function UserCrowd() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isOpen, setIsOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= ROOMY_WINDOW);
  const [numbers, setNumbers] = useState<Omit<Crowd, 'dots'> | null>(null);
  const users = useScalingStore((s) => Math.max(1, Math.floor(s.virtualUsers)));
  const { isRunning, isPaused, isCompleted, isDocker } = useSimulationStore(
    useShallow((s) => ({
      isRunning: s.isRunning,
      isPaused: s.isPaused,
      isCompleted: s.isCompleted,
      isDocker: s.mode === 'docker',
    }))
  );
  const types = useCanvasStore(
    useShallow((s) => {
      const present = new Set((s.activeProjectId ? s.projects[s.activeProjectId]?.nodes : undefined)?.map((n) => n.data.type));
      return (Object.keys(NAMES) as SystemNodeType[]).filter((type) => type !== 'client' && present.has(type));
    })
  );

  // Real containers do not tell where a request is, and an empty canvas has nowhere to send one.
  const isShown = !isDocker && types.length > 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = SIZE * scale;
    canvas.height = SIZE * scale;
    context.scale(scale, scale);
    const style = getComputedStyle(canvas);
    const colors = { idle: style.color, failed: style.getPropertyValue('--foreground') };

    if (!isRunning) {
      drawDots(context, Array.from({ length: Math.min(users, MAX_DOTS) }, () => ({})), colors);
      return;
    }
    let frame = 0;
    let lastNumbers = -Infinity;
    const draw = (now: number) => {
      const { dots, ...rest } = simulatorInstance.describeCrowd(users, MAX_DOTS);
      drawDots(context, dots, colors);
      if (now - lastNumbers >= NUMBERS_EVERY_MS) {
        lastNumbers = now;
        setNumbers(rest);
      }
      if (!isPaused && !isCompleted) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [users, isRunning, isPaused, isCompleted, isOpen, isShown]);

  if (!isShown) return null;

  const live = isRunning ? numbers : null;
  const retrying = live?.byType.client ?? 0;
  return (
    <section
      aria-label="Users and their requests"
      className="absolute right-4 top-20 z-10 w-52 rounded-xl border bg-card p-3 shadow-lg @4xl:top-4"
    >
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full cursor-pointer items-start justify-between text-left"
      >
        <span>
          <span className="block text-sm font-semibold tabular-nums">
            {users.toLocaleString()} {users === 1 ? 'user' : 'users'}
          </span>
          <span className="block text-xs tabular-nums text-muted-foreground">
            {!live
              ? 'Each dot is one of them'
              : isCompleted
                ? `At most ${live.most.toLocaleString()} requests at once`
                : `${live.open.toLocaleString()} requests at once`}
          </span>
        </span>
        <ChevronDown className={cn('mt-0.5 h-4 w-4 text-muted-foreground transition-transform', !isOpen && '-rotate-90')} />
      </button>

      {isOpen && (
        <>
          <canvas ref={canvasRef} aria-hidden="true" className="mt-2.5 text-[var(--scene-dim)]" style={{ width: SIZE, height: SIZE }} />
          {users > MAX_DOTS && (
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {MAX_DOTS} of them shown
            </p>
          )}
          <ul className="mt-2.5 space-y-1 text-xs">
            {types.map((type) => (
              <Row key={type} color={SIGNAL_COLORS[type]} name={NAMES[type]} count={live?.byType[type] ?? 0} isLive={Boolean(live) && !isCompleted} />
            ))}
            {isRunning && (
              <li className="flex items-center gap-2 text-muted-foreground">
                <X className="-mx-0.5 h-3 w-3 text-foreground" strokeWidth={3.5} />
                Just failed
              </li>
            )}
            {retrying > 0 && <Row color={SIGNAL_COLORS.client} name={NAMES.client} count={retrying} isLive />}
          </ul>
        </>
      )}
    </section>
  );
}

function Row({ color, name, count, isLive }: { color: string; name: string; count: number; isLive: boolean }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      <span className={cn(!count && 'text-muted-foreground')}>{name}</span>
      {isLive && <span className={cn('ml-auto tabular-nums', !count && 'text-muted-foreground')}>{count.toLocaleString()}</span>}
    </li>
  );
}

/**
 * A fixed random place for each dot. Users start one after another, so in their own order the
 * colours would sweep over the square as if the requests stood in line.
 */
let places: number[] = [];
function scatter(count: number): number[] {
  if (places.length === count) return places;
  const random = new Random();
  places = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random.next() * (i + 1));
    [places[i], places[j]] = [places[j], places[i]];
  }
  return places;
}

function drawDots(context: CanvasRenderingContext2D, dots: UserDot[], colors: { idle: string; failed: string }): void {
  const columns = Math.ceil(Math.sqrt(dots.length));
  const cell = SIZE / columns;
  const radius = Math.min(cell * 0.36, 9);
  const place = scatter(dots.length);
  context.clearRect(0, 0, SIZE, SIZE);

  dots.forEach((dot, i) => {
    const x = (place[i] % columns) * cell + cell / 2;
    const y = Math.floor(place[i] / columns) * cell + cell / 2;
    if (dot.hasFailed) {
      // A cross, because red already belongs to Redis
      const arm = radius * 0.8;
      context.globalAlpha = 1;
      context.strokeStyle = colors.failed;
      context.lineWidth = Math.max(1.5, radius * 0.45);
      context.beginPath();
      context.moveTo(x - arm, y - arm);
      context.lineTo(x + arm, y + arm);
      context.moveTo(x + arm, y - arm);
      context.lineTo(x - arm, y + arm);
      context.stroke();
      return;
    }
    context.globalAlpha = dot.isTravelling ? 0.5 : 1;
    context.fillStyle = (dot.type && SIGNAL_COLORS[dot.type as SystemNodeType]) || colors.idle;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  });
  context.globalAlpha = 1;
}
