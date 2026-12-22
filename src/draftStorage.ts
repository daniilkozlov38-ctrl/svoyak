import {
  createStore,
  del,
  getMany,
  keys,
  promisifyRequest,
  set,
} from "idb-keyval";
import { finish, library, type Draft, type Game } from "./drafts";

const prefix = "svoyak:draft:";
export const saveDraft = (draft: Draft) => set(prefix + draft.id, draft);
export const removeDraft = (id: string) => del(prefix + id);

export async function readDrafts() {
  const ids = (await keys()).filter(
    (k) => typeof k === "string" && k.startsWith(prefix),
  );
  const rows = await getMany<Draft>(ids);
  return rows
    .filter((d): d is Draft => !!d)
    .sort((a, b) => b.updated - a.updated);
}

// Use the existing idb-keyval store. Both changes commit together, including on quota errors.
const store = createStore("keyval-store", "keyval");
export function commitDraft(draft: Draft): Promise<Game[]> {
  return store("readwrite", async (db) => {
    const current = await promisifyRequest<Game[] | undefined>(db.get("games"));
    const next = finish(library(current), draft);
    db.put(next, "games");
    db.delete(prefix + draft.id);
    await promisifyRequest(db.transaction);
    return next;
  });
}
