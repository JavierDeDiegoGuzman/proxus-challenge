import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeGraphNode } from "@proxus/shared";
import {
  directedLineBetween,
  layoutKnowledgeGraph
} from "./layout.ts";

/** Creates one deterministic concept node for layout tests. */
function node(index: number): KnowledgeGraphNode {
  return {
    id: `node_${index}`,
    type: "concept",
    name: `Concept ${index}`,
    aliases: [],
    description: null,
    properties: {},
    provenance: { pageNumbers: [], match: "unresolved" }
  };
}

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
