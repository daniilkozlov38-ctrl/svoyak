import test from "node:test";
import assert from "node:assert/strict";
import {
  start,
  step,
  screen,
  fieldAt,
  valid,
  roundCount,
  allRounds,
} from "../src/game.ts";
import {
  addRound,
  removeRound,
  changeColumns,
  begin,
  finish,
} from "../src/drafts.ts";
import { demo, blank } from "../src/demo.ts";

const teams = ["A", "B"];
const act = (g, type, now = 0, id = 0) => step(g, { type, id }, now);
const topic = (n) => ({
  name: "Topic " + n,
  cards: [{ q: "Q" + n, a: "A" + n, s: "S" + n }],
});
const build = () => ({
  ...demo,
  prices: [100],
  topics: [topic(1)],
  extraRounds: [[topic(2)], [topic(3)]],
});
const advance = (g) => act(act(act(g, "open"), "close"), "nextRound");

test("one field still works in old packs and resumed sessions", () => {
  const pack = build();
  delete pack.extraRounds;
  assert.ok(valid(pack));
  const g = start(pack, teams);
  delete g.round.index;
  assert.equal(screen(g, 0).label, "");
  assert.equal(act(act(g, "open"), "close").round.final, true);
});

test("each new field has independent topics and uses first round prices times its number", () => {
  const draft = begin(),
    p = draft.pack;
  for (let i = 1; i < 5; i++) addRound(p);
  assert.equal(roundCount(p), 5);
  for (let i = 0; i < 5; i++) {
    const field = fieldAt(p, i);
    assert.deepEqual(
      field.prices,
      [100, 200, 300, 400, 500].map((v) => v * (i + 1)),
    );
    assert.equal(field.topics[0].cards[0].q, "");
    field.topics[0].cards[0].q = "Q" + i;
  }
  changeColumns(p, true);
  assert.ok(allRounds(p).every((rows) => rows[0].cards.length === 6));
  changeColumns(p, false);
  removeRound(p, 1);
  removeRound(p, 0);
  assert.equal(fieldAt(p, 0).topics[0].cards[0].q, "Q2");
  assert.equal(fieldAt(p, 1).topics[0].cards[0].q, "Q3");
  assert.equal(fieldAt(p, 1).prices[4], 1000);
  const [saved] = finish([], structuredClone(draft));
  assert.equal(roundCount(saved), 3);
});

test("all fields validate on import, including row lengths and incomplete cards", () => {
  assert.ok(valid(JSON.parse(JSON.stringify(build()))));
  for (const bad of [
    null,
    {},
    [null],
    [[]],
    [[{ name: "Q", cards: [] }]],
    [[{ name: "Q", cards: [blank()] }]],
  ])
    assert.equal(valid({ ...build(), extraRounds: bad }), false);
});

test("scores, turn and code continue, used cells reset and future data stays hidden", () => {
  let g = start(build(), teams);
  const code = g.code;
  for (let n = 1; n <= 3; n++) {
    const grid = screen(g, 0);
    assert.deepEqual(grid.topics, ["Topic " + n]);
    assert.deepEqual(grid.prices, [n * 100]);
    assert.deepEqual(grid.used, []);
    assert.equal(grid.turn, n === 1 ? 0 : 1);
    assert.equal(g.code, code);
    assert.equal(act(g, "nextRound"), g);
    g = act(g, "open");
    assert.equal(screen(g, 0).text, "Q" + n);
    assert.equal(screen(g, 0).price, n * 100);
    assert.equal(act(g, "nextRound"), g);
    g = act(act(g, "pick", 100, 1), "right", 200);
    g = act(g, "close", 300);
    assert.deepEqual(g.round.scores, [0, n * (n + 1) * 50]);
    if (n === 3) break;
    const frame = screen(g, 300);
    assert.equal(frame.mode, "break");
    assert.equal(frame.completed, n);
    assert.doesNotMatch(JSON.stringify(frame), /Topic|Q[123]|A[123]/);
    const next = act(structuredClone(g), "nextRound", 400);
    const back = act(next, "undo", 500);
    assert.deepEqual(screen(back, 500), frame);
    const result = act(back, "undo", 600);
    assert.equal(screen(result, 600).text, "A" + n);
    assert.equal(screen(act(result, "undo", 700), 700).text, "Q" + n);
    g = next;
  }
  assert.equal(screen(g, 0).mode, "final");
  assert.equal(act(g, "nextRound"), g);
});

test("a later round supports multiple topics, fixed modifiers and scaled penalties", () => {
  const p = build();
  p.extraRounds[0].push({
    name: "Bonus",
    cards: [{ ...blank(), modifier: { kind: "gift", points: 700 } }],
  });
  assert.ok(valid(p));
  let g = advance(start(p, teams));
  g = act(act(act(g, "open", 0, 1), "apply", 0, 1), "close");
  assert.equal(screen(g, 0).mode, "grid");
  assert.deepEqual(g.round.scores, [1000, 700]);
  g = act(act(act(g, "open"), "pick"), "wrong", 500);
  assert.deepEqual(g.round.scores, [800, 700]);
  g = act(act(g, "close"), "nextRound");
  g = act(act(act(g, "open"), "pick"), "timeout", 15000);
  assert.deepEqual(g.round.scores, [500, 700]);
});

test("the host can freeze the question and then pause a reply, judge or resume after reload", () => {
  let g = act(start(build(), teams), "open");
  g = act(g, "pause", 5000);
  assert.equal(screen(g, 80000).paused, true);
  assert.equal(screen(g, 80000).left, 55000);
  g = act(g, "resume", 80000);
  g = act(g, "pick", 81000);
  g = act(g, "pause", 85000);
  assert.equal(screen(g, 200000).running, false);
  assert.equal(screen(g, 200000).left, 11000);
  assert.equal(act(g, "timeout", 200000), g);
  assert.deepEqual(act(g, "right", 200000).round.scores, [100, 0]);
  const resumed = act(structuredClone(g), "resume", 200000);
  assert.equal(screen(resumed, 201000).left, 10000);
  const undo = act(resumed, "undo", 202000);
  assert.equal(screen(undo, 300000).paused, true);
  assert.equal(screen(undo, 300000).left, 11000);
  const lost = act(resumed, "timeout", 211000);
  assert.equal(screen(lost, 211000).left, 54000);
  assert.equal(screen(lost, 211000).running, true);
  assert.deepEqual(lost.round.scores, [-100, 0]);
});

test("a secret reply can be paused until judged, but late pause cannot prevent a penalty", () => {
  const p = build();
  p.extraRounds[0][0].cards[0].secret = true;
  const g = act(act(advance(start(p, teams)), "open"), "pass", 0, 1);
  const paused = act(g, "pause", 14999);
  assert.equal(screen(paused, 80000).left, 1);
  assert.deepEqual(act(paused, "right", 80000).round.scores, [0, 200]);
  assert.deepEqual(act(g, "pause", 15000).round.scores, [0, -200]);
});
