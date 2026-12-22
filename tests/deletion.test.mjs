import test from "node:test";
import assert from "node:assert/strict";
import {
  start,
  step,
  screen,
  valid,
  activeCards,
  fieldAt,
} from "../src/game.ts";
import { removeQuestion } from "../src/drafts.ts";
import { demo, blank } from "../src/demo.ts";

function pack() {
  const topics = structuredClone(demo.topics.slice(0, 2));
  for (const t of topics) t.cards = t.cards.slice(0, 3);
  return {
    ...demo,
    prices: [100, 200, 300],
    topics,
    extraRounds: [structuredClone(topics)],
  };
}
const act = (g, type, id = 0) => step(g, { type, id }, 1000);
test("deletion clears the whole cell and keeps adjacent prices, rows and other rounds", () => {
  const p = pack();
  const original = structuredClone(p);
  Object.assign(p.extraRounds[0][1].cards[1], {
    q: "old question",
    a: "old answer",
    s: "old solution",
    qi: "old image",
    ai: "old answer image",
    si: "old solution image",
    secret: true,
    modifier: { kind: "swap" },
  });
  const marker = removeQuestion(p, 1, 1, 1);
  assert.deepEqual(marker, { ...blank(), removed: true });
  assert.equal(p.extraRounds[0][1].cards[1], marker);
  assert.equal(activeCards(p.extraRounds[0]).length, 5);
  assert.deepEqual(fieldAt(p, 1).prices, [200, 400, 600]);
  const json = JSON.stringify(p);
  assert.doesNotMatch(json, /old question|old answer|old solution|old image/);
  assert.ok(valid(JSON.parse(json)));
  p.extraRounds[0][1].cards[1] = original.extraRounds[0][1].cards[1];
  assert.deepEqual(p, original);
});
test("gaps are never playable and never block the next round or game results", () => {
  const p = pack();
  removeQuestion(p, 0, 0, 1);
  removeQuestion(p, 1, 1, 2);
  let g = start(p, ["A", "B"]);
  for (const gap of [1, 5]) {
    const f = screen(g, 0);
    assert.deepEqual(f.omitted, [gap]);
    assert.deepEqual(f.used, []);
    assert.equal(f.size, 5);
    assert.equal(act(g, "open", gap), g);
    for (let id = 0; id < 6; id++) {
      if (id === gap) continue;
      g = act(g, "open", id);
      assert.equal(screen(g, 0).price, p.prices[id % 3] * (gap === 1 ? 1 : 2));
      g = act(g, "close");
    }
    if (gap === 1) {
      assert.equal(screen(g, 0).mode, "break");
      g = act(g, "nextRound");
    } else assert.equal(screen(g, 0).mode, "final");
  }
});
test("a missing question is distinct from an incomplete cell and a round must be playable", () => {
  const p = pack();
  p.topics[0].cards[0] = blank();
  assert.equal(valid(p), false);
  removeQuestion(p, 0, 0, 0);
  assert.ok(valid(p));
  p.topics[0].cards[0].a = "stale answer";
  assert.equal(valid(p), false);
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++) removeQuestion(p, 0, row, col);
  assert.equal(valid(p), false);
  p.topics[1].cards[2] = demo.topics[1].cards[2];
  assert.ok(valid(p));
});
