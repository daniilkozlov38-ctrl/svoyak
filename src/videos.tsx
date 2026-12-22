import { useEffect, useRef, useState } from "react";
import { Video, Play, Pause, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { MAX_VIDEO, type Action, type Round } from "./game";
import { sendClip, receiveClip, type VideoFrame } from "./transfer";

const formats = "video/mp4,video/webm,.mp4,.webm";
export async function readClip(file: File) {
  if (file.size === 0 || file.size > MAX_VIDEO)
    throw Error("Выберите непустое видео до 100 МБ.");
  const type = /\.mp4$/i.test(file.name)
    ? "video/mp4"
    : /\.webm$/i.test(file.name)
      ? "video/webm"
      : file.type;
  if (!["video/mp4", "video/webm"].includes(type))
    throw Error("Нужен файл MP4 или WebM.");
  const blob = new Blob([await file.arrayBuffer()], { type });
  const el = document.createElement("video"),
    url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((ok, reject) => {
      const fail = () =>
        reject(
          Error(
            "Браузер не смог открыть видео. Попробуйте MP4 с кодеком H.264 или WebM.",
          ),
        );
      const timer = setTimeout(fail, 15000);
      el.onloadeddata = () => {
        clearTimeout(timer);
        if (el.videoWidth && Number.isFinite(el.duration) && el.duration > 0)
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

export function VideoInput({
  video,
  busy,
  upload,
  remove,
}: {
  video?: Blob;
  busy: boolean;
  upload: (file: File) => void;
  remove: () => void;
}) {
  const url = useFileUrl(video);
  return (
    <section className="videoInput">
      <div className="between">
        <label className="link">
          <Video />
          {video ? "Заменить видео" : "Добавить видео"}
          <input
            hidden
            type="file"
            accept={formats}
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) upload(file);
            }}
          />
        </label>
        {video ? (
          <button className="plain" disabled={busy} onClick={remove}>
            Убрать видео
          </button>
        ) : (
          <small>MP4, WebM · до 100 МБ</small>
        )}
      </div>
      {video && (
        <>
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            aria-label="Предпросмотр видео"
          />
          <small>
            {video.type === "video/mp4" ? "MP4" : "WebM"} ·{" "}
            {(video.size / 1048576).toFixed(1)} МБ · Игра скачивается в ZIP
          </small>
        </>
      )}
    </section>
  );
}

type Playback = NonNullable<Round["playback"]>;
export function HostVideo({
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
  const el = useRef<HTMLVideoElement>(null);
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
      <video
        src={url}
        ref={el}
        muted={!sound}
        playsInline
        preload="auto"
        onError={() => warn(true)}
        onEnded={() => {
          if (state.playing) command("ended");
        }}
      />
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
              Пауза видео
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
        </button>
      </div>
      <p role="status" className="note">
        {error
          ? "Видео не воспроизводится в этом браузере."
          : counts[1]
            ? document.querySelector("meta[name=local-relay]")
              ? "Завершено загрузок на досках — " + counts[0]
              : "Видео получено на досках — " + counts[0] + " из " + counts[1]
            : "Ждём подтверждения от досок…"}
        {state.waiting && " Таймер запустится после просмотра."}
      </p>
    </section>
  );
}

export function BoardVideo({
  code,
  video,
  at,
}: {
  code: string;
  video: VideoFrame;
  at: number;
}) {
  const [file, setFile] = useState<Blob>(),
    [pct, progress] = useState(0),
    [failed, fail] = useState(false),
    [retry, again] = useState(0);
  const [localFile, setLocalFile] = useState<Blob>();
  const [blocked, block] = useState(false),
    [muted, mute] = useState(false);
  const el = useRef<HTMLVideoElement>(null);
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
      const clip = await readClip(source);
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
          Видео недоступно. Проверьте сеть и формат файла.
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
        <span>Получаем видео… {pct}%</span>
      ) : (
        <>
          <video
            ref={el}
            src={url}
            playsInline
            muted={muted}
            preload="auto"
            onError={() => fail(true)}
          />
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
              Включить видео на доске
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
            accept={formats}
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
