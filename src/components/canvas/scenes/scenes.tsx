import { useEffect, useRef, type ComponentType, type ReactNode, type RefObject } from 'react';
import gsap from 'gsap';
import type { SystemNodeType } from '@/types/node';
import { prefersReducedMotion, useLoop, type BuildLoop } from './useLoop';

/**
 * Small working models of the components. Each one shows two things:
 * - movement, as fast as the component is working (`speed`), and
 * - its state, such as busy workers or the cache hit rate.
 */
export interface SceneProps {
  /** 0 stands still, 1 is normal. */
  speed: number;
  /** Share of the capacity in use, 0 to 1. */
  utilization: number;
  /** Requests waiting for a free worker. */
  waiting: number;
  /** Cache hits in percent. */
  /** Unknown when nothing measured it. */
  hitRate?: number;
  /** Load balancer: how many servers it has, and which one it picked last. */
  targets: number;
  target: number;
}

const DIM = 'var(--scene-dim)';
const LINE = 'var(--scene-line)';
const FACE = 'var(--scene-face)';

function Scene({
  svgRef,
  clip = false,
  children,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  /** Cuts off parts that move past the edge. */
  clip?: boolean;
  children: ReactNode;
}) {
  return (
    <svg
      ref={svgRef}
      viewBox="0 2 140 60"
      className={clip ? 'h-full w-full overflow-hidden' : 'h-full w-full overflow-visible'}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Requests standing in line, at the left edge. */
function WaitingLine({ waiting }: { waiting: number }) {
  // 1, 3, 10, 30, 100 waiting: one more dot each time, so both short and long lines can be told apart.
  const dots = waiting === 0 ? 0 : Math.min(5, 1 + Math.floor(Math.log10(waiting) * 2));
  return range(dots).map((i) => <circle key={i} cx={24 - i * 5.5} cy={54} r={2} fill="#f59e0b" />);
}

// --- Client: people sending requests ----------------------------------------------------------

const buildClient: BuildLoop = (tl, root) => {
  root.querySelectorAll('.packet').forEach((packet, i) => {
    tl.fromTo(
      packet,
      { x: 0, opacity: 0 },
      { x: 38, opacity: 1, duration: 0.7, ease: 'power1.in' },
      i * 0.22
    ).to(packet, { opacity: 0, duration: 0.12 }, i * 0.22 + 0.62);
  });
  tl.fromTo('.cursor', { opacity: 1 }, { opacity: 0.1, duration: 0.5, repeat: 1, yoyo: true }, 0);
};

function ClientScene({ speed }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildClient, speed);
  return (
    <Scene svgRef={ref}>
      <rect x={12} y={12} width={48} height={32} rx={3} fill={FACE} stroke="#3b82f6" strokeWidth={1.5} />
      <path d="M6 50h60l-4-6H10z" fill={FACE} stroke="#3b82f6" strokeWidth={1.5} />
      <path d="M20 21h20M20 28h30" stroke={LINE} strokeWidth={2} />
      <path className="cursor" d="M20 35h8" stroke="#60a5fa" strokeWidth={2} />
      <rect x={70} y={22} width={16} height={28} rx={3} fill={FACE} stroke="#3b82f6" strokeWidth={1.5} />
      <path d="M75 45h6M74.5 29h7M74.5 34h4" stroke={LINE} strokeWidth={1.5} />
      {[18, 30, 42].map((y) => (
        <path key={y} className="packet" d={`M88 ${y - 5}l13 5l-13 5l3-5z`} fill="#60a5fa" opacity={0} />
      ))}
    </Scene>
  );
}

// --- API server: a rack with one light per worker ---------------------------------------------

const buildApi: BuildLoop = (tl) => {
  tl.to('.gear', { rotation: 360, svgOrigin: '114 32', duration: 2.4, ease: 'none' }, 0)
    .to('.gear-small', { rotation: -540, svgOrigin: '129 47', duration: 2.4, ease: 'none' }, 0)
    .fromTo('.bar', { scaleX: 0.15 }, { scaleX: 1, transformOrigin: 'left', duration: 0.6, stagger: 0.2, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0);
};

function Gear({ x, y, r, className }: { x: number; y: number; r: number; className: string }) {
  return (
    <g className={className} stroke="#22c55e">
      <circle cx={x} cy={y} r={r} fill={FACE} strokeWidth={1.5} />
      <circle cx={x} cy={y} r={r * 0.32} strokeWidth={1.5} />
      {range(8).map((i) => {
        const a = (i * Math.PI) / 4;
        const at = (d: number) => `${(x + Math.cos(a) * d).toFixed(2)} ${(y + Math.sin(a) * d).toFixed(2)}`;
        return <path key={i} d={`M${at(r)}L${at(r + r * 0.32)}`} strokeWidth={r * 0.32} strokeLinecap="butt" />;
      })}
    </g>
  );
}

function ApiScene({ speed, utilization, waiting }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildApi, speed);
  const busy = Math.ceil(utilization * 10 - 0.05);
  return (
    <Scene svgRef={ref}>
      {[0, 1].map((row) => (
        <g key={row} transform={`translate(8 ${8 + row * 20})`}>
          <rect width={84} height={16} rx={3} fill={FACE} stroke="#22c55e" strokeWidth={1.5} />
          {range(5).map((i) => {
            const on = row * 5 + i < busy;
            return (
              <circle
                key={i}
                cx={9 + i * 8}
                cy={8}
                r={2.4}
                fill={on ? (utilization >= 0.9 ? '#ef4444' : '#4ade80') : DIM}
              />
            );
          })}
          <rect x={52} y={6} width={26} height={4} rx={2} fill={DIM} />
          <rect className="bar" x={52} y={6} width={26} height={4} rx={2} fill="#22c55e" opacity={0.8} />
        </g>
      ))}
      <Gear x={114} y={32} r={11} className="gear" />
      <Gear x={129} y={47} r={6} className="gear-small" />
      <WaitingLine waiting={waiting} />
    </Scene>
  );
}

// --- Load balancer: a switch that points at the next server -------------------------------------

const buildBalancer: BuildLoop = (tl, root) => {
  tl.fromTo('.incoming', { x: -30, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, ease: 'none' }, 0)
    .to('.incoming', { opacity: 0, duration: 0.1 }, 0.5)
    .fromTo(root.querySelector('.hub'), { scale: 1 }, { scale: 1.12, svgOrigin: '46 32', duration: 0.15, repeat: 1, yoyo: true }, 0.45);
};

function BalancerScene({ speed, targets, target }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildBalancer, speed);
  const count = Math.max(1, Math.min(5, targets || 3));
  const y = (i: number) => (count === 1 ? 32 : 10 + (i * 44) / (count - 1));
  const picked = Math.min(Math.max(target, 0), count - 1);
  const angle = (Math.atan2(y(picked) - 32, 62) * 180) / Math.PI;

  useEffect(() => {
    if (!ref.current) return;
    gsap.to(ref.current.querySelector('.needle'), {
      rotation: angle,
      svgOrigin: '46 32',
      duration: prefersReducedMotion() ? 0 : 0.18,
      ease: 'back.out(2)',
      overwrite: true,
    });
  }, [angle]);

  return (
    <Scene svgRef={ref}>
      <path d="M8 32h22" stroke={LINE} strokeWidth={1.5} />
      <circle className="incoming" cx={30} cy={32} r={3} fill="#c084fc" opacity={0} />
      {range(count).map((i) => (
        <g key={i}>
          <path d={`M60 32L104 ${y(i)}`} stroke={i === picked ? '#a855f7' : LINE} strokeWidth={1.5} strokeDasharray={i === picked ? undefined : '2 4'} />
          <rect x={108} y={y(i) - 5} width={22} height={10} rx={2.5} fill={i === picked ? '#a855f7' : FACE} stroke={i === picked ? '#a855f7' : LINE} strokeWidth={1.5} />
          <circle cx={114} cy={y(i)} r={1.5} fill={i === picked ? '#fff' : DIM} />
        </g>
      ))}
      <circle className="hub" cx={46} cy={32} r={13} fill={FACE} stroke="#a855f7" strokeWidth={1.5} />
      <path className="needle" d="M46 32h18m-5-4l5 4l-5 4" stroke="#d8b4fe" strokeWidth={2.5} />
    </Scene>
  );
}

