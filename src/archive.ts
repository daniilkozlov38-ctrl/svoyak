import {
  BlobReader,
  BlobWriter,
  ZipReader,
  ZipWriter,
  TextReader,
  TextWriter,
} from "@zip.js/zip.js";
import { MAX_VIDEO, allRounds, valid, type Pack, validVideo } from "./game.ts";

// Store videos as raw files so the browser can stream the archive without Base64.
export async function exportZip(pack: Pack) {
  const zip = new ZipWriter(new BlobWriter("application/zip"), {
    level: 0,
    useWebWorkers: false,
  });
  const files = new Map<string, Blob>();
  const json = JSON.stringify(pack, (key, value) => {
    if (key !== "video" || !validVideo(value)) return value;
    const path =
      "video/" +
      (files.size + 1) +
      (value.type === "video/mp4" ? ".mp4" : ".webm");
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
          if (card.video === undefined) continue;
          const path: unknown = card.video;
          if (
            typeof path !== "string" ||
            !/^video\/[1-9]\d*\.(mp4|webm)$/.test(path)
          )
            throw Error("Invalid video reference");
          const entry = files.get(path);
          if (
            !entry ||
            entry.directory ||
            !entry.uncompressedSize ||
            entry.uncompressedSize > MAX_VIDEO
          )
            throw Error("Missing video");
          card.video = await entry.getData(
            new BlobWriter(path.endsWith(".mp4") ? "video/mp4" : "video/webm"),
          );
          files.delete(path);
        }
    if (files.size || !valid(pack)) throw Error("Invalid game");
    return pack;
  } finally {
    await zip.close();
  }
}
