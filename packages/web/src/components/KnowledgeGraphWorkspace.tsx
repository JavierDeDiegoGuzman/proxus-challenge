import { useAtomSet } from "@effect/atom-react";
import type {
  KnowledgeGraph,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeGraphNodeType,
  KnowledgeGraphStatus
} from "@proxus/shared";
import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  getKnowledgeGraphStatusAction,
  retryKnowledgeGraphAction
} from "../domain/knowledge-graph/atoms.ts";
import {
  directedLineBetween,
  layoutKnowledgeGraph,
  type PositionedGraphNode
} from "../domain/knowledge-graph/layout.ts";

interface KnowledgeGraphWorkspaceProps {
  readonly contentHash: string;
}

interface GraphNodeStyle {
  readonly label: string;
  readonly fill: string;
  readonly stroke: string;
}

const NODE_TYPES: readonly KnowledgeGraphNodeType[] = ["person", "place", "entity", "concept"];
const NODE_STYLES: Record<KnowledgeGraphNodeType, GraphNodeStyle> = {
  person: { label: "Person", fill: "#DCEBEA", stroke: "#2F6F73" },
  place: { label: "Place", fill: "#E5EBF4", stroke: "#4F6F8F" },
  entity: { label: "Entity", fill: "#EEE8F2", stroke: "#725B7E" },
  concept: { label: "Concept", fill: "#EDF0DF", stroke: "#66733D" }
};
const unavailableStatus = {
  status: "failed",
  message: "The knowledge graph is temporarily unavailable."
} as const satisfies KnowledgeGraphStatus;

/** Loads background graph status and renders generation, failure, or interactive ready states. */
export function KnowledgeGraphWorkspace({ contentHash }: KnowledgeGraphWorkspaceProps) {
  const getStatus = useAtomSet(getKnowledgeGraphStatusAction, { mode: "promise" });
  const retryGraph = useAtomSet(retryKnowledgeGraphAction, { mode: "promise" });
  const [status, setStatus] = useState<KnowledgeGraphStatus>({ status: "pending" });
  const [pollGeneration, setPollGeneration] = useState(0);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;

    /** Reads one status snapshot and schedules another only while generation remains active. */
    const poll = async () => {
      try {
        const nextStatus = await getStatus(contentHash);
        if (disposed) {
          return;
        }
        setStatus(nextStatus);
        if (nextStatus.status === "pending" || nextStatus.status === "running") {
          timer = window.setTimeout(() => void poll(), 1_500);
        }
      } catch {
        if (!disposed) {
          setStatus(unavailableStatus);
        }
      }
    };

    setStatus({ status: "pending" });
    void poll();
    return () => {
      disposed = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [contentHash, getStatus, pollGeneration]);

  /** Requests the only explicit browser-side graph retry and restarts status polling. */
  const retry = async () => {
    try {
      const nextStatus = await retryGraph(contentHash);
      setStatus(nextStatus);
      setPollGeneration((current) => current + 1);
    } catch {
      setStatus(unavailableStatus);
    }
  };

  if (status.status === "pending" || status.status === "running") {
    return (
      <main className="graph-panel graph-state" aria-live="polite" aria-busy="true">
        <span className="graph-spinner" aria-hidden="true" />
        <h2>{status.status === "pending" ? "Graph queued" : "Building study graph"}</h2>
        <p>You can keep using chat while relationships are extracted in the background.</p>
      </main>
    );
  }

  if (status.status === "failed") {
    return (
      <main className="graph-panel graph-state" role="alert">
        <span className="graph-failed-icon" aria-hidden="true">!</span>
        <h2>Graph unavailable</h2>
        <p>{status.message}</p>
        <button className="primary-button" type="button" onClick={() => void retry()}>
          Retry graph generation
        </button>
      </main>
    );
  }

  return <ReadyKnowledgeGraph graph={status.graph} />;
}

