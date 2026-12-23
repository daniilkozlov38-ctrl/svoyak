import {
  allRounds,
  topicsAt,
  validModifier,
  type Pack,
  type Card,
} from "./game.ts";
import { demo, empty, blank } from "./demo.ts";

export type Game = Pack & { localId: string };
export type Draft = {
  id: string;
  pack: Pack;
  roundIndex?: number;
  row: number;
  col: number;
  updated: number;
};

// Keep stable identities even when a game is deleted or two titles match.
function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
}

export function asNewGame(pack: Pack): Game {
  return { ...pack, localId: newId() };
}

export function library(
  items: (Pack & { localId?: string })[] = [demo],
): Game[] {
  return items.map((item, index) => ({
    ...item,
    localId: item.localId ?? "original-" + index,
  }));
}

export function begin(game?: Game): Draft {
  return {
    id: game?.localId ?? newId(),
    pack: game ?? empty(),
    row: 0,
    col: 0,
    updated: 0,
  };
}

export function finish(items: Game[], draft: Draft) {
  const saved = { ...draft.pack, localId: draft.id };
  const index = items.findIndex((game) => game.localId === draft.id);
  if (index < 0) return [...items, saved];
  return items.map((item, i) => (i === index ? saved : item));
}

export function complete(card: Card) {
  if (card.modifier) {
    if (!validModifier(card.modifier, card.secret)) return false;
    if (!card.withQuestion) return true;
  }
  return Boolean(
    (card.q.trim() || card.qi || card.video || card.audio) &&
    (card.a.trim() || card.ai),
  );
}

// These helpers operate on the editor's private copy of the pack.
export function removeQuestion(
  p: Pack,
  index: number,
  row: number,
  col: number,
): Card {
  const empty: Card = { ...blank(), removed: true };
  topicsAt(p, index)[row].cards[col] = empty;
  return empty;
}
export function addRound(p: Pack) {
  (p.extraRounds ??= []).push([{ name: "", cards: p.prices.map(blank) }]);
}
export function removeRound(p: Pack, index: number) {
  if (!p.extraRounds?.length) return;
  if (index === 0) p.topics = p.extraRounds.shift()!;
  else p.extraRounds.splice(index - 1, 1);
}
export function changeColumns(p: Pack, add: boolean) {
  if (add ? p.prices.length >= 8 : p.prices.length <= 1) return;
  if (add) p.prices.push((p.prices.at(-1) || 0) + 100);
  else p.prices.pop();
  for (const topics of allRounds(p)) {
    for (const topic of topics) {
      if (add) topic.cards.push(blank());
      else topic.cards.pop();
    }
  }
}

export function draftTitle({ pack }: Draft) {
  return (
    pack.title.trim() ||
    allRounds(pack)
      .flat()
      .find((t) => t.name.trim())
      ?.name.trim() ||
    "Игра без названия"
  );
}
