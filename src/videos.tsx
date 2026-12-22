import { useEffect, useRef, useState } from "react";
import {
  Music,
  Video,
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { MAX_CLIP, formats, clipExtension, clipType, type Kind } from "./media";
import { clock, type Action, type Round } from "./game";
import { sendClip, receiveClip, type VideoFrame } from "./transfer";

function accept(kind: Kind) {
  return [
    ...Object.keys(formats[kind]).map((k) => "." + k),
    ...Object.values(formats[kind]),
  ].join(",");
}
export async function readClip(file: File, kind: Kind) {
  if (file.size === 0 || file.size > MAX_CLIP)
    throw Error("Выберите непустой файл до 100 МБ.");
  const type = clipType(kind, file.name);
  if (!type)
    throw Error(
      kind === "audio"
        ? "Нужна запись MP3, WAV, M4A или OGG."
        : "Нужен файл MP4 или WebM.",
    );
  const blob = new Blob([await file.arrayBuffer()], { type });
  const el = document.createElement(kind),
    url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((ok, reject) => {
      const fail = () =>
        reject(
          Error(
            kind === "audio"
              ? "Не удалось воспроизвести запись. Проверьте файл или попробуйте MP3."
              : "Браузер не смог открыть видео. Попробуйте MP4 с кодеком H.264 или WebM.",
          ),
        );
      const timer = setTimeout(fail, 15000);
      el.onloadeddata = () => {
        clearTimeout(timer);
        if (
          (!(el instanceof HTMLVideoElement) || el.videoWidth > 0) &&
          Number.isFinite(el.duration) &&
          el.duration > 0
        )
          ok();
        else fail();
      };
      el.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      el.muted = true;
      el.preload = "auto";
      el.src = url;
    });
    return blob;
  } finally {
    el.removeAttribute("src");
    el.load();
    URL.revokeObjectURL(url);
  }
}

