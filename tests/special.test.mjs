import test from "node:test";
import assert from "node:assert/strict";
import { start, step, screen, valid } from "../src/game.ts";
import { blank, demo } from "../src/demo.ts";
import { complete } from "../src/drafts.ts";

const teams = ["Красные", "Синие", "Зелёные"];
const question = { q: "Условие", a: "Ответ", s: "Решение", secret: true };
const mod = (modifier, secret = false) => ({ ...blank(), modifier, secret });
const pack = (card) => ({
  ...demo,
  prices: [200, 400],
  topics: [{ name: "Тема", cards: [card, demo.topics[0].cards[0]] }],
});
const act = (g, type, id, now = 100) => step(g, { type, id }, now);
const open = (card) => act(start(pack(card), teams), "open", 0);

test("secret hides the content and requires a different team before the 15 second clock starts", () => {
  const wait = open(question);
  assert.equal(wait.round.deadline, null);
  assert.equal(screen(wait, 90000).passing, true);
  assert.doesNotMatch(
    JSON.stringify(screen(wait, 90000)),
    /Условие|Ответ|Решение/,
  );
  for (const id of [0, 3, -1, 1.5]) assert.equal(act(wait, "pass", id), wait);
  for (const action of [
    "answer",
    "solution",
    "close",
    "pick",
    "right",
    "restart",
  ])
    assert.equal(act(wait, action, 1), wait);
  const handed = act(wait, "pass", 1, 90000);
  assert.equal(screen(handed, 90000).responding, teams[1]);
  assert.equal(screen(handed, 90000).left, 15000);
  assert.equal(screen(handed, 90000).text, question.q);
  for (const action of ["pass", "pick", "cancel", "answer", "close"])
    assert.equal(act(handed, action, 2, 91000), handed);
  const won = act(handed, "right", 1, 104999);
  assert.deepEqual(won.round.scores, [0, 200, 0]);
  assert.equal(won.round.turn, 1);
  assert.equal(screen(act(won, "answer"), 0).text, "Ответ");
});
test("secret timeout or wrong answer ends the attempt, undo gives a fresh attempt", () => {
  const g = act(open(question), "pass", 2);
  for (const a of ["timeout", "wrong", "right"]) {
    const fail = act(g, a, 2, a === "wrong" ? 500 : 15100);
    assert.deepEqual(fail.round.scores, [0, 0, -200]);
    assert.ok(fail.round.resolved);
    assert.equal(act(fail, "pick", 0), fail);
    assert.equal(fail.round.deadline, null);
    const undo = act(fail, "undo", 2, 20000);
    assert.equal(screen(undo, 20000).left, a === "wrong" ? 14600 : 15000);
    assert.deepEqual(act(undo, "right", 2, 21000).round.scores, [0, 0, 200]);
  }
});
test("a secret swap is indistinguishable from a secret question until passed, then applies once", () => {
  const card = mod({ kind: "swap" }, true);
  const withScore = step(start(pack(card), teams), {
    type: "edit",
    id: 2,
    score: -500,
  });
  const hidden = act(withScore, "open", 0);
  assert.deepEqual(screen(hidden, 100), screen(open(question), 100));
  assert.equal(act(hidden, "apply"), hidden);
  const ready = structuredClone(act(hidden, "pass", 2));
  assert.match(screen(ready, 100).text, /Обменяйтесь/);
  assert.equal(ready.round.replyUntil, undefined);
  const swapped = act(ready, "apply");
  assert.deepEqual(swapped.round.scores, [-500, 0, 0]);
  assert.equal(act(swapped, "apply"), swapped);
  assert.deepEqual(act(swapped, "undo").round.scores, [0, 0, -500]);
  const next = act(act(swapped, "close"), "open", 1);
  assert.equal(next.round.recipient, undefined);
  assert.equal(next.round.outcome, undefined);
  assert.equal(screen(next, 100).left, 60000);
});
test("gift is optional and cannot go to the deciding team, loss can affect anyone", () => {
  const g = open(mod({ kind: "gift", points: 1000 }));
  assert.equal(act(g, "apply", 0), g);
  assert.equal(act(g, "apply", 3), g);
  assert.equal(act(g, "pick", 1), g);
  assert.equal(g.round.deadline, null);
  const skip = act(g, "decline");
  assert.ok(skip.round.resolved);
  assert.deepEqual(skip.round.scores, [-1000, 0, 0]);
  assert.doesNotMatch(screen(g, 100).text, /штраф/);
  const given = act(g, "apply", 2);
  assert.deepEqual(given.round.scores, [1000, 0, 1000]);
  for (const done of [skip, given]) {
    const slide = screen(done, 100);
    assert.equal(slide.title, "Результат выбора");
    assert.match(
      slide.text,
      /Если ты подарил.*1000 баллов.*Если ты зажал.*штраф в 1000 баллов/,
    );
    assert.equal(act(done, "decline"), done);
    assert.equal(act(done, "apply", 1), done);
    assert.deepEqual(screen(act(done, "undo"), 100), screen(g, 100));
    assert.deepEqual(act(done, "undo").round.scores, [0, 0, 0]);
  }
  const passed = act(open(mod({ kind: "gift", points: 350 }, true)), "pass", 2);
  assert.deepEqual(act(passed, "apply", 1).round.scores, [0, 350, 1000]);
  assert.deepEqual(act(passed, "decline").round.scores, [0, 0, -1000]);
  const loss = open(mod({ kind: "loss", points: 1000 }));
  assert.equal(act(loss, "decline"), loss);
  assert.deepEqual(act(loss, "apply", 0).round.scores, [-1000, 0, 0]);
});
test("custom effects support signed changes or no score, secrets never expose hidden card fields", () => {
  for (const points of [-50, 0, 350]) {
    const card = mod(
      { kind: "custom", text: "Правило", points, unused: "Скрыто" },
      true,
    );
    const g = open(card);
    assert.doesNotMatch(JSON.stringify(screen(g, 100)), /Правило/);
    const ready = act(g, "pass", 2);
    assert.equal(screen(ready, 100).text, "Правило");
    assert.doesNotMatch(JSON.stringify(screen(ready, 100)), /Скрыто/);
    const applied = act(ready, "apply", points ? 1 : undefined);
    assert.ok(applied.round.resolved);
    assert.deepEqual(applied.round.scores, [0, points, 0]);
  }
});
test("ordinary packs and exported modifiers validate, malformed effects do not", () => {
  assert.ok(valid(demo));
  for (const card of [
    question,
    mod({ kind: "swap" }, true),
    mod({ kind: "flip" }),
    mod({ kind: "flip" }, true),
    mod({ kind: "loss", points: 1000 }),
    mod({ kind: "custom", text: "Задание", points: 0 }),
  ]) {
    assert.ok(valid(JSON.parse(JSON.stringify(pack(card)))));
    assert.ok(complete(card));
  }
  for (const card of [
    mod({ kind: "unknown" }),
    mod(null),
    mod({ kind: "swap" }),
    mod({ kind: "gift", points: -1 }),
    mod({ kind: "loss", points: 0 }),
    mod({ kind: "custom", text: " ", points: 5 }),
    mod({ kind: "custom", text: "Тест", points: 0.1 }),
    { ...question, secret: 1 },
  ]) {
    assert.equal(valid(pack(card)), false);
  }
});