// --- Database: disks being read, and one light per connection -------------------------------------

const buildDatabase: BuildLoop = (tl) => {
  tl.fromTo('.head', { y: 0 }, { y: 33, duration: 0.8, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0)
    .fromTo('.row', { opacity: 0.25 }, { opacity: 1, duration: 0.15, stagger: { each: 0.22, repeat: 1, yoyo: true } }, 0.1);
};

function DatabaseScene({ speed, utilization, waiting }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildDatabase, speed);
  const busy = Math.ceil(utilization * 20 - 0.05);
  return (
    <Scene svgRef={ref}>
      <path d="M34 14v34c0 4 11 7 24 7s24-3 24-7V14" fill={FACE} stroke="#6366f1" strokeWidth={1.5} />
      {[25, 36, 47].map((y) => (
        <path key={y} className="row" d={`M40 ${y}c4 3 10 4 18 4s14-1 18-4`} stroke="#818cf8" strokeWidth={2} opacity={0.25} />
      ))}
      <ellipse cx={58} cy={14} rx={24} ry={7} fill={FACE} stroke="#6366f1" strokeWidth={1.5} />
      <path className="head" d="M30 16h56" stroke="#a5b4fc" strokeWidth={2} />
      {range(20).map((i) => (
        <circle
          key={i}
          cx={98 + (i % 5) * 8}
          cy={14 + Math.floor(i / 5) * 12}
          r={2.4}
          fill={i < busy ? (utilization >= 0.9 ? '#ef4444' : '#818cf8') : DIM}
        />
      ))}
      <WaitingLine waiting={waiting} />
    </Scene>
  );
}