function useFileUrl(file?: Blob) {
  const [url, set] = useState<string>();
  useEffect(() => {
    if (!file) {
      set(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    set(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function MediaInput({
  file,
  busy,
  upload,
  remove,
}: {
  file?: Blob;
  busy: boolean;
  upload: (file: File, kind: Kind) => void;
  remove: () => void;
}) {
  const url = useFileUrl(file);
  const audio = file?.type.startsWith("audio/");
  const Tag = audio ? "audio" : "video";
  function picker(kind: Kind) {
    return (
      <label className="link" key={kind}>
        {kind === "audio" ? <Music /> : <Video />}
        {(file ? "Заменить " : "Добавить ") +
          (kind === "audio" ? "аудио" : "видео")}
        <input
          hidden
          type="file"
          accept={accept(kind)}
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) upload(f, kind);
          }}
        />
      </label>
    );
  }
  return (
    <section className="videoInput">
      <div className="between">
        {file ? (
          picker(Tag)
        ) : (
          <div className="flex clipOptions">
            {picker("video")}
            {picker("audio")}
          </div>
        )}
        {file ? (
          <button className="plain" disabled={busy} onClick={remove}>
            Убрать {audio ? "аудио" : "видео"}
          </button>
        ) : (
          <small>Один файл до 100 МБ</small>
        )}
      </div>
      {!file ? (
        <small>Аудио — MP3, WAV, M4A, OGG. Видео — MP4, WebM.</small>
      ) : (
        <>
          <Tag
            src={url}
            controls
            playsInline
            preload="metadata"
            aria-label={audio ? "Прослушать аудио" : "Предпросмотр видео"}
          />
          <small>
            {clipExtension(file.type)?.toUpperCase()} ·{" "}
            {(file.size / 1048576).toFixed(1)} МБ · Игра скачивается в ZIP
          </small>
        </>
      )}
    </section>
  );
}

// Use a display-only timeline on the board. Playback commands belong to the host.
function AudioProgress({
  element,
}: {
  element: { current: HTMLMediaElement | null };
}) {
  const [time, set] = useState({ at: 0, total: 0 });
  useEffect(() => {
    const v = element.current;
    if (!v) return;
    const sync = () =>
      set({
        at: v.currentTime,
        total: Number.isFinite(v.duration) ? v.duration : 0,
      });
    sync();
    const events = [
      "loadedmetadata",
      "durationchange",
      "timeupdate",
      "seeked",
      "ended",
    ];
    events.forEach((name) => v.addEventListener(name, sync));
    return () => events.forEach((name) => v.removeEventListener(name, sync));
  }, [element]);
  return (
    <div className="audioProgress">
      <Music aria-hidden="true" />
      <span>{clock(Math.floor(time.at) * 1000)}</span>
      <progress
        aria-label="Воспроизведение аудио"
        max={time.total || 1}
        value={time.at}
      />
      <span>{clock(Math.round(time.total) * 1000)}</span>
    </div>
  );
}

type Playback = NonNullable<Round["playback"]>;
export function HostClip({
  file,
  code,
  state,
  act,
}: {
  file: Blob;
  code: string;
  state: Playback;
  act: (a: Action) => void;
}) {
  const url = useFileUrl(file);
  const audio = file.type.startsWith("audio/"),
    Tag = audio ? "audio" : "video";
  const el = useRef<HTMLMediaElement | null>(null);
  const [sound, setSound] = useState(false),
    [error, warn] = useState(false);
  const [counts, report] = useState([0, 0]);
  useEffect(
    () => sendClip(code, state.id, file, (n, total) => report([n, total])),
    [code, state.id, file],
  );
  const command = (
    command: "play" | "pause" | "ended",
    position = el.current?.currentTime ?? 0,
  ) => act({ type: "video", id: state.id, command, position });
  useEffect(() => {
    const v = el.current;
    if (!v || !url) return;
    const sync = () => {
      if (!state.playing) v.pause();
      const position =
        state.position +
        (state.playing ? Math.max(0, Date.now() - state.at) / 1000 : 0);
      if (
        Math.abs(v.currentTime - position) > 0.25 ||
        (state.playing && v.ended)
      )
        v.currentTime = Math.min(position, v.duration);
      if (state.playing)
        void v.play().catch((e) => {
          if (e.name !== "AbortError") warn(true);
        });
    };
    if (v.readyState >= 1) sync();
    else v.addEventListener("loadedmetadata", sync, { once: true });
    return () => v.removeEventListener("loadedmetadata", sync);
  }, [state, url]);
  return (
    <section className="hostVideo">
      <Tag
        src={url}
        ref={(node) => {
          el.current = node;
        }}
        muted={!sound}
        playsInline
        preload="auto"
        onError={() => warn(true)}
        onEnded={() => {
          if (state.playing) command("ended");
        }}
      />
      {audio && <AudioProgress element={el} />}
      <div className="flex videoButtons">
        <button
          className="primary"
          onClick={() =>
            state.playing
              ? command("pause")
              : command("play", el.current?.ended ? 0 : state.position)
          }
        >
          {state.playing ? (
            <>
              <Pause />
              {audio ? "Пауза аудио" : "Пауза видео"}
            </>
          ) : (
            <>
              <Play />
              Воспроизвести
            </>
          )}
        </button>
        <button onClick={() => command("play", 0)}>
          <RotateCcw />
          Повторить
        </button>
        <button
          title="Звук на пульте"
          aria-pressed={sound}
          onClick={() => setSound(!sound)}
        >
          {sound ? <Volume2 /> : <VolumeX />}
          {audio &&
            (sound ? "Выключить звук на пульте" : "Включить звук на пульте")}
        </button>
      </div>
      <p role="status" className="note">
        {error
          ? (audio ? "Аудио" : "Видео") + " не воспроизводится в этом браузере."
          : counts[1]
            ? document.querySelector("meta[name=local-relay]")
              ? "Завершено загрузок на досках — " + counts[0]
              : (audio ? "Аудио" : "Видео") +
                " получено на досках — " +
                counts[0] +
                " из " +
                counts[1]
            : "Ждём подтверждения от досок…"}
        {state.waiting &&
          (audio
            ? " Таймер запустится после прослушивания."
            : " Таймер запустится после просмотра.")}
      </p>
    </section>
  );
}

export function BoardClip({
  code,
  video,
  at,
}: {
  code: string;
  video: VideoFrame;
  at: number;
}) {
  const audio = video.type.startsWith("audio/"),
    Tag = audio ? "audio" : "video";
  const [file, setFile] = useState<Blob>(),
    [pct, progress] = useState(0),
    [failed, fail] = useState(false),
    [retry, again] = useState(0);
  const [localFile, setLocalFile] = useState<Blob>();
  const [blocked, block] = useState(false),
    [muted, mute] = useState(false);
  const el = useRef<HTMLMediaElement | null>(null);
  const url = useFileUrl(localFile ?? file);
  useEffect(() => {
    if (localFile) return;
    setFile(undefined);
    fail(false);
    progress(0);
    return receiveClip(code, video, {
      done: (f) => {
        fail(false);
        setFile(f);
      },
      progress,
      error: () => fail(true),
    });
  }, [code, video.id, retry, localFile]);
  async function loadLocal(source: File) {
    try {
      const clip = await readClip(source, Tag);
      if (clip.size !== video.size || clip.type !== video.type)
        throw Error(
          "Размер или формат не совпадает. Выберите тот же файл, что у ведущего.",
        );
      fail(false);
      setLocalFile(clip);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Не удалось открыть файл.");
    }
  }
  useEffect(() => {
    const v = el.current;
    if (!v || !url) return;
    let active = true;
    const sync = () => {
      if (!video.playing) {
        v.pause();
        block(false);
      }
      const target =
        video.position +
        (video.playing ? Math.max(0, Date.now() - at) / 1000 : 0);
      if (Math.abs(v.currentTime - target) > 0.25 || (video.playing && v.ended))
        v.currentTime = Math.min(target, v.duration);
      if (video.playing)
        void v.play().then(
          () => {
            if (active) block(false);
          },
          (e) => {
            if (active && e.name !== "AbortError") block(true);
          },
        );
    };
    if (v.readyState >= 1) sync();
    else v.addEventListener("loadedmetadata", sync, { once: true });
    return () => {
      active = false;
      v.removeEventListener("loadedmetadata", sync);
    };
  }, [url, video, at]);
  return (
    <div className="boardVideo">
      {failed ? (
        <div>
          {audio ? "Аудио" : "Видео"} недоступно. Проверьте сеть и формат файла.
          <br />
          <button
            onClick={() => {
              setLocalFile(undefined);
              again(retry + 1);
            }}
          >
            Повторить загрузку
          </button>
        </div>
      ) : !url ? (
        <span>
          Получаем {audio ? "аудио" : "видео"}… {pct}%
        </span>
      ) : (
        <>
          <Tag
            ref={(node) => {
              el.current = node;
            }}
            src={url}
            playsInline
            muted={muted}
            preload="auto"
            onError={() => fail(true)}
          />
          {audio && <AudioProgress element={el} />}
          {blocked && (
            <button
              className="gold allowVideo"
              onClick={() => {
                const v = el.current!;
                void v.play().then(
                  () => block(false),
                  () => fail(true),
                );
              }}
            >
              <Play />
              {audio ? "Включить аудио на доске" : "Включить видео на доске"}
            </button>
          )}
          <button
            className="boardSound"
            title="Звук на доске"
            aria-pressed={!muted}
            onClick={() => mute(!muted)}
          >
            {muted ? <VolumeX /> : <Volume2 />}
          </button>
        </>
      )}
      {(failed || !url) && (
        <label className="button manualVideo">
          Открыть файл с доски
          <input
            hidden
            type="file"
            accept={accept(Tag)}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void loadLocal(f);
            }}
          />
        </label>
      )}
    </div>
  );
}
