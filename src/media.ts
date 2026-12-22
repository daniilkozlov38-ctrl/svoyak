// The same list is used by the editor, pack validation, ZIP and both transports.
export const MAX_CLIP = 100 * 1024 * 1024;
export const formats = {
  audio: {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
  },
  video: { mp4: "video/mp4", webm: "video/webm" },
};
export type Kind = keyof typeof formats;
export function clipExtension(type: string) {
  return Object.entries({ ...formats.audio, ...formats.video }).find(
    ([, mime]) => mime === type,
  )?.[0];
}
export function clipType(kind: Kind, filename: string) {
  const ext = filename.split(".").pop()?.toLowerCase();
  return Object.entries(formats[kind]).find(([suffix]) => suffix === ext)?.[1];
}
export function validClip(kind: Kind, v: unknown): v is Blob {
  return (
    v instanceof Blob &&
    v.size > 0 &&
    v.size <= MAX_CLIP &&
    Object.values(formats[kind]).includes(v.type)
  );
}
export function validMetadata(m: { size: number; type: string }) {
  return (
    Number.isSafeInteger(m.size) &&
    m.size > 0 &&
    m.size <= MAX_CLIP &&
    !!clipExtension(m.type)
  );
}
