import { useEffect, useRef, type RefObject } from 'react';
import { useNodesInitialized, useReactFlow, type FitViewOptions } from '@xyflow/react';
import { useCanvasStore } from '@/store/canvasStore';
import { useSimulationStore } from '@/store/simulationStore';

export const FIT_VIEW: FitViewOptions = { padding: 0.18, maxZoom: 1.2 };

/** Decides when the canvas moves by itself: once for a diagram that opens, and when panels change for a run. */
export function useCanvasView(wrapper: RefObject<HTMLDivElement | null>): void {
  const { fitView, getViewport, setViewport } = useReactFlow();
  const nodesReady = useNodesInitialized();

  // Fit a saved diagram when it opens. Not an empty canvas, which would jump at the first drop.
  const isLoaded = useCanvasStore((s) => Boolean(s.activeProjectId && s.loadedProjects[s.activeProjectId]));
  const isEmpty = useCanvasStore((s) => !(s.activeProjectId && s.projects[s.activeProjectId]?.nodes.length));
  const needsFit = useRef<boolean | null>(null);
  useEffect(() => {
    if (!isLoaded) return;
    if (needsFit.current === null) needsFit.current = !isEmpty;
    if (needsFit.current && nodesReady) {
      needsFit.current = false;
      fitView(FIT_VIEW);
    }
  }, [isLoaded, isEmpty, nodesReady, fitView]);

  // A run closes the parts list and opens the results. Keep the middle of the diagram in the middle.
  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    let width = element.clientWidth;
    let wasRunning = useSimulationStore.getState().isRunning;
    const observer = new ResizeObserver(() => {
      const { isRunning } = useSimulationStore.getState();
      if (isRunning !== wasRunning) {
        const view = getViewport();
        setViewport({ ...view, x: view.x + (element.clientWidth - width) / 2 });
        wasRunning = isRunning;
      }
      width = element.clientWidth;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [wrapper, getViewport, setViewport]);
}
