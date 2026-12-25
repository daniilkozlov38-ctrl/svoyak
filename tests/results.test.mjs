import test from "node:test";
import assert from "node:assert/strict";
import { start, step, screen } from "../src/game.ts";
import { demo } from "../src/demo.ts";

function open(card = {}, settings = {}) {
  const p = structuredClone(demo);
  p.topics[0].cards[0] = { q: "Задание", a: "Итог", s: "Разбор", ...card };
  return step(
    start({ ...p, ...settings }, ["А", "Б"]),
    { type: "open", id: 0 },
    0,
  );
}
const act = (g, type, now, id = 0) => step(g, { type, id }, now);
function hidden(g, t) {
  const frame = screen(g, t);
  assert.equal(frame.stage, 0);
  assert.equal(frame.text, "Задание");
  assert.doesNotMatch(JSON.stringify(frame), /Итог|Разбор/);
}
function shown(g, t) {
  const frame = screen(g, t);
  assert.equal(frame.text, "Итог");
  assert.equal(frame.solution.text, "Разбор");
  assert.equal(frame.done, true);
  assert.equal(frame.running, false);
  assert.equal(frame.responding, null);
  assert.equal(frame.video, undefined);
}

test("correct ruling reveals answer and solution together and undo restores the responding team", () => {
  const picked = act(open(), "pick", 2000);
  hidden(picked, 2600);
  const right = act(picked, "right", 2800);
  shown(right, 2800);
  shown(structuredClone(right), 90000);
  const undo = act(right, "undo", 10000);
  hidden(undo, 10000);
  assert.equal(undo.round.selected, 0);
  assert.deepEqual(undo.round.scores, [0, 0]);
});
test("main clock expiry reveals automatically even on delayed reconnect and does not add a scoring undo", () => {
  const g = open();
  hidden(g, 59999);
  shown(g, 60000);
  const end = act(g, "timeout", 61000);
  shown(end, 61000);
  assert.equal(end.round.resolved, true);
  assert.equal(end.undo.length, g.undo.length);
  assert.equal(act(end, "timeout", 63000), end);
  hidden(act(end, "restart", 65000), 65001);
  const paused = act(g, "pause", 58000);
  hidden(paused, 99000);
  assert.equal(act(paused, "timeout", 99000), paused);
  shown(act(paused, "resume", 99000), 101000);
});
test("only the final rejected team reveals the result, with or without penalties", () => {
  for (const penalty of [true, false]) {
    for (const type of ["wrong", "timeout"]) {
      const t = type === "wrong" ? 1000 : 15000;
      const first = act(act(open({}, { penalty }), "pick", 0), type, t);
      hidden(first, t);
      const second = act(first, "pick", t + 500, 1);
      const done = act(second, type, t * 2 + 500);
      shown(done, t * 2 + 500);
      const undo = act(done, "undo", 90000);
      hidden(undo, 90000);
      assert.equal(undo.round.selected, 1);
      shown(act(undo, "right", 90001), 90001);
    }
  }
});
test("a secret stays hidden after the recipient misses until a ruling or shared expiry", () => {
  const g = open({ secret: true });
  assert.doesNotMatch(JSON.stringify(screen(g, 80000)), /Итог|Разбор/);
  const passed = act(g, "pass", 80000, 1);
  hidden(passed, 139999);
  shown(act(passed, "right", 139999), 139999);
  for (const [type, t] of [
    ["wrong", 92000],
    ["timeout", 140000],
  ]) {
    const shared = act(passed, type, t);
    hidden(shared, t);
    hidden(shared, t + 59999);
    shown(shared, t + 60000);
    const picked = act(shared, "pick", t + 3000);
    hidden(picked, t + 3000);
    for (const result of ["right", "wrong"])
      shown(act(picked, result, t + 4000), t + 4000);
  }
});
test("secret minute is independent of pack duration, shared timer supports pause and restart without penalties", () => {
  const g = open({ secret: true }, { duration: 25, penalty: false });
  const passed = act(g, "pass", 0, 1);
  assert.equal(screen(passed, 0).duration, 60);
  assert.equal(act(passed, "timeout", 15000), passed);
  const shared = act(structuredClone(passed), "timeout", 70000);
  assert.deepEqual(shared.round.scores, [0, 0]);
  assert.equal(screen(shared, 70000).left, 25000);
  const paused = act(shared, "pause", 75000);
  hidden(paused, 100000);
  const resumed = act(paused, "resume", 100000);
  hidden(resumed, 119999);
  const expired = act(resumed, "timeout", 120000);
  shown(expired, 120000);
  const restarted = act(expired, "restart", 121000);
  hidden(restarted, 121000);
  assert.equal(act(restarted, "pick", 121000, 1), restarted);
});
test("image-only results, blank optional solution and manual reveals", () => {
  const ai = "data:image/png;base64,QQ==",
    si = "data:image/png;base64,Qg==";
  const g = open({ a: "", s: "", ai, si });
  assert.doesNotMatch(JSON.stringify(screen(g, 1)), /QQ==|Qg==/);
  const result = screen(g, 60000);
  assert.equal(result.image, ai);
  assert.deepEqual(result.solution, { text: "", image: si });
  const single = screen(open({ s: "   " }), 60000);
  assert.equal(single.text, "Итог");
  assert.equal(single.solution, undefined);
  assert.equal(screen(act(open(), "answer", 20), 20).solution, undefined);
  assert.equal(screen(act(open(), "solution", 20), 20).text, "Разбор");
});
test("audio and video are taken off the board when the result appears", () => {
  for (const kind of ["audio", "video"]) {
    const g = open({
      [kind]: new Blob(["clip"], {
        type: kind === "audio" ? "audio/mpeg" : "video/webm",
      }),
    });
    hidden(g, 120000);
    const started = act(g, "resume", 120000);
    const expired = act(started, "timeout", 180000);
    shown(expired, 180000);
    const restart = act(expired, "restart", 181000);
    assert.equal(screen(restart, 181000).video.position, 0);
    shown(act(act(started, "pick", 121000), "right", 121500), 121500);
  }
});
