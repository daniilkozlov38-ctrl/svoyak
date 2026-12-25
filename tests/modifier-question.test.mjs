import test from "node:test";
import assert from "node:assert/strict";
import { demo, blank } from "../src/demo.ts";
import { start, step, screen, valid } from "../src/game.ts";
import { complete, removeQuestion } from "../src/drafts.ts";
import { importZip, exportZip } from "../src/archive.ts";
const teams = ["Первая", "Вторая"];
const flip = { kind: "flip" };
const combo = {
  q: "Условие",
  a: "Ответ",
  s: "Решение",
  modifier: flip,
  withQuestion: true,
};
const pack = (card) => ({
  ...demo,
  topics: [{ name: "Тема", cards: [card] }],
  prices: [100],
});
const act = (g, type, now = 0, id = 0) => step(g, { type, id }, now);
const edit = (g, scores, now = 0) =>
  step(g, { type: "editScores", scores }, now);
const open = (card = combo, scores = [350, -200]) =>
  act(edit(start(pack(card), teams), scores), "open");

test("flip changes the picker’s total once, includes zero, and supports undo", () => {
  for (const [score, next] of [
    [350, -350],
    [-200, 200],
    [0, 0],
  ]) {
    const g = open({ ...blank(), modifier: flip }, [score, 480]);
    assert.equal(screen(g, 0).title, "Плюс на минус");
    const result = act(g, "apply");
    assert.deepEqual(result.round.scores, [next, 480]);
    if (!score) assert.match(screen(result, 0).outcome, /0 → 0/);
    assert.equal(act(result, "apply"), result);
    assert.deepEqual(act(result, "undo").round.scores, [score, 480]);
    assert.equal(screen(act(result, "close"), 100).mode, "final");
  }
});

test("old cards with hidden prompts stay modifier-only, new cards require a complete question", () => {
  const old = { ...combo };
  delete old.withQuestion;
  assert.ok(valid(pack(old)) && complete(old));
  const done = act(open(old), "apply");
  assert.equal(act(done, "showQuestion"), done);
  for (const c of [
    { ...combo, a: "" },
    { ...combo, q: "" },
    { ...combo, modifier: { kind: "loss", points: 0 } },
  ]) {
    assert.ok(!valid(pack(c)) && !complete(c));
  }
  assert.equal(valid(pack({ ...combo, modifier: undefined })), false);
  const p = JSON.parse(JSON.stringify(pack(combo)));
  assert.ok(valid(p) && complete(p.topics[0].cards[0]));
  assert.deepEqual(removeQuestion(p, 0, 0, 0), { ...blank(), removed: true });
});

test("modifier → result → question is ordered and undoable, with one used cell and independent scoring", () => {
  for (const [modifier, action, expected] of [
    [flip, "apply", [-350, -200]],
    [{ kind: "gift", points: 700 }, "apply", [1350, 500]],
    [{ kind: "gift", points: 700 }, "decline", [-650, -200]],
    [{ kind: "loss", points: 100 }, "apply", [350, -300]],
    [{ kind: "custom", text: "Правило", points: 0 }, "apply", [350, -200]],
  ]) {
    const g = open({ ...combo, modifier });
    for (const action of ["answer", "close", "pick", "showQuestion"])
      assert.equal(act(g, action), g);
    const done = act(g, action, 100, 1);
    assert.deepEqual(done.round.scores, expected);
    for (const state of [g, done]) {
      assert.doesNotMatch(
        JSON.stringify(screen(state, 100000)),
        /Условие|Решение/,
      );
      assert.equal(state.round.deadline, null);
    }
    for (const action of ["answer", "close", "apply", "decline", "pick"])
      assert.equal(act(done, action), done);
    const q = act(structuredClone(done), "showQuestion", 50000);
    assert.equal(screen(q, 50000).text, "Условие");
    assert.equal(q.round.deadline, 110000);
    assert.deepEqual(screen(act(q, "undo", 50100), 50100), screen(done, 50100));
    assert.equal(act(q, "apply", 50100), q);
    assert.equal(act(q, "showQuestion", 50100), q);
    const won = act(act(q, "pick", 53000, 1), "right", 55000);
    assert.deepEqual(won.round.scores, [expected[0], expected[1] + 100]);
    assert.equal(screen(won, 55000).solution.text, "Решение");
    assert.deepEqual(act(won, "close", 56000).round.used, [0]);
  }
});

