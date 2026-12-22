import { packet, type Link, type Options } from "./link";
export function localRelay({ code, host, status, receive }: Options): Link {
  const url = "/room/" + code;
  let stop = false,
    version = "",
    pending = true,
    busy = false;
  async function sync() {
    if (stop || busy) return;
    busy = true;
    try {
      if (host) {
        const data = pending ? packet(host) : {};
        pending = false;
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          signal: AbortSignal.timeout(4000),
        });
        if (response.status === 403) {
          status("Откройте пульт на 127.0.0.1");
          return;
        }
        const result = await response.json();
        if (result.needFrame) pending = true;
        status(result.viewer ? "Доска подключена" : "Ждём доску");
      } else {
        const response = await fetch(url, {
          headers: version ? { "If-None-Match": version } : {},
          signal: AbortSignal.timeout(4000),
        });
        if (response.status === 304) {
          status("В эфире");
          return;
        }
        if (!response.ok) {
          status("Проверьте код и сеть");
          return;
        }
        const { frame, elapsed } = await response.json();
        if (frame.running) frame.left = Math.max(0, frame.left - elapsed);
        if (frame.video?.playing) frame.video.position += elapsed / 1000;
        version = response.headers.get("etag") || "";
        receive?.({ frame, at: Date.now() });
        status("В эфире");
      }
    } catch {
      pending = true;
      status("Восстанавливаем связь…");
    } finally {
      busy = false;
    }
  }
  void sync();
  const timer = setInterval(sync, 220);
  return {
    push() {
      pending = true;
      void sync();
    },
    stop() {
      stop = true;
      clearInterval(timer);
    },
  };
}
