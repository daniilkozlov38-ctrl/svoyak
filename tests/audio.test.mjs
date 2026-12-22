import test from "node:test";
import assert from "node:assert/strict";
import { demo } from "../src/demo.ts";
import { screen, step, valid, start } from "../src/game.ts";
import { complete, removeQuestion } from "../src/drafts.ts";
import { exportZip, importZip } from "../src/archive.ts";
import { clipType, validMetadata, MAX_CLIP } from "../src/media.ts";

function pack() {
  const p = structuredClone(demo);
  p.auto = true;
  p.topics[0].cards[0] = {
    q: "",
    a: "Скрытый ответ",
    s: "",
    audio: new Blob(["song-data"], { type: "audio/mpeg" }),
  };
  return p;
}
const open = (p) => step(start(p, ["А", "Б"]), { type: "open", id: 0 }, 0);
const play = (g, command, position, now) =>
  step(g, { type: "video", id: g.round.playback.id, command, position }, now);

test("audio-only prompts need an answer, and deleting the card drops its media", () => {
  const p = pack(),
    c = p.topics[0].cards[0];
  assert.ok(valid(p) && complete(c));
  c.a = "";
  assert.ok(!valid(p) && !complete(c));
  c.a = "Ответ";
  c.video = new Blob(["x"], { type: "video/mp4" });
  assert.ok(!valid(p));
  delete c.video;
  for (const a of [
    "audio/1.mp3",
    new Blob([], { type: "audio/mpeg" }),
    new Blob(["x"], { type: "video/mp4" }),
  ]) {
    assert.ok(
      !valid({
        ...p,
        topics: [
          {
            name: "Тема",
            cards: [{ ...c, audio: a }, ...p.topics[0].cards.slice(1)],
          },
        ],
      }),
    );
  }
  removeQuestion(p, 0, 0, 0);
  assert.equal(p.topics[0].cards[0].audio, undefined);
  assert.ok(valid(p));
});

test("archive round-trip preserves mixed audio and video across rounds", async () => {
  const p = pack();
  for (const [i, [ext, type]] of Object.entries({
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
  }).entries()) {
    assert.equal(clipType("audio", "Title." + ext.toUpperCase()), type);
    assert.ok(validMetadata({ type, size: MAX_CLIP }));
    assert.ok(!validMetadata({ type, size: MAX_CLIP + 1 }));
    p.topics[0].cards[i].audio = new Blob([ext], { type });
  }
  assert.equal(clipType("audio", "song.mp4"), undefined);
  assert.ok(!validMetadata({ type: "text/html", size: 5 }));
  p.extraRounds = [structuredClone(demo.topics)];
  p.extraRounds[0][0].cards[0].video = new Blob(["movie"], {
    type: "video/webm",
  });
  const roundTrip = await importZip(await exportZip(p));
  for (let i = 0; i < 4; i++) {
    const a = p.topics[0].cards[i].audio,
      b = roundTrip.topics[0].cards[i].audio;
    assert.equal(a.type, b.type);
    assert.deepEqual(await a.bytes(), await b.bytes());
  }
  assert.equal(
    await roundTrip.extraRounds[0][0].cards[0].video.text(),
    "movie",
  );
});

test("audio playback keeps bytes and answer private, autoplay starts once, pause and repeat retain clock", () => {
  const g = open(pack()),
    frame = screen(g, 0);
  assert.equal(frame.video.type, "audio/mpeg");
  assert.doesNotMatch(JSON.stringify(frame), /song-data|Скрытый ответ/);
  assert.equal(g.round.deadline, null);
  const paused = play(play(g, "play", 0, 100), "pause", 2, 2100);
  assert.equal(screen(paused, 8000).video.position, 2);
  const ended = play(play(paused, "play", 2, 9000), "ended", 5, 12000);
  assert.equal(ended.round.deadline, 72000);
  const replay = play(ended, "play", 0, 14000);
  assert.equal(play(replay, "ended", 5, 19000).round.deadline, 72000);
  assert.equal(
    screen(step(replay, { type: "answer" }, 15000), 15000).video,
    undefined,
  );
  assert.equal(
    play(open({ ...pack(), auto: false }), "ended", 5, 7000).round.deadline,
    null,
  );
});

test("a secret audio question is revealed after the pass and grants the full response time", () => {
  const p = pack();
  p.topics[0].cards[0].secret = true;
  const g = open(p);
  assert.doesNotMatch(JSON.stringify(screen(g, 0)), /audio|song-data/);
  const passed = step(g, { type: "pass", id: 1 }, 1000);
  assert.equal(screen(passed, 21000).left, 15000);
  const ended = play(play(passed, "play", 0, 2000), "ended", 20, 22000);
  assert.equal(screen(ended, 23000).left, 14000);
  assert.deepEqual(
    step(ended, { type: "right" }, 36999).round.scores,
    [0, 100],
  );
});
