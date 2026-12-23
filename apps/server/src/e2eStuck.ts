// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { freePort, sleep } from "./e2eSrv.ts";
export const SVG = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${c}"/></svg>`;
export const FILES = { "t3.json": { "t3.json": "{}\n", "favicon.svg": SVG("#e5484d") }, "icon file": { "favicon.svg": SVG("#e5484d") }, "index.html": { "index.html": `<html><head><link rel="icon" href="/assets/logo.svg"></head></html>`, "assets/logo.svg": SVG("#e5484d") } };
export const put = (d, files) => { FS.mkdirSync(P.join(d, ".git"), { recursive: true }); for (const [n, t] of Object.entries(files)) { FS.mkdirSync(P.dirname(P.join(d, n)), { recursive: true }); FS.writeFileSync(P.join(d, n), t); } return d; };
/** A folder on macOS's own WebDAV mount: while blocked, stat answers and open never does, like an unanswered permission dialog. */
export async function stuck(root, files, n) {
  const src = P.join(root, "src"), ctl = P.join(root, "ctl"), mnt = P.join(root, "blocked"); for (const d of [src, ctl, mnt]) FS.mkdirSync(d, { recursive: true }); for (let i = 1; i <= n; i++) put(P.join(src, `Blocked ${i}`), typeof files === "function" ? files(i) : files);
  const port = await freePort(), dav = CP.spawn(process.execPath, [P.join(import.meta.dirname, "e2eDav.mjs"), String(port), src, ctl], { stdio: "ignore" }); await sleep(700);
  const mount = () => { const r = CP.spawnSync("mount_webdav", ["-S", "-v", "blocked", `http://127.0.0.1:${port}/`, mnt], { encoding: "utf8", timeout: 20_000 }); if (r.status !== 0) throw new Error(`mount ${r.status} ${r.stderr}`); }, umount = () => CP.spawnSync("umount", ["-f", mnt], { timeout: 15_000 }); mount();
  return { dirs: Array.from({ length: n }, (_, i) => P.join(mnt, `Blocked ${i + 1}`)), held: () => { try { return +FS.readFileSync(P.join(ctl, "held"), "utf8"); } catch { return 0; } },
    // Remounted, so nothing read before is served from the mount's cache.
    block: (...kinds) => { umount(); mount(); for (const k of kinds) FS.writeFileSync(P.join(ctl, k), ""); }, slow: (ms) => { umount(); mount(); FS.writeFileSync(P.join(ctl, "slow"), String(ms)); }, only: (i) => P.join(mnt, `Blocked ${i}`), release: () => { for (const k of ["open", "dir"]) FS.rmSync(P.join(ctl, k), { force: true }); }, end: async () => { for (const k of ["open", "dir"]) FS.rmSync(P.join(ctl, k), { force: true }); await sleep(300); umount(); dav.kill(); } };
}
export const get = async (url, ms = 1500) => { const s = performance.now(); try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); const t = await r.text(); return { ms: performance.now() - s, ok: r.ok, t }; } catch { return { ms: performance.now() - s, ok: false, t: "" }; } };
let id = 0;
export async function connect(origin, token) {
  const r = await fetch(`${origin}/api/auth/websocket-ticket`, { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) }), { ticket } = await r.json(); if (!ticket) throw new Error(`ticket ${r.status}`);
  const w = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2&wsTicket=${encodeURIComponent(ticket)}`), wait = new Map(); w.onmessage = (m) => { for (const x of [JSON.parse(m.data)].flat()) if (x._tag === "Exit") { wait.get(String(x.requestId))?.(x.exit?._tag ?? "?", x.exit); wait.delete(String(x.requestId)); } };
  await new Promise((ok, no) => { w.onopen = ok; w.onerror = () => no(new Error("ws")); setTimeout(() => no(new Error("ws timeout")), 4000); });
  const call = (tag, payload, ms = 4000) => new Promise((ok) => { const i = String(++id), s = performance.now(), done = (r, x) => ok({ r, x, ms: Math.round(performance.now() - s) }); wait.set(i, done); setTimeout(() => done("NO ANSWER"), ms); w.send(JSON.stringify({ _tag: "Request", id: i, tag, payload, headers: [] })); });
  return { close: () => w.close(), icon: (cwd, ms) => call("assets.createUrl", { resource: { _tag: "project-favicon", cwd } }, ms), scan: (workspaceRoot, ms) => call("workspace.scanFolders", { workspaceRoot }, ms), read: (cwd, relativePath, ms) => call("projects.readFile", { cwd, relativePath }, ms) };
}

const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const png = (n) => { const zlib = process.getBuiltinModule("node:zlib"), ch = (t, d) => { const h = Buffer.alloc(4), b = Buffer.concat([Buffer.from(t), d]), e = Buffer.alloc(4); h.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([h, b, e]); }, i = Buffer.alloc(13); i.writeUInt32BE(n, 0); i.writeUInt32BE(n, 4); i[8] = 8; i[9] = 6; const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: n }, () => Buffer.from([0x8e, 0x4e, 0xc6, 255])))]); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", i), ch("IDAT", zlib.deflateSync(Buffer.concat(Array.from({ length: n }, () => row)))), ch("IEND", Buffer.alloc(0))]); };
/** A purple icon written by macOS's own iconutil. */
export const icns = (root) => { const d = P.join(root, "App.iconset"); FS.mkdirSync(d, { recursive: true }); for (const n of [128, 256, 512]) FS.writeFileSync(P.join(d, `icon_${n}x${n}.png`), png(n)); const r = CP.spawnSync("iconutil", ["-c", "icns", d, "-o", P.join(root, "App.icns")], { encoding: "utf8" }); if (r.status) throw new Error(`iconutil ${r.stderr}`); return FS.readFileSync(P.join(root, "App.icns")); };
