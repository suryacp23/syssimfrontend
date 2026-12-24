import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import gsap from 'gsap';

/** Adds the moves of one round to a timeline that repeats. Must not change between renders. */
export type BuildLoop = (tl: gsap.core.Timeline, root: SVGSVGElement) => void;

/**
 * Runs an endless animation inside an SVG at a speed that may change at any time: 0 stands still,
 * 1 is normal. The speed eases in and out, so a machine spins up and runs down instead of jumping.
 */
export function useLoop(ref: RefObject<SVGSVGElement | null>, build: BuildLoop, speed: number): void {
  const timeline = useRef<gsap.core.Timeline | null>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || prefersReducedMotion()) return;
    const context = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, paused: true });
      build(tl, root);
      timeline.current = tl;
    }, root);
    return () => {
      timeline.current = null;
      context.revert();
    };
  }, [ref, build]);

  useEffect(() => {
    const tl = timeline.current;
    if (!tl) return;
    if (speed > 0) tl.play();
    const tween = gsap.to(tl, {
      timeScale: Math.max(speed, 0.01),
      duration: 0.5,
      ease: 'power2.out',
      onComplete: () => {
        if (speed === 0) tl.pause();
      },
    });
    return () => {
      tween.kill();
    };
  }, [speed, build]);
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
