import { MAX_VIDEO, type Screen } from "./game";
export type VideoFrame = NonNullable<
  Extract<Screen, { mode: "card" }>["video"]
>;
export type Receiver = {
  done: (file: Blob) => void;
  progress: (pct: number) => void;
  error: () => void;
};

const lan = () => !!document.querySelector("meta[name=local-relay]");
// The room frame and the clip are independent requests. Either may arrive first.
async function lanClip(
  code: string,
  id: string,
  signal: AbortSignal,
  body?: Blob,
) {
  const url = "/room/" + code + "/video/" + encodeURIComponent(id);
  for (let n = 0; n < 50 && !signal.aborted; n++) {
    const response = await fetch(url, {
      signal,
      method: body ? "POST" : "GET",
      body,
    });
    if (response.ok) return response;
    if (response.status !== 404) break;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw Error("No active video");
}
function localChannel(code: string, id: string) {
  return typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("svoyak-video-" + code + "-" + id)
    : null;
}
export function sendClip(
  code: string,
  id: string,
  file: Blob,
  report: (ready: number, total: number) => void,
) {
  const ctrl = new AbortController();
  if (lan()) {
    let timer: number | undefined;
    void lanClip(code, id, ctrl.signal, file)
      .then((response) => {
        if (ctrl.signal.aborted) return;
        const check = async () => {
          try {
            const head = await fetch(response.url, {
              method: "HEAD",
              signal: ctrl.signal,
            });
            if (!head.ok) return;
            const n = Number(head.headers.get("X-Delivered"));
            report(n, n);
          } catch {
            /* The page may be closing. */
          }
          if (!ctrl.signal.aborted) timer = window.setTimeout(check, 900);
        };
        void check();
      })
      .catch(() => {
        if (!ctrl.signal.aborted) report(0, 0);
      });
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }
  const channel = localChannel(code, id);
  const local = new Set<string>();
  let received = 0,
    total = 0;
  function update() {
    report(received + local.size, total + local.size);
  }
  if (channel)
    channel.onmessage = ({ data }) => {
      if (data?.ask) channel.postMessage({ to: data.ask, file });
      if (data?.ack) local.add(data.ack);
      if (data?.bye) local.delete(data.bye);
      update();
    };
  void import("./rtc")
    .then((m) =>
      m.serve(
        code,
        id,
        file,
        (n, t) => {
          received = n;
          total = t;
          update();
        },
        ctrl.signal,
      ),
    )
    .catch(() => update());
  return () => {
    ctrl.abort();
    channel?.close();
  };
}

export function receiveClip(code: string, video: VideoFrame, r: Receiver) {
  if (
    !Number.isSafeInteger(video.size) ||
    video.size < 1 ||
    video.size > MAX_VIDEO ||
    !["video/mp4", "video/webm"].includes(video.type)
  ) {
    r.error();
    return () => {};
  }
  const ctrl = new AbortController();
  if (lan()) {
    void lanClip(code, video.id, ctrl.signal)
      .then((res) => res.blob())
      .then((blob) => {
        if (blob.type !== video.type || blob.size !== video.size)
          throw Error("Invalid clip");
        if (!ctrl.signal.aborted) r.done(blob);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) r.error();
      });
    return () => ctrl.abort();
  }
  const channel = localChannel(code, video.id),
    token = String(Math.random());
  const timer = setTimeout(() => {
    channel?.close();
    void import("./rtc")
      .then((m) => m.request(code, video, r, ctrl.signal))
      .catch(() => {
        if (!ctrl.signal.aborted) r.error();
      });
  }, 400);
  if (channel) {
    channel.onmessage = ({ data }) => {
      if (
        data?.to !== token ||
        !(data.file instanceof Blob) ||
        data.file.size !== video.size
      )
        return;
      clearTimeout(timer);
      r.done(data.file);
      channel.postMessage({ ack: token });
      ctrl.signal.addEventListener("abort", () =>
        channel.postMessage({ bye: token }),
      );
    };
    channel.postMessage({ ask: token });
  }
  return () => {
    clearTimeout(timer);
    ctrl.abort();
    channel?.close();
  };
}
