// Optional standalone classroom relay. Serve only dist; never expose source files.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname } from "node:path";
const rooms = new Map();
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};
const port = Number(process.env.PORT || 4180);
const lan = process.argv.includes("--lan");
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  function end(n, data = "") {
    res.writeHead(n);
    res.end(data);
  }
  try {
    const path = req.url.split("?")[0];
    const match = /^\/room\/([0-9]{6})$/.exec(path);
    if (match) {
      const code = match[1],
        room = rooms.get(code);
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST") {
        if (
          req.socket.remoteAddress !== "127.0.0.1" ||
          req.headers.host !== "127.0.0.1:" + port ||
          req.headers.origin !== "http://127.0.0.1:" + port ||
          req.headers["content-type"] !== "application/json"
        )
          return end(403);
        const chunks = [];
        let size = 0;
        for await (const b of req) {
          size += b.length;
          if (size > 4000000) return end(413);
          chunks.push(b);
        }
        const data = JSON.parse(Buffer.concat(chunks).toString());
        const entry = room || { seen: 0 };
        entry.updated = Date.now();
        if (data.frame) {
          entry.packet = data;
          entry.version = String(entry.updated);
        }
        rooms.set(code, entry);
        return end(
          200,
          JSON.stringify({
            viewer: Date.now() - entry.seen < 4500,
            needFrame: !entry.packet,
          }),
        );
      }
      if (
        req.method !== "GET" ||
        !room?.packet ||
        Date.now() - room.updated > 9000
      )
        return end(404);
      room.seen = Date.now();
      if (req.headers["if-none-match"] === room.version) return end(304);
      res.setHeader("ETag", room.version);
      const { at, frame } = room.packet;
      return end(200, JSON.stringify({ frame, elapsed: Date.now() - at }));
    }
    if (
      req.method !== "GET" ||
      !/^\/(?:index\.html|mark\.svg|assets\/[A-Za-z0-9_.-]+)?$/.test(path)
    )
      return end(404);
    const file = path === "/" ? "/index.html" : path;
    const bytes = await readFile(new URL("./dist" + file, import.meta.url));
    res.setHeader(
      "Content-Type",
      types[extname(file)] || "application/octet-stream",
    );
    return end(
      200,
      file === "/index.html"
        ? bytes
            .toString()
            .replace("<head>", '<head><meta name="local-relay" content="yes">')
        : bytes,
    );
  } catch {
    return end(404);
  }
});
setInterval(() => {
  for (const [key, r] of rooms)
    if (Date.now() - r.updated > 60000) rooms.delete(key);
}, 30000).unref();
server.listen(port, lan ? "0.0.0.0" : "127.0.0.1", () => {
  console.log("Пульт http://127.0.0.1:" + port + "/");
  if (lan)
    for (const addresses of Object.values(networkInterfaces()))
      for (const item of addresses || [])
        if (item.family === "IPv4" && !item.internal)
          console.log("Доска http://" + item.address + ":" + port + "/#join");
});
