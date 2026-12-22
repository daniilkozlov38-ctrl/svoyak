import { Peer, type DataConnection } from "peerjs";
import type { VideoFrame, Receiver } from "./transfer";

// The peer name is only exposed when the question opens. The signalling
// server connects the peers. File chunks travel over the ordered data channel.
function address(code: string, id: string) {
  return "svoyak-video-" + code + "-" + id;
}
function transmit(ch: RTCDataChannel, file: Blob) {
  ch.bufferedAmountLowThreshold = 256 * 1024;
  let offset = 0,
    busy = false;
  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (
        offset < file.size &&
        ch.readyState === "open" &&
        ch.bufferedAmount < 1024 * 1024
      ) {
        const buffer = await file
          .slice(offset, offset + 256 * 1024)
          .arrayBuffer();
        if (ch.readyState !== "open") return;
        for (let i = 0; i < buffer.byteLength; i += 16384)
          ch.send(buffer.slice(i, i + 16384));
        offset += buffer.byteLength;
      }
    } catch {
      ch.close();
    } finally {
      busy = false;
    }
  }
  ch.onbufferedamountlow = pump;
  ch.onopen = pump;
  if (ch.readyState === "open") void pump();
}

export function serve(
  code: string,
  id: string,
  file: Blob,
  report: (ready: number, total: number) => void,
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  const clients = new Map<DataConnection, boolean>();
  const update = () =>
    report([...clients.values()].filter(Boolean).length, clients.size);
  let retry: number | undefined, peer: Peer;
  function start() {
    if (signal.aborted) return;
    const p = new Peer(address(code, id));
    peer = p;
    p.on("connection", (c) => {
      if (signal.aborted || c.serialization !== "raw") {
        c.close();
        return;
      }
      clients.set(c, false);
      update();
      const drop = () => {
        if (clients.delete(c)) update();
      };
      c.on("close", drop);
      c.on("error", drop);
      c.on("data", (msg) => {
        if (msg === "received" && clients.has(c)) {
          clients.set(c, true);
          update();
        }
      });
      c.on("open", () => transmit(c.dataChannel, file));
    });
    p.on("disconnected", () => {
      if (signal.aborted || p !== peer) return;
      retry = window.setTimeout(() => {
        if (p.destroyed) start();
        else if (p.disconnected) p.reconnect();
      }, 2500);
    });
  }
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(retry);
      peer?.destroy();
    },
    { once: true },
  );
  start();
}

export function request(
  code: string,
  video: VideoFrame,
  receiver: Receiver,
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  const peer = new Peer(
    "svoyak-board-" +
      Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
  );
  let bytes = 0,
    parts: ArrayBuffer[] = [],
    connection: DataConnection | undefined,
    retry: number | undefined;
  let timeout = window.setTimeout(fail, 25000),
    stopped = false;
  function clean() {
    stopped = true;
    clearTimeout(timeout);
    clearTimeout(retry);
    parts = [];
    peer.destroy();
  }
  function fail() {
    if (stopped || bytes === video.size) return;
    clean();
    receiver.error();
  }
  signal.addEventListener("abort", clean, { once: true });
  peer.on("connection", (c) => c.close());
  function dial() {
    if (stopped || !peer.open || connection?.open) return;
    const c = peer.connect(address(code, video.id), {
      reliable: true,
      serialization: "raw",
    });
    connection = c;
    c.on("open", () => {
      c.dataChannel.binaryType = "arraybuffer";
    });
    c.on("error", fail);
    c.on("close", () => {
      if (c === connection) fail();
    });
    c.on("data", (data) => {
      if (stopped || bytes === video.size || c !== connection) return;
      if (
        !(data instanceof ArrayBuffer) ||
        !data.byteLength ||
        bytes + data.byteLength > video.size
      ) {
        fail();
        return;
      }
      parts.push(data);
      bytes += data.byteLength;
      clearTimeout(timeout);
      if (bytes === video.size) {
        receiver.done(new Blob(parts, { type: video.type }));
        parts = [];
        c.send("received");
      } else {
        if (parts.length % 32 === 0)
          receiver.progress(Math.floor((100 * bytes) / video.size));
        timeout = window.setTimeout(fail, 20000);
      }
    });
  }
  peer.on("open", dial);
  peer.on("error", (e) => {
    if (stopped || bytes === video.size) return;
    if (e.type === "peer-unavailable" && !bytes) {
      const old = connection;
      connection = undefined;
      old?.close();
      retry = window.setTimeout(dial, 1200);
    } else fail();
  });
}
