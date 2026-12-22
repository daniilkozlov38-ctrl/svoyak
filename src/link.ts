import { localRelay } from "./local";
import type { DataConnection, Peer } from "peerjs";
import { screen, type Session, type Screen } from "./game";

export type Packet = { frame: Screen; at: number };
export type Link = { push: () => void; stop: () => void };
export type Options = {
  code: string;
  host?: () => Session;
  receive?: (packet: Packet) => void;
  status: (message: string) => void;
};
export const packet = (host: () => Session) => {
  const at = Date.now();
  return { frame: screen(host(), at), at };
};
export function connect(options: Options): Link {
  if (document.querySelector("meta[name=local-relay]"))
    return localRelay(options);
  if (import.meta.env.VITE_FIREBASE_CONFIG) {
    let active = true,
      link: Link | undefined;
    import("./firebase")
      .then((m) => (active ? m.cloud(options) : undefined))
      .then((v) => {
        link = v;
        if (!active) v?.stop();
      })
      .catch(() => options.status("Ошибка подключения Firebase"));
    return {
      push: () => link?.push(),
      stop() {
        active = false;
        link?.stop();
      },
    };
  }
  const { code, host, receive, status } = options;
  const channel =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("svoyak-" + code);
  let peer: Peer | undefined,
    alive = true,
    local = 0,
    remote = 0,
    ready = false,
    started = Date.now(),
    attempt = 0,
    conflict = false;
  const connections = new Set<DataConnection>();
  const id = "svoyak-v1-" + code;
  let current: DataConnection | undefined;
  const fresh = (at: number) => Date.now() - at < 6500;
  function report() {
    const connected = fresh(local) || fresh(remote);
    status(
      connected
        ? host
          ? "Доска подключена"
          : "В эфире"
        : conflict
          ? "Код занят. Смените код"
          : host && ready
            ? "Ждём доску"
            : Date.now() - started < 12000
              ? "Соединение…"
              : host
                ? "Нет связи с сервером"
                : "Проверьте код и сеть",
    );
  }
  function push() {
    if (!host || !alive) return;
    const p = packet(host);
    if (fresh(local)) channel?.postMessage(p);
    for (const c of connections) if (c.open) c.send(p);
  }
  if (channel)
    channel.onmessage = ({ data }) => {
      if (!host && data === "pulse") local = Date.now();
      else if (host && (data === "hello" || data === "refresh")) {
        const first = !fresh(local);
        local = Date.now();
        if (first || data === "refresh") push();
      } else if (!host && data?.frame) {
        local = Date.now();
        receive?.(data);
      }
      report();
    };
  function bind(c: DataConnection) {
    const drop = () => {
      connections.delete(c);
      if (c === current) current = undefined;
    };
    c.on("open", () => {
      if (!alive || (!host && fresh(local))) {
        c.close();
        return;
      }
      connections.add(c);
      if (host) push();
      else c.send("hello");
    });
    c.on("data", (data) => {
      if (!alive) return;
      if (host) {
        if (data === "hello") remote = Date.now();
      } else if (data === "pulse") {
        remote = Date.now();
      } else if (!fresh(local) && (data as Packet)?.frame) {
        remote = Date.now();
        receive?.(data as Packet);
      }
      report();
    });
    c.on("close", drop);
    c.on("error", drop);
  }
  function dial() {
    if (!peer?.open || host || fresh(local) || current?.open) return;
    if (current && Date.now() - attempt < 9000) return;
    current?.close();
    attempt = Date.now();
    current = peer.connect(id, { reliable: true, serialization: "binary" });
    bind(current);
  }
  async function init() {
    const { Peer } = await import("peerjs");
    if (!alive || conflict) return;
    const p = host ? new Peer(id) : new Peer();
    peer = p;
    p.on("connection", (c) => (host ? bind(c) : c.close()));
    p.on("open", () => {
      ready = true;
      report();
      dial();
    });
    p.on("error", (e) => {
      if (e.type === "unavailable-id" && Date.now() - started > 12000)
        conflict = true;
      if (e.type === "peer-unavailable") {
        current?.close();
        current = undefined;
      }
      report();
    });
    p.on("disconnected", () => {
      ready = false;
    });
  }
  init().catch(() => report());
  if (!host) channel?.postMessage("refresh");
  const interval = window.setInterval(() => {
    if (!host) {
      channel?.postMessage("hello");
      if (current?.open) {
        current.send("hello");
        if (fresh(local) || (!fresh(remote) && Date.now() - attempt > 10000))
          current.close();
      } else dial();
    } else if (host().round.current === null) push();
    else {
      if (fresh(local)) channel?.postMessage("pulse");
      for (const c of connections) if (c.open) c.send("pulse");
    }
    if (peer?.destroyed && !conflict) {
      peer = undefined;
      init().catch(() => report());
    } else if (peer?.disconnected && !conflict) {
      try {
        peer.reconnect();
      } catch {
        /* Retry next heartbeat. */
      }
    }
    report();
  }, 2000);
  return {
    push,
    stop() {
      alive = false;
      clearInterval(interval);
      channel?.close();
      peer?.destroy();
    },
  };
}
