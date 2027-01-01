// sona-rooms: tiny static server for the PWA (Bun, zero deps).
//   bun server.ts   (PORT=3061 default)
import { join } from "node:path";
const PORT = Number(process.env.PORT || 3061);
const ROOT = join(import.meta.dir, "public");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml",
};
Bun.serve({
  port: PORT,
  async fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname);
    if (path === "/") path = "/index.html";
    if (path.includes("..")) return new Response("bad path", { status: 400 });
    const file = Bun.file(join(ROOT, path));
    if (!(await file.exists())) return new Response("not found", { status: 404 });
    const ext = path.slice(path.lastIndexOf("."));
    return new Response(file, { headers: { "Content-Type": TYPES[ext] || "application/octet-stream" } });
  },
});
console.log(`sona-rooms on http://localhost:${PORT}`);