/** Renders type filters, zoomable SVG, legend, and a read-only inspector for one ready graph. */
function ReadyKnowledgeGraph({ graph }: { readonly graph: KnowledgeGraph }) {
  const [enabledTypes, setEnabledTypes] = useState<readonly KnowledgeGraphNodeType[]>(NODE_TYPES);
  const [selectedNodeId, setSelectedNodeId] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const visibleNodes = useMemo(
    () => graph.nodes.filter((node) => enabledTypes.includes(node.type)),
    [enabledTypes, graph.nodes]
  );
  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((node) => node.id)),
    [visibleNodes]
  );
  const visibleEdges = useMemo(
    () => graph.edges.filter((edge) =>
      visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target)
    ),
    [graph.edges, visibleNodeIds]
  );
  const layout = useMemo(() => layoutKnowledgeGraph(visibleNodes), [visibleNodes]);
  const positions = useMemo(
    () => new Map(layout.nodes.map((position) => [position.node.id, position])),
    [layout.nodes]
  );
  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId);

  useEffect(() => {
    if (selectedNode !== undefined && !visibleNodeIds.has(selectedNode.id)) {
      setSelectedNodeId(undefined);
    }
  }, [selectedNode, visibleNodeIds]);

  /** Toggles one fixed node category without changing graph data or other filters. */
  const toggleType = (nodeType: KnowledgeGraphNodeType) => {
    setEnabledTypes((current) => current.includes(nodeType)
      ? current.filter((item) => item !== nodeType)
      : [...current, nodeType]);
  };

  return (
    <main className="graph-panel" aria-label="PDF knowledge graph">
      <div className="graph-toolbar">
        <div className="graph-filters" aria-label="Filter graph node types">
          {NODE_TYPES.map((nodeType) => (
            <button
              className={enabledTypes.includes(nodeType) ? "is-active" : ""}
              key={nodeType}
              type="button"
              aria-pressed={enabledTypes.includes(nodeType)}
              onClick={() => toggleType(nodeType)}
            >
              <span
                className={`graph-filter-shape shape-${nodeType}`}
                style={{ backgroundColor: NODE_STYLES[nodeType].fill }}
                aria-hidden="true"
              />
              {NODE_STYLES[nodeType].label}
            </button>
          ))}
        </div>
        <div className="graph-zoom" aria-label="Graph zoom controls">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= 0.6}
            onClick={() => setZoom((current) => Math.max(0.6, current - 0.2))}
          >−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= 1.8}
            onClick={() => setZoom((current) => Math.min(1.8, current + 0.2))}
          >+</button>
          <button type="button" onClick={() => setZoom(1)}>Reset</button>
        </div>
      </div>

      <div className="graph-workspace">
        <div className="graph-canvas-scroll">
          {visibleNodes.length === 0
            ? (
                <div className="graph-empty">
                  <h2>No visible nodes</h2>
                  <p>Enable at least one node type to display the graph.</p>
                </div>
              )
            : (
                <svg
                  className="graph-canvas"
                  viewBox={`0 0 ${layout.canvasSize} ${layout.canvasSize}`}
                  style={{ width: `${zoom * 100}%` }}
                  role="img"
                  aria-label={`Directed graph with ${visibleNodes.length} nodes and ${visibleEdges.length} edges`}
                >
                  <defs>
                    <marker
                      id="graph-arrow"
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="7"
                      markerHeight="7"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 0 L 10 5 L 0 10 z" fill="#64727D" />
                    </marker>
                  </defs>
                  {visibleEdges.map((edge) => {
                    const source = positions.get(edge.source);
                    const target = positions.get(edge.target);
                    return source === undefined || target === undefined
                      ? null
                      : <GraphEdge edge={edge} source={source} target={target} key={edge.id} />;
                  })}
                  {layout.nodes.map((position) => (
                    <GraphNode
                      key={position.node.id}
                      position={position}
                      selected={position.node.id === selectedNodeId}
                      onSelect={setSelectedNodeId}
                    />
                  ))}
                </svg>
              )}
        </div>

        <GraphInspector node={selectedNode} edges={graph.edges} nodes={graph.nodes} />
      </div>

      <div className="graph-legend" aria-label="Graph legend">
        {NODE_TYPES.map((nodeType) => (
          <span key={nodeType}>
            <GraphNodeGlyph type={nodeType} compact />
            {NODE_STYLES[nodeType].label}
          </span>
        ))}
        <span className="graph-direction"><i aria-hidden="true">→</i> Directed relationship</span>
      </div>
    </main>
  );
}

/** Draws one labeled directed edge, including a compact loop for self relationships. */
function GraphEdge({
  edge,
  source,
  target
}: {
  readonly edge: KnowledgeGraphEdge;
  readonly source: PositionedGraphNode;
  readonly target: PositionedGraphNode;
}) {
  const line = directedLineBetween(source, target);
  if (line === undefined) {
    const path = `M ${source.x} ${source.y - 43} C ${source.x + 85} ${source.y - 110}, ${source.x + 105} ${source.y + 30}, ${source.x + 45} ${source.y + 10}`;
    return (
      <g className="graph-edge">
        <path d={path} markerEnd="url(#graph-arrow)" />
        <text x={source.x + 88} y={source.y - 48}>{edge.label}</text>
      </g>
    );
  }

  return (
    <g className="graph-edge">
      <line {...line} markerEnd="url(#graph-arrow)" />
      <text x={(line.x1 + line.x2) / 2} y={(line.y1 + line.y2) / 2 - 8}>
        {edge.label}
      </text>
    </g>
  );
}

