"use client";

import React, { useState } from 'react';
import { useSimulationStore } from '@/store/simulationStore';
import type { SystemNodeType } from '@/types/node';
import { PURPOSE, SCENES } from './scenes/scenes';

const PARTS: { type: SystemNodeType; label: string }[] = [
  { type: 'client', label: 'Client' },
  { type: 'loadBalancer', label: 'Load Balancer' },
  { type: 'api', label: 'API Server' },
  { type: 'database', label: 'Database' },
  { type: 'redis', label: 'Redis' },
  { type: 'cdn', label: 'CDN' },
  { type: 'queue', label: 'Queue' },
  { type: 'kafka', label: 'Kafka' },
];

export function CanvasSidebar() {
  // A running design cannot be changed, so give the space to the canvas
  const isRunning = useSimulationStore((s) => s.isRunning);
  if (isRunning) return null;

  return (
    <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r bg-card p-3">
      <h2 className="px-1 text-sm font-semibold">Components</h2>
      <p className="mb-3 px-1 text-xs text-muted-foreground">Drag one onto the canvas</p>
      <div className="grid grid-cols-2 gap-2">
        {PARTS.map((part) => (
          <Part key={part.type} {...part} />
        ))}
      </div>
    </aside>
  );
}

/** A small copy of the machine, which starts working when the pointer is on it. */
function Part({ type, label }: { type: SystemNodeType; label: string }) {
  const [isHovered, setIsHovered] = useState(false);
  const Scene = SCENES[type];

  const onDragStart = (event: React.DragEvent) => {
    event.dataTransfer.setData('application/reactflow', type);
    event.dataTransfer.setData('application/reactflow-label', label);
    event.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      title={PURPOSE[type]}
      className="cursor-grab rounded-lg bg-[var(--bench)] px-2 pb-2 pt-3 text-center transition-colors hover:bg-accent active:cursor-grabbing"
    >
      <div className="h-11">
        <Scene speed={isHovered ? 1 : 0} utilization={isHovered ? 0.5 : 0} waiting={0} hitRate={80} targets={3} target={1} />
      </div>
      <div className="mt-1.5 truncate text-xs font-medium">{label}</div>
    </div>
  );
}