// --- Redis: memory cells that light up on a hit ---------------------------------------------------

const CELLS = range(18);

const buildRedis: BuildLoop = (tl, root) => {
  // A fixed, scattered order: 7 and 18 share no factor, so every cell gets its turn.
  const cells = root.querySelectorAll('.cell');
  CELLS.forEach((i) => {
    tl.fromTo(cells[(i * 7) % CELLS.length], { opacity: 0 }, { opacity: 1, duration: 0.07, repeat: 1, yoyo: true, repeatDelay: 0.08 }, i * 0.09);
  });
};

function RedisScene({ speed, hitRate }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildRedis, speed);
  const hits = Math.round(((hitRate ?? 0) / 100) * CELLS.length);
  return (
    <Scene svgRef={ref}>
      <rect x={8} y={8} width={82} height={48} rx={4} fill={FACE} stroke="#ef4444" strokeWidth={1.5} />
      {CELLS.map((i) => {
        const at = { x: 13 + (i % 6) * 12.3, y: 13 + Math.floor(i / 6) * 13.5, width: 10, height: 11, rx: 2 };
        return (
          <g key={i}>
            <rect {...at} fill={DIM} />
            {/* Green for a hit, amber for a miss, in the proportion of the real hit rate. */}
            <rect className="cell" {...at} fill={(i * 11) % CELLS.length < hits ? '#4ade80' : '#f59e0b'} opacity={0} />
          </g>
        );
      })}
      <HitGauge x={115} hitRate={hitRate} color="#ef4444" />
    </Scene>
  );
}

function HitGauge({ x, hitRate, color }: { x: number; hitRate?: number; color: string }) {
  const length = Math.PI * 16;
  return (
    <g>
      <path d={`M${x - 16} 40a16 16 0 0 1 32 0`} stroke={DIM} strokeWidth={5} strokeLinecap="butt" />
      <path
        d={`M${x - 16} 40a16 16 0 0 1 32 0`}
        stroke={color}
        strokeWidth={5}
        strokeLinecap="butt"
        strokeDasharray={`${((hitRate ?? 0) / 100) * length} ${length}`}
        className="transition-[stroke-dasharray] duration-500"
      />
      <text x={x} y={42} textAnchor="middle" fontSize={10} fontWeight={700} fill="currentColor">
        {hitRate === undefined ? '–' : `${hitRate}%`}
      </text>
      <text x={x} y={53} textAnchor="middle" fontSize={8} fill="currentColor" opacity={0.6}>
        hits
      </text>
    </g>
  );
}

// --- Queue: messages on a belt --------------------------------------------------------------------

const buildQueue: BuildLoop = (tl) => {
  tl.fromTo('.belt', { x: 0 }, { x: 26, duration: 0.9, ease: 'none' }, 0)
    .fromTo('.tread', { strokeDashoffset: 0 }, { strokeDashoffset: -26, duration: 0.9, ease: 'none' }, 0)
    .to('.wheel', { rotation: 180, transformOrigin: '50% 50%', duration: 0.9, ease: 'none' }, 0);
};

function QueueScene({ speed, waiting }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildQueue, speed);
  const crowded = waiting > 0;
  return (
    <Scene svgRef={ref} clip>
      <g className="belt">
        {range(7).map((i) => (
          <g key={i} transform={`translate(${-24 + i * 26} 20)`}>
            <rect width={18} height={14} rx={2} fill={FACE} stroke={crowded ? '#f59e0b' : '#f97316'} strokeWidth={1.5} />
            <path d="M1 2l8 6l8-6" stroke={crowded ? '#f59e0b' : '#f97316'} strokeWidth={1.5} />
          </g>
        ))}
      </g>
      <path className="tread" d="M4 38h132" stroke="#f97316" strokeWidth={2.5} strokeDasharray="9 4" />
      {[14, 42, 70, 98, 126].map((x) => (
        <g key={x} className="wheel">
          <circle cx={x} cy={46} r={5} fill={FACE} stroke={LINE} strokeWidth={1.5} />
          <path d={`M${x - 3} 46h6`} stroke={LINE} strokeWidth={1.5} />
        </g>
      ))}
    </Scene>
  );
}