/** Draws one keyboard-selectable node with a type-specific shape and compact label. */
function GraphNode({
  position,
  selected,
  onSelect
}: {
  readonly position: PositionedGraphNode;
  readonly selected: boolean;
  readonly onSelect: (nodeId: string) => void;
}) {
  const lines = graphNodeLabel(position.node.name);

  /** Selects this node with Enter or Space when its SVG group has keyboard focus. */
  const selectWithKeyboard = (event: ReactKeyboardEvent<SVGGElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(position.node.id);
    }
  };

  return (
    <g
      className={`graph-node ${selected ? "is-selected" : ""}`}
      transform={`translate(${position.x} ${position.y})`}
      role="button"
      tabIndex={0}
      aria-label={`${NODE_STYLES[position.node.type].label}: ${position.node.name}`}
      onClick={() => onSelect(position.node.id)}
      onKeyDown={selectWithKeyboard}
    >
      <title>{position.node.name}</title>
      <GraphNodeGlyph type={position.node.type} />
      <text textAnchor="middle" aria-hidden="true">
        {lines.map((line, index) => (
          <tspan key={`${index}-${line}`} x="0" dy={index === 0 ? (lines.length === 1 ? "0.35em" : "-0.1em") : "1.15em"}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

/** Draws the muted geometric glyph assigned to one fixed node type. */
function GraphNodeGlyph({
  type,
  compact = false
}: {
  readonly type: KnowledgeGraphNodeType;
  readonly compact?: boolean;
}) {
  const style = NODE_STYLES[type];
  const common = { fill: style.fill, stroke: style.stroke, strokeWidth: 2 };
  return (
    <svg
      className={`graph-node-glyph shape-${type}`}
      viewBox="-56 -52 112 104"
      width={compact ? 24 : 112}
      height={compact ? 24 : 104}
      x={compact ? undefined : -56}
      y={compact ? undefined : -52}
      aria-hidden="true"
    >
      <g>
        {type === "person" && <circle r="43" {...common} />}
        {type === "place" && <polygon points="0,-48 52,0 0,48 -52,0" {...common} />}
        {type === "entity" && <rect x="-48" y="-40" width="96" height="80" rx="12" {...common} />}
        {type === "concept" && <polygon points="-46,-34 0,-50 46,-34 46,34 0,50 -46,34" {...common} />}
      </g>
    </svg>
  );
}

/** Displays immutable node details and its visible source pages without note-like editing controls. */
function GraphInspector({
  node,
  edges,
  nodes
}: {
  readonly node: KnowledgeGraphNode | undefined;
  readonly edges: readonly KnowledgeGraphEdge[];
  readonly nodes: readonly KnowledgeGraphNode[];
}) {
  if (node === undefined) {
    return (
      <aside className="graph-inspector">
        <p className="panel-eyebrow">Inspector</p>
        <h2>Select a node</h2>
        <p>Choose a shape to review its properties and relationships.</p>
      </aside>
    );
  }

  const nodeNames = new Map(nodes.map((item) => [item.id, item.name]));
  const relationships = edges.filter((edge) => edge.source === node.id || edge.target === node.id);
  return (
    <aside className="graph-inspector" aria-live="polite">
      <p className="panel-eyebrow">{NODE_STYLES[node.type].label}</p>
      <h2>{node.name}</h2>
      {node.description !== null && <p>{node.description}</p>}

      {node.aliases.length > 0 && (
        <section>
          <h3>Aliases</h3>
          <p>{node.aliases.join(", ")}</p>
        </section>
      )}

      {Object.keys(node.properties).length > 0 && (
        <section>
          <h3>Properties</h3>
          <dl>
            {Object.entries(node.properties).map(([key, value]) => (
              <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </section>
      )}

      <section>
        <h3>Relationships</h3>
        {relationships.length === 0
          ? <p>None in the current graph.</p>
          : (
              <ul>
                {relationships.map((edge) => {
                  const outgoing = edge.source === node.id;
                  const otherId = outgoing ? edge.target : edge.source;
                  return (
                    <li key={edge.id}>
                      {outgoing ? "→" : "←"} <strong>{edge.label}</strong> {nodeNames.get(otherId) ?? otherId}
                    </li>
                  );
                })}
              </ul>
            )}
      </section>

      <section>
        <h3>Source location</h3>
        <p>
          {node.provenance.pageNumbers.length === 0
            ? "Page unresolved"
            : `PDF ${node.provenance.pageNumbers.map((page) => `p. ${page}`).join(", ")}`}
          {` · ${node.provenance.match}`}
        </p>
      </section>
    </aside>
  );
}

/** Splits a long node name into at most two short SVG label lines. */
function graphNodeLabel(name: string): readonly string[] {
  const words = name.trim().split(/\s+/u);
  if (name.length <= 16 || words.length === 1) {
    return [name.length <= 18 ? name : `${name.slice(0, 17)}…`];
  }
  const midpoint = Math.ceil(words.length / 2);
  const first = words.slice(0, midpoint).join(" ");
  const second = words.slice(midpoint).join(" ");
  return [first, second].map((line) => line.length <= 18 ? line : `${line.slice(0, 17)}…`);
}
