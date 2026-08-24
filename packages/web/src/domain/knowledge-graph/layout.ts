import type { KnowledgeGraphNode } from "@proxus/shared";

const NODES_PER_RING = 12;
const FIRST_RING_RADIUS = 180;
const RING_GAP = 150;
const CANVAS_PADDING = 130;

export interface PositionedGraphNode {
  readonly node: KnowledgeGraphNode;
  readonly x: number;
  readonly y: number;
}

export interface KnowledgeGraphLayout {
  readonly canvasSize: number;
  readonly nodes: readonly PositionedGraphNode[];
}

export interface DirectedLine {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Places nodes on deterministic concentric rings so layout does not change between renders. */
export function layoutKnowledgeGraph(
  nodes: readonly KnowledgeGraphNode[]
): KnowledgeGraphLayout {
  if (nodes.length === 0) {
    return { canvasSize: 720, nodes: [] };
  }
  if (nodes.length === 1) {
    return { canvasSize: 720, nodes: [{ node: nodes[0]!, x: 360, y: 360 }] };
  }

  const ringCount = Math.ceil(nodes.length / NODES_PER_RING);
  const outerRadius = FIRST_RING_RADIUS + (ringCount - 1) * RING_GAP;
  const canvasSize = Math.max(720, (outerRadius + CANVAS_PADDING) * 2);
  const center = canvasSize / 2;
  const positioned = nodes.map((node, index) => {
    const ring = Math.floor(index / NODES_PER_RING);
    const firstIndex = ring * NODES_PER_RING;
    const nodesInRing = Math.min(NODES_PER_RING, nodes.length - firstIndex);
    const angle = -Math.PI / 2 + ((index - firstIndex) * Math.PI * 2) / nodesInRing;
    const radius = FIRST_RING_RADIUS + ring * RING_GAP;
    return {
      node,
      x: center + Math.cos(angle) * radius,
      y: center + Math.sin(angle) * radius
    };
  });

  return { canvasSize, nodes: positioned };
}

/** Shortens a center-to-center edge so its arrow ends at the target glyph boundary. */
export function directedLineBetween(
  source: PositionedGraphNode,
  target: PositionedGraphNode,
  clearance = 54
): DirectedLine | undefined {
  const deltaX = target.x - source.x;
  const deltaY = target.y - source.y;
  const distance = Math.hypot(deltaX, deltaY);
  if (distance === 0) {
    return undefined;
  }
  const boundedClearance = Math.min(clearance, distance / 3);
  const unitX = deltaX / distance;
  const unitY = deltaY / distance;
  return {
    x1: source.x + unitX * boundedClearance,
    y1: source.y + unitY * boundedClearance,
    x2: target.x - unitX * boundedClearance,
    y2: target.y - unitY * boundedClearance
  };
}
