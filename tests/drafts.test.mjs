import test from "node:test";
import assert from "node:assert/strict";
import {
  asNewGame,
  begin,
  complete,
  draftTitle,
  finish,
  library,
} from "../src/drafts.ts";
import { demo } from "../src/demo.ts";

test("independent unnamed drafts accept incomplete tasks and images", () => {
  const a = begin(),
    b = begin();
  assert.notEqual(a.id, b.id);
  assert.equal(draftTitle(a), "Игра без названия");
  a.pack.topics[0].name = "Счёт";
  assert.equal(draftTitle(a), "Счёт");
  const card = a.pack.topics[0].cards[0];
  card.q = "Вопрос";
  card.a = "  ";
  assert.equal(complete(card), false);
  card.ai = "data:image/png;base64,QQ==";
  assert.equal(complete(card), true);
  assert.equal(b.pack.topics[0].cards[0].q, "");
});

test("resuming an edit after deleting an earlier same-title game replaces only its source", () => {
  const games = library([demo, demo, demo]);
  const draft = structuredClone(begin(games[1]));
  draft.pack.title = "Изменённая версия";
  assert.equal(games[1].title, demo.title);
  const remaining = library(games.slice(1));
  assert.deepEqual(
    finish(remaining, draft).map((p) => p.title),
    [draft.pack.title, demo.title],
  );
  assert.equal(library()[0].localId, library()[0].localId);
});

test("deleted source is restored as a new game without overwriting an import or copy", () => {
  const [game] = library();
  const draft = begin(game);
  const other = asNewGame(game);
  assert.notEqual(other.localId, game.localId);
  assert.deepEqual(finish([other], draft), [other, game]);
  assert.deepEqual(finish([game], draft), [game]);
});
