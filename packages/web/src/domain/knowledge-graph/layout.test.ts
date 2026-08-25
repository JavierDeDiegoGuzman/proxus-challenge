import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeGraphEdge, KnowledgeGraphNode, KnowledgeGraphNodeType } from "@proxus/shared";
import {
  clampGraphNodePosition,
  directedLineBetween,
  layoutKnowledgeGraph,
  selectKnowledgeGraphFocus,
  selectKnowledgeGraphOverview
} from "./layout.ts";

/** Creates one deterministic graph node with an optional fixed ontology type for layout tests. */
function node(index: number, type: KnowledgeGraphNodeType = "concept"): KnowledgeGraphNode {
  return {
    id: `node_${index}`,
    type,
    name: `Concept ${index}`,
    aliases: [],
    description: null,
    properties: {},
    provenance: { pageNumbers: [], match: "unresolved" }
  };
}

/** Creates one directed test relationship between two deterministic node IDs. */
function edge(index: number, source: number, target: number): KnowledgeGraphEdge {
  return {
    id: `edge_${index}`,
    source: `node_${source}`,
    target: `node_${target}`,
    predicate: "RELATES_TO",
    label: "relates to"
  };
}

/**
 * WHAT: Verifies the default study overview is deterministic, bounded, and connected around the
 * most connected node instead of exposing the complete graph.
 *
 * HOW:
 * 1. Builds six typed nodes with one entity root connected to three branches.
 * 2. Requests the overview twice with a four-node limit.
 * 3. Verifies both selections are identical, contain exactly four nodes, and start at the root.
 * 4. Verifies every selected non-root node has a relationship to another selected node.
 */
test("selects a bounded connected graph overview", () => {
  const nodes = [
    node(0, "entity"),
    node(1),
    node(2),
    node(3, "person"),
    node(4, "place"),
    node(5, "entity")
  ];
  const edges = [
    edge(0, 0, 1),
    edge(1, 0, 2),
    edge(2, 0, 5),
    edge(3, 1, 3),
    edge(4, 2, 4)
  ];

  const first = selectKnowledgeGraphOverview(nodes, edges, 4);
  const second = selectKnowledgeGraphOverview(nodes, edges, 4);
  const selectedIds = new Set(first.map(({ id }) => id));

  assert.deepEqual(first, second);
  assert.equal(first.length, 4);
  assert.equal(first[0]?.id, "node_0");
  assert.ok(first.slice(1).every(({ id }) => edges.some(({ source, target }) =>
    (source === id && selectedIds.has(target)) || (target === id && selectedIds.has(source))
  )));
});

/**
 * WHAT: Verifies focused exploration shows only the selected node and its strongest direct
 * neighbors, ordered deterministically by graph importance.
 *
 * HOW:
 * 1. Builds one focus node with three direct neighbors and two secondary relationships.
 * 2. Gives one direct neighbor the highest degree through those secondary relationships.
 * 3. Requests a focus view limited to two neighbors.
 * 4. Verifies the focus remains first and only the two strongest direct neighbors are returned.
 */
test("selects direct neighbors for focused exploration", () => {
  const nodes = Array.from({ length: 6 }, (_, index) => node(index));
  const edges = [
    edge(0, 0, 1),
    edge(1, 0, 2),
    edge(2, 0, 3),
    edge(3, 2, 4),
    edge(4, 2, 5)
  ];

  const focused = selectKnowledgeGraphFocus(nodes, edges, "node_0", 2);

  assert.deepEqual(focused.map(({ id }) => id), ["node_0", "node_2", "node_1"]);
});

/**
 * WHAT: Verifies graph layout is deterministic, finite, and expands to a second ring instead of
 * overlapping every node at one fixed radius.
 *
 * HOW:
 * 1. Builds thirteen fixed nodes, one beyond the twelve-node ring capacity.
 * 2. Computes the layout twice with identical input order.
 * 3. Verifies both results are exactly equal and every coordinate is finite.
 * 4. Verifies the thirteenth node uses a larger radius than the first ring.
 */
test("lays graph nodes out deterministically across rings", () => {
  const nodes = Array.from({ length: 13 }, (_, index) => node(index));

  const first = layoutKnowledgeGraph(nodes);
  const second = layoutKnowledgeGraph(nodes);

  assert.deepEqual(first, second);
  assert.ok(first.nodes.every((item) => Number.isFinite(item.x) && Number.isFinite(item.y)));
  const center = first.canvasSize / 2;
  const firstRadius = Math.hypot(first.nodes[0]!.x - center, first.nodes[0]!.y - center);
  const secondRadius = Math.hypot(first.nodes[12]!.x - center, first.nodes[12]!.y - center);
  assert.ok(secondRadius > firstRadius);
});

/**
 * WHAT: Verifies overview and focus layouts reserve the canvas center for their semantic root.
 *
 * HOW:
 * 1. Builds one root and three surrounding nodes.
 * 2. Requests a deterministic layout centered on the root ID.
 * 3. Verifies the root occupies the exact canvas center.
 * 4. Verifies every remaining node stays on the surrounding ring.
 */
test("centers the selected study root", () => {
  const layout = layoutKnowledgeGraph(
    Array.from({ length: 4 }, (_, index) => node(index)),
    "node_2"
  );
  const center = layout.canvasSize / 2;
  const root = layout.nodes.find(({ node: item }) => item.id === "node_2");

  assert.deepEqual(root, { node: node(2), x: center, y: center });
  assert.ok(layout.nodes
    .filter(({ node: item }) => item.id !== "node_2")
    .every(({ x, y }) => Math.hypot(x - center, y - center) > 0));
});

/**
 * WHAT: Verifies directed edge geometry stops before both node centers and safely omits a
 * zero-length line for a self relationship.
 *
 * HOW:
 * 1. Positions source and target nodes two hundred units apart on one horizontal axis.
 * 2. Calculates endpoints using a fifty-unit glyph clearance.
 * 3. Verifies the line begins and ends at the expected glyph boundaries.
 * 4. Calculates a self edge and verifies no invalid line coordinates are returned.
 */
test("shortens directed edges at node boundaries", () => {
  const source = { node: node(1), x: 100, y: 200 };
  const target = { node: node(2), x: 300, y: 200 };

  assert.deepEqual(directedLineBetween(source, target, 50), {
    x1: 150,
    y1: 200,
    x2: 250,
    y2: 200
  });
  assert.equal(directedLineBetween(source, source, 50), undefined);
});

/**
 * WHAT: Verifies a dragged graph node cannot leave the visible SVG canvas.
 *
 * HOW:
 * 1. Supplies coordinates beyond opposite edges of a fixed seven-hundred-and-twenty-unit canvas.
 * 2. Applies the same glyph clearance used by the interactive graph.
 * 3. Verifies both coordinates are clamped inside the visible node boundary.
 */
test("keeps dragged graph nodes inside the canvas", () => {
  assert.deepEqual(clampGraphNodePosition({ x: -40, y: 800 }, 720), {
    x: 56,
    y: 664
  });
});
