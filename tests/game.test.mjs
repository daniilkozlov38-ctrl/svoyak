import test from "node:test";
import assert from "node:assert/strict";
import { start, step, screen, valid, clock } from "../src/game.ts";
import { demo } from "../src/demo.ts";
const startGame = () => start(demo, ["first", "second"]);
const act = (g, type, now = 0, id = 0) => step(g, { type, id }, now);
const open = () => act(startGame(), "open");
test("valid pack, import restrictions and clock", () => {
  assert.ok(valid(demo));
  assert.ok(!valid({ ...demo, duration: 0 }));
  assert.equal(clock(59999), "01:00");
  assert.equal(clock(0), "00:00");
});
test("manual pause, incorrect response and transfer", () => {
  let g = act(open(), "pick", 5000);
  assert.equal(g.round.left, 55000);
  g = act(g, "wrong", 8000);
  assert.equal(g.round.deadline, 63000);
  assert.equal(act(g, "pick", 9000), g);
  g = act(g, "pick", 9000, 1);
  g = act(g, "right", 100000);
  assert.deepEqual(g.round.scores, [-100, 100]);
  assert.equal(g.round.turn, 1);
  const closed = act(g, "close");
  assert.equal(act(closed, "open"), closed);
  assert.deepEqual(act(act(closed, "undo"), "undo").round.scores, [-100, 0]);
});
test("no secrets before reveal, no double award", () => {
  let g = open();
  assert.ok(!JSON.stringify(screen(g, 0)).includes("1/4"));
  assert.ok(!JSON.stringify(screen(startGame(), 0)).includes("Монету"));
  g = act(act(g, "pick"), "right");
  assert.equal(act(g, "right"), g);
  assert.equal(screen(act(g, "answer"), 0).text, "$1/4$");
  assert.equal(screen(act(g, "solution"), 0).text, demo.topics[0].cards[0].s);
});
test("timeout, restart and all teams rejected", () => {
  let g = open();
  assert.equal(act(g, "pick", 60000), g);
  g = act(g, "restart", 61000);
  assert.equal(g.round.deadline, 121000);
  g = act(act(g, "pick", 62000), "wrong", 63000);
  g = act(act(g, "pick", 64000, 1), "wrong", 65000);
  assert.ok(g.round.resolved);
  assert.equal(g.round.deadline, null);
});
test("custom timer, no penalty, manual start and final", () => {
  let g = start({ ...demo, auto: false, penalty: false, duration: 12 }, [
    "A",
    "B",
  ]);
  g = act(g, "open");
  assert.equal(g.round.deadline, null);
  g = act(g, "resume", 5000);
  assert.equal(g.round.deadline, 17000);
  g = act(act(g, "pick", 6000), "wrong", 7000);
  assert.equal(g.round.scores[0], 0);
  g = act(g, "close");
  for (let i = 1; i < 25; i++) g = act(act(g, "open", 0, i), "close");
  assert.equal(screen(g, 0).mode, "final");
});
test("images are revealed independently and secret fields cannot leak from imports", () => {
  const pack = structuredClone(demo);
  const first = pack.topics[0].cards[0];
  first.qi = "data:image/png;base64,QQ==";
  first.ai = "data:image/png;base64,Qg==";
  first.si = "data:image/png;base64,Qw==";
  assert.ok(valid(pack));
  const g = act(start(pack, ["One", "Two"]), "open");
  assert.equal(screen(g, 0).image, first.qi);
  assert.ok(!JSON.stringify(screen(g, 0)).includes(first.ai));
  assert.equal(screen(act(g, "answer"), 0).image, first.ai);
  assert.equal(screen(act(g, "solution"), 0).image, first.si);
  first.qi = "https://invalid.example/a.png";
  assert.equal(valid(pack), false);
});
test("score corrections can be undone without losing remaining time", () => {
  const paused = act(open(), "pause", 22000);
  const edited = step(paused, { type: "edit", id: 1, score: -128 }, 23000);
  assert.equal(edited.round.scores[1], -128);
  const undo = act(edited, "undo", 88000);
  assert.equal(undo.round.scores[1], 0);
  assert.equal(undo.round.left, 38000);
  assert.equal(act(undo, "resume", 88000).round.deadline, 126000);
});
