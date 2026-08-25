import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@proxus/shared";

const NODES_PER_RING = 12;
const FIRST_RING_RADIUS = 180;
const RING_GAP = 150;
const CANVAS_PADDING = 130;
const NODE_TYPE_PRIORITY = {
  concept: 0,
  entity: 1,
  person: 2,
  place: 3
} as const;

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

export interface GraphPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * Selects a deterministic connected study overview, preferring well-connected concepts while
 * retaining a path from every chosen node to the overview root whenever the filtered graph allows.
 */
export function selectKnowledgeGraphOverview(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  limit = 12
): readonly KnowledgeGraphNode[] {
  if (nodes.length === 0 || limit <= 0) {
    return [];
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const adjacency = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  for (const edge of edges) {
    if (nodesById.has(edge.source) && nodesById.has(edge.target)) {
      adjacency.get(edge.source)?.add(edge.target);
      adjacency.get(edge.target)?.add(edge.source);
    }
  }
  const rankedNodes = [...nodes].sort((left, right) =>
    (adjacency.get(right.id)?.size ?? 0) - (adjacency.get(left.id)?.size ?? 0)
    || NODE_TYPE_PRIORITY[left.type] - NODE_TYPE_PRIORITY[right.type]
    || left.name.localeCompare(right.name)
  );
  const selected: KnowledgeGraphNode[] = [];
  const selectedIds = new Set<string>();
  const queuedIds = new Set<string>();
  const queue = [rankedNodes[0]!.id];
  queuedIds.add(rankedNodes[0]!.id);

  while (selected.length < Math.min(limit, nodes.length)) {
    const currentId = queue.shift();
    if (currentId === undefined) {
      const nextRoot = rankedNodes.find((node) => !selectedIds.has(node.id));
      if (nextRoot === undefined) {
        break;
      }
      queue.push(nextRoot.id);
      queuedIds.add(nextRoot.id);
      continue;
    }
    const current = nodesById.get(currentId);
    if (current === undefined || selectedIds.has(currentId)) {
      continue;
    }
    selected.push(current);
    selectedIds.add(currentId);

    const neighbors = [...(adjacency.get(currentId) ?? [])]
      .map((id) => nodesById.get(id))
      .filter((node): node is KnowledgeGraphNode => node !== undefined)
      .sort((left, right) =>
        (adjacency.get(right.id)?.size ?? 0) - (adjacency.get(left.id)?.size ?? 0)
        || NODE_TYPE_PRIORITY[left.type] - NODE_TYPE_PRIORITY[right.type]
        || left.name.localeCompare(right.name)
      );
    for (const neighbor of neighbors) {
      if (!selectedIds.has(neighbor.id) && !queuedIds.has(neighbor.id)) {
        queue.push(neighbor.id);
        queuedIds.add(neighbor.id);
      }
    }
  }

  return selected;
}

/** Selects one focus node and its most connected direct neighbors for progressive exploration. */
export function selectKnowledgeGraphFocus(
  nodes: readonly KnowledgeGraphNode[],
  edges: readonly KnowledgeGraphEdge[],
  focusNodeId: string,
  neighborLimit = 10
): readonly KnowledgeGraphNode[] {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const focusNode = nodesById.get(focusNodeId);
  if (focusNode === undefined) {
    return [];
  }

  const degree = new Map(nodes.map((node) => [node.id, 0]));
  const neighborIds = new Set<string>();
  for (const edge of edges) {
    if (!nodesById.has(edge.source) || !nodesById.has(edge.target)) {
      continue;
    }
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    if (edge.source === focusNodeId) {
      neighborIds.add(edge.target);
    } else if (edge.target === focusNodeId) {
      neighborIds.add(edge.source);
    }
  }

  const neighbors = [...neighborIds]
    .map((id) => nodesById.get(id))
    .filter((node): node is KnowledgeGraphNode => node !== undefined)
    .sort((left, right) =>
      (degree.get(right.id) ?? 0) - (degree.get(left.id) ?? 0)
      || NODE_TYPE_PRIORITY[left.type] - NODE_TYPE_PRIORITY[right.type]
      || left.name.localeCompare(right.name)
    )
    .slice(0, Math.max(0, neighborLimit));
  return [focusNode, ...neighbors];
}

/**
 * Places nodes on deterministic concentric rings, optionally reserving the center for one study
 * root so overview and focused exploration communicate hierarchy without a force simulation.
 */
export function layoutKnowledgeGraph(
  nodes: readonly KnowledgeGraphNode[],
  centerNodeId?: string
): KnowledgeGraphLayout {
  if (nodes.length === 0) {
    return { canvasSize: 720, nodes: [] };
  }
  if (nodes.length === 1) {
    return { canvasSize: 720, nodes: [{ node: nodes[0]!, x: 360, y: 360 }] };
  }

  const centerNode = centerNodeId === undefined
    ? undefined
    : nodes.find((node) => node.id === centerNodeId);
  const ringNodes = centerNode === undefined
    ? nodes
    : nodes.filter((node) => node.id !== centerNode.id);
  const ringCount = Math.ceil(ringNodes.length / NODES_PER_RING);
  const outerRadius = FIRST_RING_RADIUS + (ringCount - 1) * RING_GAP;
  const canvasSize = Math.max(720, (outerRadius + CANVAS_PADDING) * 2);
  const center = canvasSize / 2;
  const positioned = ringNodes.map((node, index) => {
    const ring = Math.floor(index / NODES_PER_RING);
    const firstIndex = ring * NODES_PER_RING;
    const nodesInRing = Math.min(NODES_PER_RING, ringNodes.length - firstIndex);
    const angle = -Math.PI / 2 + ((index - firstIndex) * Math.PI * 2) / nodesInRing;
    const radius = FIRST_RING_RADIUS + ring * RING_GAP;
    return {
      node,
      x: center + Math.cos(angle) * radius,
      y: center + Math.sin(angle) * radius
    };
  });

  return {
    canvasSize,
    nodes: centerNode === undefined
      ? positioned
      : [{ node: centerNode, x: center, y: center }, ...positioned]
  };
}

/** Keeps a repositioned node fully inside the square SVG canvas. */
export function clampGraphNodePosition(
  point: GraphPoint,
  canvasSize: number,
  clearance = 56
): GraphPoint {
  const maximum = canvasSize - clearance;
  return {
    x: Math.min(maximum, Math.max(clearance, point.x)),
    y: Math.min(maximum, Math.max(clearance, point.y))
  };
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
