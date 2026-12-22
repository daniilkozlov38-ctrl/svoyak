import {
  BlobReader,
  BlobWriter,
  ZipReader,
  ZipWriter,
  TextReader,
  TextWriter,
} from "@zip.js/zip.js";
import { allRounds, valid, type Pack } from "./game.ts";
import { MAX_CLIP, validClip, clipType, clipExtension } from "./media.ts";

// Store clips as raw files so the browser can stream the archive without Base64.
export async function exportZip(pack: Pack) {
  const zip = new ZipWriter(new BlobWriter("application/zip"), {
    level: 0,
    useWebWorkers: false,
  });
  const files = new Map<string, Blob>();
  const json = JSON.stringify(pack, (key, value) => {
    if ((key !== "video" && key !== "audio") || value === undefined)
      return value;
    if (!validClip(key, value)) throw Error("Invalid clip");
    const path = key + "/" + (files.size + 1) + "." + clipExtension(value.type);
    files.set(path, value);
    return path;
  });
  await zip.add("game.json", new TextReader(json));
  for (const [path, blob] of files) await zip.add(path, new BlobReader(blob));
  return zip.close();
}

export async function importZip(file: Blob): Promise<Pack> {
  const zip = new ZipReader(new BlobReader(file), {
    useWebWorkers: false,
    checkSignature: true,
  });
  try {
    const entries = await zip.getEntries();
    const files = new Map(entries.map((e) => [e.filename, e]));
    const meta = files.get("game.json");
    // Only the stored entries produced above are needed. Never extract paths to disk.
    if (
      !meta ||
      meta.directory ||
      meta.uncompressedSize > 128 * 1024 * 1024 ||
      files.size !== entries.length ||
      entries.some(
        (e) =>
          e.encrypted ||
          e.compressionMethod !== 0 ||
          e.uncompressedSize !== e.compressedSize,
      )
    )
      throw Error("Invalid archive");
    const pack: Pack = JSON.parse(await meta.getData(new TextWriter()));
    files.delete("game.json");
    for (const topics of allRounds(pack))
      for (const topic of topics)
        for (const card of topic.cards) {
          if (card.audio !== undefined && card.video !== undefined)
            throw Error("Multiple clips on one card");
          const kind = card.audio !== undefined ? "audio" : "video";
          const path: unknown = card[kind];
          if (path === undefined) continue;
          if (
            typeof path !== "string" ||
            !path.startsWith(kind + "/") ||
            !/^(audio|video)\/[1-9]\d*\.[a-z0-9]+$/.test(path)
          )
            throw Error("Invalid media reference");
          const mime = clipType(kind, path),
            entry = files.get(path);
          if (
            !mime ||
            !entry ||
            entry.directory ||
            !entry.uncompressedSize ||
            entry.uncompressedSize > MAX_CLIP
          )
            throw Error("Invalid media entry");
          card[kind] = await entry.getData(new BlobWriter(mime));
          files.delete(path);
        }
    if (files.size || !valid(pack)) throw Error("Invalid game");
    return pack;
  } finally {
    await zip.close();
  }
}
