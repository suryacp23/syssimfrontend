import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { applySettings, readSettings, watchSettings, type ProjectSettings } from '@/lib/projectSettings';
import { diagramService } from '@/services/diagramService';
import { useCanvasStore } from '@/store/canvasStore';
import { useMetricsStore } from '@/store/metricsStore';
import { useSimulationStore } from '@/store/simulationStore';
import type { DiagramData } from '@/types/diagram';

/** Settings of the projects opened since the page was loaded, like the diagrams in the canvas store. */
const openedSettings = new Map<string, ProjectSettings>();

/** Gives an open project its own settings, and leaves nothing behind for the next one. */
export function useProjectSession(projectId: string, isLoaded: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!projectId || !isLoaded) return;
    const saved = queryClient.getQueryData<DiagramData>(['diagram', projectId])?.settings;
    applySettings(openedSettings.get(projectId) ?? saved);
    const stopWatching = watchSettings(() => useCanvasStore.getState().setDirty(projectId, true));

    return () => {
      stopWatching();
      const settings = readSettings();
      openedSettings.set(projectId, settings);

      const { isDirty, projects, setDirty } = useCanvasStore.getState();
      if (isDirty[projectId] && projects[projectId]) {
        // Left before the auto-save. When this fails, it stays marked as unsaved.
        diagramService
          .saveDiagram(projectId, { ...projects[projectId], settings })
          .then(() => setDirty(projectId, false))
          .catch(() => undefined);
      }

      useSimulationStore.getState().resetSimulation();
      useMetricsStore.getState().resetMetrics();
      useMetricsStore.getState().toggleFullDashboard(false);
    };
  }, [projectId, isLoaded, queryClient]);
}