// --- Kafka: a log with partitions, read from left to right ------------------------------------------

const buildKafka: BuildLoop = (tl, root) => {
  root.querySelectorAll('.partition').forEach((partition, row) => {
    const records = partition.querySelectorAll('.record');
    tl.fromTo(records, { opacity: 0.35 }, { opacity: 1, duration: 0.1, stagger: 0.17 }, row * 0.12)
      .fromTo(partition.querySelector('.reader'), { x: 0 }, { x: 98, duration: 1.5, ease: `steps(8)` }, row * 0.12 + 0.35)
      .to(records, { opacity: 0.35, duration: 0.2 }, 2.25);
  });
};

function KafkaScene({ speed }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildKafka, speed);
  return (
    <Scene svgRef={ref}>
      {[0, 1, 2].map((row) => (
        <g key={row} className="partition" transform={`translate(0 ${6 + row * 19})`}>
          <text x={6} y={11} fontSize={8} fill="currentColor" opacity={0.6}>
            P{row}
          </text>
          {range(9).map((i) => (
            <rect key={i} className="record" x={20 + i * 12.3} y={3} width={10} height={11} rx={1.5} fill="#d97706" opacity={0.35} />
          ))}
          <path className="reader" d="M25 -2l-3-3h6z" fill="#fcd34d" transform="translate(0 3)" />
        </g>
      ))}
    </Scene>
  );
}

// --- CDN: a turning globe with servers close to the users -------------------------------------------

const PINS = [
  { x: 27, y: 22 },
  { x: 51, y: 18 },
  { x: 57, y: 38 },
  { x: 33, y: 45 },
];

const buildCdn: BuildLoop = (tl, root) => {
  // Two meridians that narrow and widen in turn look like a globe going round.
  tl.fromTo('.meridian-a', { attr: { rx: 22 } }, { attr: { rx: 0 }, duration: 1.2, ease: 'sine.in' }, 0)
    .fromTo('.meridian-b', { attr: { rx: 0 } }, { attr: { rx: 22 }, duration: 1.2, ease: 'sine.out' }, 0);
  root.querySelectorAll('.ping').forEach((ping, i) => {
    tl.fromTo(ping, { attr: { r: 2 }, opacity: 0.9 }, { attr: { r: 9 }, opacity: 0, duration: 0.6, ease: 'power1.out' }, i * 0.3);
  });
};

function CdnScene({ speed, hitRate }: SceneProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLoop(ref, buildCdn, speed);
  return (
    <Scene svgRef={ref}>
      <circle cx={42} cy={32} r={24} fill={FACE} stroke="#06b6d4" strokeWidth={1.5} />
      <ellipse className="meridian-a" cx={42} cy={32} rx={22} ry={24} stroke="#06b6d4" strokeWidth={1} opacity={0.6} />
      <ellipse className="meridian-b" cx={42} cy={32} rx={9} ry={24} stroke="#06b6d4" strokeWidth={1} opacity={0.6} />
      <path d="M18 32h48M22 20h40M22 44h40" stroke="#06b6d4" strokeWidth={1} opacity={0.4} />
      {PINS.map((pin) => (
        <g key={pin.x}>
          <circle className="ping" cx={pin.x} cy={pin.y} r={2} stroke="#67e8f9" strokeWidth={1.5} opacity={0} />
          <circle cx={pin.x} cy={pin.y} r={2.5} fill="#67e8f9" />
        </g>
      ))}
      <HitGauge x={108} hitRate={hitRate} color="#06b6d4" />
    </Scene>
  );
}

/** What a component is for, in a few words. */
export const PURPOSE: Record<SystemNodeType, string> = {
  client: 'Sends the requests',
  api: 'Runs your code',
  loadBalancer: 'Spreads the traffic',
  database: 'Stores the data',
  redis: 'Answers from memory',
  queue: 'Holds work for later',
  kafka: 'Keeps a log of events',
  cdn: 'Answers close to the user',
};

/** Colour of the pulses a component sends out. */
export const SIGNAL_COLORS: Record<SystemNodeType, string> = {
  client: '#60a5fa',
  api: '#4ade80',
  loadBalancer: '#c084fc',
  database: '#a5b4fc',
  redis: '#f87171',
  queue: '#fb923c',
  kafka: '#fbbf24',
  cdn: '#22d3ee',
};

export const SCENES: Record<SystemNodeType, ComponentType<SceneProps>> = {
  client: ClientScene,
  api: ApiScene,
  loadBalancer: BalancerScene,
  database: DatabaseScene,
  redis: RedisScene,
  queue: QueueScene,
  kafka: KafkaScene,
  cdn: CdnScene,
};
