"use client";

import React, { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { Copy, Check, Download, ServerCog } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useCanvasStore } from '@/store/canvasStore';
import { useScalingStore } from '@/store/scalingStore';
import { useFailureStore } from '@/store/failureStore';
import { useProject } from '@/hooks/useProjects';
import { ExportArtifact, generateInfraBundle } from '@/lib/export';

interface ExportInfraDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function downloadArtifact(artifact: ExportArtifact): void {
  const blob = new Blob([artifact.content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = artifact.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ExportInfraDialog({ open, onOpenChange }: ExportInfraDialogProps) {
  const { id } = useParams();
  const projectId = typeof id === 'string' ? id : '';
  const { data: project } = useProject(projectId);

  const activeProjectId = useCanvasStore((state) => state.activeProjectId);
  const projects = useCanvasStore((state) => state.projects);
  const virtualUsers = useScalingStore((state) => state.virtualUsers);
  const requestsPerVu = useScalingStore((state) => state.requestsPerVu);
  const trafficPattern = useScalingStore((state) => state.trafficPattern);
  const loadBalancerAlgo = useScalingStore((state) => state.loadBalancerAlgo);
  const scalingPolicies = useScalingStore((state) => state.scalingPolicies);
  const nodeReplicas = useScalingStore((state) => state.nodeReplicas);
  const failureConfig = useFailureStore((state) => state.config);

  const [activeTab, setActiveTab] = useState<ExportArtifact['id']>('k8s');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const artifacts = useMemo(() => {
    const data = activeProjectId ? projects[activeProjectId] : undefined;
    return generateInfraBundle({
      projectName: project?.title ?? 'sysdesign-sim',
      nodes: data?.nodes ?? [],
      edges: data?.edges ?? [],
      virtualUsers,
      requestsPerVu,
      trafficPattern,
      loadBalancerAlgo,
      scalingPolicies,
      nodeReplicas,
      failureConfig,
    });
  }, [
    activeProjectId,
    projects,
    project?.title,
    virtualUsers,
    requestsPerVu,
    trafficPattern,
    loadBalancerAlgo,
    scalingPolicies,
    nodeReplicas,
    failureConfig,
  ]);

  const current = artifacts.find((a) => a.id === activeTab) ?? artifacts[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(current.content);
      setCopiedId(current.id);
      toast.success(`Copied ${current.filename}`);
      setTimeout(() => setCopiedId((prev) => (prev === current.id ? null : prev)), 1500);
    } catch {
      toast.error('Clipboard access failed');
    }
  };

  const handleDownloadAll = () => {
    artifacts.forEach((artifact, idx) => {
      setTimeout(() => downloadArtifact(artifact), idx * 120);
    });
    toast.success(`Downloading ${artifacts.length} files`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl w-[calc(100vw-2rem)] h-[85vh] flex flex-col overflow-hidden p-5 gap-3">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ServerCog className="w-5 h-5 text-sky-500" />
            Export Docker &amp; Kubernetes Stack
          </DialogTitle>
          <DialogDescription>
            Generate pinned Docker Compose, Nginx LB/CDN, multi-node Kind Kubernetes cluster manifests (with HPA, StatefulSet, Secrets, NetworkPolicy, Ingress), and k6 load test from this diagram.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5 border-b pb-2">
          {artifacts.map((artifact) => (
            <button
              key={artifact.id}
              type="button"
              onClick={() => setActiveTab(artifact.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === artifact.id
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {artifact.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-mono">{current.filename}</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopy} className="gap-1.5 h-7 text-xs cursor-pointer">
              {copiedId === current.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              Copy
            </Button>
            <Button variant="outline" size="sm" onClick={() => downloadArtifact(current)} className="gap-1.5 h-7 text-xs cursor-pointer">
              <Download className="w-3.5 h-3.5" />
              Download {current.filename}
            </Button>
            <Button size="sm" onClick={handleDownloadAll} className="gap-1.5 h-7 text-xs bg-sky-600 hover:bg-sky-700 text-white cursor-pointer">
              <Download className="w-3.5 h-3.5" />
              Download All
            </Button>
          </div>
        </div>

        <pre className="flex-1 min-h-0 overflow-auto rounded-lg border bg-zinc-950 text-zinc-100 p-4 text-[11px] leading-relaxed font-mono select-text">
          <code>{current.content}</code>
        </pre>

        <div className="rounded-lg border bg-muted/40 px-3 py-2 text-[11px] font-mono text-muted-foreground space-y-1">
          <div><strong className="text-foreground">Docker:</strong> cp .env.example .env &amp;&amp; docker compose up -d &amp;&amp; k6 run k6-loadtest.js</div>
          <div><strong className="text-foreground">Kubernetes (Kind):</strong> kind create cluster --config kind-cluster.yaml &amp;&amp; kubectl apply -f k8s-manifests.yaml</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