test("one secret pass designates the modifier recipient and the first team to answer", () => {
  for (const [modifier, expected] of [
    [flip, [350, 200]],
    [{ kind: "swap" }, [-200, 350]],
  ]) {
    const g = open({ ...combo, modifier, secret: true });
    assert.equal(screen(g, 0).passing, true);
    assert.equal(act(g, "apply"), g);
    const done = act(act(g, "pass", 2000, 1), "apply", 3000);
    assert.deepEqual(done.round.scores, expected);
    assert.equal(done.round.replyUntil, undefined);
    const q = act(done, "showQuestion", 45000);
    assert.equal(screen(q, 45000).responding, teams[1]);
    assert.equal(q.round.replyUntil, 105000);
    assert.equal(act(q, "pass", 47000), q);
    const failed = act(q, "timeout", 105000);
    assert.deepEqual(failed.round.scores, [expected[0], expected[1] - 100]);
    assert.equal(screen(failed, 105000).text, combo.q);
    const picked = act(failed, "pick", 106000, 0);
    const won = act(picked, "right", 107000);
    assert.deepEqual(won.round.scores, [expected[0] + 100, expected[1] - 100]);
    assert.equal(screen(won, 107000).text, combo.a);
    assert.deepEqual(act(failed, "undo", 106000).round.scores, expected);
  }
});

test("media waits until the question, including a ZIP round-trip, and manual timers stay manual", async () => {
  const p = pack({
    ...combo,
    q: "",
    secret: true,
    audio: new Blob(["song"], { type: "audio/mpeg" }),
  });
  const imported = await importZip(await exportZip(p));
  const done = act(
    act(act(start(imported, teams), "open"), "pass", 0, 1),
    "apply",
  );
  assert.equal(done.round.playback, undefined);
  const q = act(done, "showQuestion", 200);
  const frame = screen(q, 5000);
  assert.equal(frame.video.type, "audio/mpeg");
  assert.equal(frame.left, 60000);
  assert.equal(frame.running, false);
  const ended = step(
    q,
    { type: "video", id: frame.video.id, command: "ended", position: 5 },
    6000,
  );
  assert.equal(ended.round.replyUntil, 66000);
  const manual = start({ ...pack(combo), auto: false }, teams);
  assert.equal(
    act(act(act(manual, "open"), "apply"), "showQuestion").round.deadline,
    null,
  );
});

test("batch corrections preserve the result, turn, undo history, round breaks and final ranking", () => {
  const done = act(open(), "apply");
  const adjusted = edit(done, [20, 10]);
  assert.deepEqual(adjusted.round.scores, [20, 10]);
  assert.match(screen(adjusted, 0).outcome, /Счёт исправлен/);
  const won = act(
    act(act(adjusted, "showQuestion"), "pick", 100, 1),
    "right",
    300,
  );
  const fixed = edit(won, [-300, 0], 500);
  assert.deepEqual(screen(fixed, 500), screen(won, 500));
  assert.equal(fixed.round.turn, 1);
  assert.deepEqual(act(fixed, "undo", 1000).round.scores, [20, 110]);
  const final = act(fixed, "close", 700);
  assert.deepEqual(screen(edit(final, [10, 20]), 800).scores, [10, 20]);
  assert.deepEqual(
    screen(act(edit(final, [10, 20]), "undo"), 900).scores,
    [-300, 0],
  );
  const endRound = act(
    { ...fixed, pack: { ...fixed.pack, extraRounds: [fixed.pack.topics] } },
    "close",
    700,
  );
  const next = act(edit(endRound, [40, -10]), "nextRound");
  assert.deepEqual(next.round.scores, [40, -10]);
  assert.equal(next.round.afterModifier, undefined);
  for (const invalid of [
    [1],
    [-300, 0],
    [1, 1.5],
    [1, NaN],
    [1, Number.MAX_SAFE_INTEGER + 1],
  ])
    assert.equal(edit(fixed, invalid), fixed);
});
