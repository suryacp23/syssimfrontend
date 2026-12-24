"use client";

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useReactFlow,
  NodeMouseHandler,
  Connection,
  Edge,
  IsValidConnection,
} from '@xyflow/react';
import { v4 as uuidv4 } from 'uuid';

import '@xyflow/react/dist/style.css';

import { useCanvasStore, SystemNode } from '@/store/canvasStore';
import { CustomNode } from './CustomNode';
import { CustomEdge } from './CustomEdge';
import { CanvasToolbar } from './CanvasToolbar';
import { SimulationControls } from './SimulationControls';
import { UserCrowd } from './UserCrowd';
import { SystemNodeType, SystemNodeData, CAPTION_HEIGHT, NODE_HEIGHT, NODE_WIDTH } from '@/types/node';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useSimulation } from '@/hooks/useSimulation';
import { useSimulationStore } from '@/store/simulationStore';
import { useCanvasView } from '@/hooks/useCanvasView';
import { ContextMenu } from './ContextMenu';

const nodeTypes = {
  custom: CustomNode,
};

const edgeTypes = {
  custom: CustomEdge,
};

export function Canvas() {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  
  // Tick simulator clock loop
  useSimulation();
  useCanvasView(reactFlowWrapper);
  
  const {
    activeProjectId,
    projects,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    setSelectedNodeId,
    setSelectedEdgeId,
    removeNode,
    reconnectEdge,
    duplicateNode,
    copySelection,
    bringToFront,
    sendToBack,
  } = useCanvasStore();

  const projectData = activeProjectId ? projects[activeProjectId] : undefined;
  const nodes = useMemo(() => projectData?.nodes ?? [], [projectData?.nodes]);
  const edges = useMemo(() => projectData?.edges ?? [], [projectData?.edges]);

  // A run works with the design it started with, so only positions may change meanwhile
  const isRunning = useSimulationStore((s) => s.isRunning);

  // Register Keyboard Shortcuts
  useKeyboardShortcuts();

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    node: SystemNode;
  } | null>(null);

  // Edge Reconnection State
  const edgeReconnectSuccessful = useRef(true);

  const onDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();

      const type = event.dataTransfer.getData('application/reactflow') as SystemNodeType;
      const label = event.dataTransfer.getData('application/reactflow-label');

      if (typeof type === 'undefined' || !type) {
        return;
      }

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const newNode = {
        id: uuidv4(),
        type: 'custom',
        // The pointer holds the component by its middle
        position: { x: position.x - NODE_WIDTH / 2, y: position.y - (NODE_HEIGHT - CAPTION_HEIGHT) / 2 },
        data: { label, type, width: NODE_WIDTH, height: NODE_HEIGHT } as SystemNodeData,
      };

      addNode(newNode);
    },
    [screenToFlowPosition, addNode]
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (_, node) => {
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      setContextMenu(null);
    },
    [setSelectedNodeId, setSelectedEdgeId]
  );

  const onEdgeClick = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      setSelectedEdgeId(edge.id);
      setSelectedNodeId(null);
      setContextMenu(null);
    },
    [setSelectedEdgeId, setSelectedNodeId]
  );

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setContextMenu(null);
  }, [setSelectedNodeId, setSelectedEdgeId]);

  const onNodeDragStart = useCallback(() => {
    useCanvasStore.getState().pushState();
  }, []);

  // Context Menu Handlers
  const onNodeContextMenu: NodeMouseHandler = useCallback(
    (event, node) => {
      event.preventDefault();
      if (useSimulationStore.getState().isRunning) return;
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        node: node as SystemNode,
      });
    },
    []
  );

  const onRenameNode = useCallback(
    (node: SystemNode) => {
      setSelectedNodeId(node.id);
      setSelectedEdgeId(null);
      // Let React state update and then focus the input
      setTimeout(() => {
        const input = document.getElementById('node-label');
        if (input) {
          input.focus();
          (input as HTMLInputElement).select();
        }
      }, 50);
    },
    [setSelectedNodeId, setSelectedEdgeId]
  );

  const onCopyNode = useCallback(
    (node: SystemNode) => {
      const previousNodes = [...nodes];
      const previousEdges = [...edges];

      // Select ONLY the targeted node in store temporarily to copy it
      useCanvasStore.setState((state) => {
        const proj = state.projects[activeProjectId!];
        if (!proj) return {};
        return {
          projects: {
            ...state.projects,
            [activeProjectId!]: {
              nodes: proj.nodes.map((n) => ({ ...n, selected: n.id === node.id })),
              edges: proj.edges.map((e) => ({ ...e, selected: false })),
            },
          },
        };
      });

      copySelection();

      // Restore previous selections
      useCanvasStore.setState({
        projects: {
          ...useCanvasStore.getState().projects,
          [activeProjectId!]: { nodes: previousNodes, edges: previousEdges },
        },
      });
    },
    [nodes, edges, activeProjectId, copySelection]
  );

  // Edge Reconnection Handlers
  const onReconnectStart = useCallback(() => {
    edgeReconnectSuccessful.current = false;
  }, []);

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      edgeReconnectSuccessful.current = true;
      reconnectEdge(oldEdge, newConnection);
    },
    [reconnectEdge]
  );

  const onReconnectEnd = useCallback(
    (_: MouseEvent | TouchEvent, edge: Edge) => {
      if (!edgeReconnectSuccessful.current) {
        useCanvasStore.getState().removeEdge(edge.id);
      }
      edgeReconnectSuccessful.current = true;
    },
    []
  );

  // Connection Validation (Prevent self-loops and duplicate edges)
  const isValidConnection: IsValidConnection = useCallback(
    (connection) => {
      // Prevent connecting to self
      if (connection.source === connection.target) return false;

      // Prevent duplicate connections (same handles)
      const exists = edges.some(
        (edge) =>
          edge.source === connection.source &&
          edge.sourceHandle === connection.sourceHandle &&
          edge.target === connection.target &&
          edge.targetHandle === connection.targetHandle
      );
      return !exists;
    },
    [edges]
  );

  return (
    <div className="@container w-full h-full relative animate-fade-in" ref={reactFlowWrapper}>
      <CanvasToolbar />
      <SimulationControls />
      <UserCrowd />
      
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onNodeClick={onNodeClick}
        onEdgeClick={onEdgeClick}
        onPaneClick={onPaneClick}
        onNodeDragStart={onNodeDragStart}
        onNodeContextMenu={onNodeContextMenu}
        onReconnect={onReconnect}
        onReconnectStart={onReconnectStart}
        onReconnectEnd={onReconnectEnd}
        isValidConnection={isValidConnection}
        nodesConnectable={!isRunning}
        edgesReconnectable={!isRunning}
        deleteKeyCode={null} // useKeyboardShortcuts does it
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        connectionLineStyle={{ stroke: '#38bdf8', strokeWidth: 4 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--bench-dot)" gap={22} size={1.5} />
        {/* Only needed once the diagram no longer fits on the screen */}
        {nodes.length > 12 && (
          <MiniMap 
            zoomable 
            pannable 
            className="!bottom-4 !right-4 !border-zinc-800 !rounded-xl overflow-hidden shadow-md"
            style={{ width: 140, height: 96, backgroundColor: '#09090b' }} // zinc-950
            maskColor="#27272a80" // zinc-800 with opacity for the mask
            nodeColor="#52525b" // zinc-500 for nodes in the minimap
          />
        )}
        <Controls className="!bottom-4 !left-4 [&_button]:!bg-zinc-950 [&_button]:!text-zinc-100 [&_button]:!border-zinc-800 [&_button]:hover:!bg-zinc-900 shadow-md rounded-md overflow-hidden" />
        
        {nodes.length === 0 && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-muted-foreground/50 pointer-events-none select-none flex flex-col items-center">
            <p className="text-base font-medium text-foreground/80">Start with a Client, an API Server and a Database</p>
            <p className="mt-1 text-sm">Drag them here from the left, then pull a cable from one to the next.</p>
          </div>
        )}
      </ReactFlow>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          node={contextMenu.node}
          onClose={() => setContextMenu(null)}
          onRename={onRenameNode}
          onDuplicate={(node) => duplicateNode(node.id)}
          onDelete={(node) => removeNode(node.id)}
          onCopy={onCopyNode}
          onBringForward={(node) => bringToFront(node.id)}
          onSendBack={(node) => sendToBack(node.id)}
        />
      )}
    </div>
  );
}
