"use client";

import { useEffect, useState } from 'react';
import { SCENES, SIGNAL_COLORS } from '@/components/canvas/scenes/scenes';
import type { SystemNodeType } from '@/types/node';

const LINE_UP: { type: SystemNodeType; label: string }[] = [
  { type: 'client', label: 'Client' },
  { type: 'loadBalancer', label: 'Load Balancer' },
  { type: 'api', label: 'API Server' },
  { type: 'database', label: 'Database' },
];

/** The form, beside a small system at work that shows what the app is for. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTarget((t) => (t + 1) % 3), 900);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="grid min-h-screen bg-[var(--bench)] lg:grid-cols-[1fr_minmax(420px,520px)]">
      <section className="hidden flex-col justify-center gap-10 p-12 lg:flex xl:p-20">
        <div>
          <h1 className="max-w-lg text-4xl font-semibold leading-tight tracking-tight">
            Find out where your design breaks before you build it
          </h1>
          <p className="mt-4 max-w-md text-muted-foreground">
            Draw a system, send traffic through it, switch parts of it off, and watch what happens.
          </p>
        </div>

        <div className="flex max-w-2xl items-start" aria-hidden="true">
          {LINE_UP.map(({ type, label }, i) => {
            const Scene = SCENES[type];
            return (
              <div key={type} className="contents">
                <div className="w-32 shrink-0 text-center">
                  <div className="h-14">
                    <Scene speed={0.8} utilization={0.45} waiting={0} hitRate={80} targets={3} target={target} />
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">{label}</div>
                </div>
                {i < LINE_UP.length - 1 && <Cable color={SIGNAL_COLORS[type]} delay={i * -350} />}
              </div>
            );
          })}
        </div>
      </section>

      <main className="flex items-center justify-center border-l bg-card/40 p-6">{children}</main>
    </div>
  );
}

function Cable({ color, delay }: { color: string; delay: number }) {
  return (
    <svg viewBox="0 0 60 56" preserveAspectRatio="none" className="h-14 min-w-6 flex-1" fill="none" strokeLinecap="round">
      <path d="M4 28h52" stroke="var(--cable)" strokeWidth={5} />
      <path
        d="M4 28h52"
        pathLength={100}
        stroke={color}
        strokeWidth={3}
        className="cable-pulse"
        style={{
          ['--pulse' as string]: 16,
          ['--travel' as string]: '1100ms',
          ['--play' as string]: 'running',
          animationIterationCount: 'infinite',
          animationDelay: `${delay}ms`,
        }}
      />
    </svg>
  );
}
