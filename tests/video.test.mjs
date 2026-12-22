import test from "node:test";
import assert from "node:assert/strict";
import { start, step, screen, valid } from "../src/game.ts";
import { demo } from "../src/demo.ts";
import { complete } from "../src/drafts.ts";
import { exportZip, importZip } from "../src/archive.ts";

function pack(secret = false) {
  const p = structuredClone(demo);
  p.auto = true;
  p.topics[0].cards[0] = {
    q: "",
    a: "Тайный ответ",
    s: "",
    secret,
    video: new Blob(["sample-video-data"], { type: "video/webm" }),
  };
  return p;
}
const open = (p) => step(start(p, ["А", "Б"]), { type: "open", id: 0 }, 100);
const video = (g, command, position, now) =>
  step(g, { type: "video", command, id: g.round.playback.id, position }, now);

test("video can replace the prompt, while a non-video or a missing answer cannot", () => {
  const p = pack(),
    c = p.topics[0].cards[0];
  assert.ok(valid(p) && complete(c));
  assert.equal(valid(JSON.parse(JSON.stringify(p))), false);
  c.a = "";
  assert.ok(!valid(p) && !complete(c));
  c.a = "Ответ";
  for (const v of [
    "https://example.com/film.mp4",
    {},
    new Blob([], { type: "video/mp4" }),
    new Blob(["x"], { type: "text/html" }),
  ]) {
    c.video = v;
    assert.ok(!valid(p));
  }
});

test("video waits for playback, reveals no bytes and starts the clock once", () => {
  const g = open(pack());
  assert.equal(screen(g, 10000).left, 60000);
  assert.equal(g.round.deadline, null);
  assert.doesNotMatch(
    JSON.stringify(screen(g, 100)),
    /sample-video|Тайный ответ/,
  );
  assert.equal(
    step(g, { type: "video", command: "play", id: "stale", position: 0 }, 120),
    g,
  );
  const playing = video(g, "play", 0, 200);
  assert.equal(screen(playing, 2700).video.position, 2.5);
  const pause = video(playing, "pause", 3, 3200);
  assert.equal(screen(pause, 10000).video.position, 3);
  assert.equal(pause.undo.length, g.undo.length);
  const ended = video(video(pause, "play", 3, 10000), "ended", 5, 12000);
  assert.equal(ended.round.deadline, 72000);
  assert.equal(screen(ended, 13000).left, 59000);
  assert.equal(
    video(video(ended, "play", 0, 14000), "ended", 5, 19000).round.deadline,
    72000,
  );
  assert.equal(
    screen(step(ended, { type: "answer" }, 20000), 20000).video,
    undefined,
  );
  const manual = step(g, { type: "restart" }, 500);
  assert.equal(video(manual, "ended", 5, 6000).round.deadline, 60500);
  assert.equal(
    video(open({ ...pack(), auto: false }), "ended", 5, 6000).round.deadline,
    null,
  );
});

test("secret video is hidden until passed, then gives the recipient 15 seconds after viewing", () => {
  const g = open(pack(true));
  assert.ok(!("video" in screen(g, 100)));
  const passed = step(g, { type: "pass", id: 1 }, 200);
  assert.equal(screen(passed, 21000).left, 15000);
  assert.ok(screen(passed, 21000).video.id);
  const ended = video(video(passed, "play", 0, 300), "ended", 21, 21300);
  assert.equal(screen(ended, 22300).left, 14000);
  assert.deepEqual(
    step(ended, { type: "right" }, 36000).round.scores,
    [0, 100],
  );
});

test("ZIP preserves separate videos in different rounds and rejects an invalid archive", async () => {
  const p = pack();
  p.extraRounds = [structuredClone(p.topics)];
  p.extraRounds[0][0].cards[0].video = new Blob(["second"], {
    type: "video/mp4",
  });
  const zip = await exportZip(p);
  const restored = await importZip(zip);
  assert.ok(valid(restored));
  assert.equal(
    await restored.topics[0].cards[0].video.text(),
    "sample-video-data",
  );
  const second = restored.extraRounds[0][0].cards[0].video;
  assert.equal(second.type, "video/mp4");
  assert.equal(await second.text(), "second");
  await assert.rejects(importZip(zip.slice(0, 20)));
});
