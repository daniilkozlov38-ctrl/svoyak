import { validModifier, type Pack, type Card } from "./game.ts";
import { demo, empty } from "./demo.ts";

export type Game = Pack & { localId: string };
export type Draft = {
  id: string;
  pack: Pack;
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
  if (card.modifier) return validModifier(card.modifier, card.secret);
  return Boolean((card.q.trim() || card.qi) && (card.a.trim() || card.ai));
}

export function draftTitle({ pack }: Draft) {
  return (
    pack.title.trim() ||
    pack.topics.find((t) => t.name.trim())?.name.trim() ||
    "Игра без названия"
  );
}
