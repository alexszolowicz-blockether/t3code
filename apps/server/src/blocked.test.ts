// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import { cli, out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL;
// A real Windows batch oplock: stat still answers, but every open for reading waits in the kernel until the holder lets go.
const locker = async () => {
  const f = P.join(D.tmp("lock"), "lock.ps1");
  FS.writeFileSync(f, `
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Threading;
public static class O {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr p, uint d, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool DeviceIoControl(IntPtr h, uint c, IntPtr i, uint il, IntPtr o, uint ol, IntPtr r, IntPtr ov);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  static List<IntPtr> hs = new List<IntPtr>(); static List<ManualResetEvent> evs = new List<ManualResetEvent>();
  public static string Hold(string n) { IntPtr h = CreateFileW(n, 0x80000000, 7, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero); if (h == new IntPtr(-1)) return "open " + Marshal.GetLastWin32Error();
    ManualResetEvent e = new ManualResetEvent(false); IntPtr ov = Marshal.AllocHGlobal(64); for (int i = 0; i < 64; i++) Marshal.WriteByte(ov, i, 0); Marshal.WriteIntPtr(ov, IntPtr.Size == 8 ? 24 : 16, e.SafeWaitHandle.DangerousGetHandle());
    bool ok = DeviceIoControl(h, 0x00090008, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, ov); int err = Marshal.GetLastWin32Error(); if (!ok && err != 997) { CloseHandle(h); return "oplock " + err; } hs.Add(h); evs.Add(e); return "held"; }
  public static int Waiting() { int n = 0; foreach (ManualResetEvent e in evs) if (e.WaitOne(0)) n++; return n; }
  public static void Free() { foreach (IntPtr h in hs) CloseHandle(h); hs.Clear(); evs.Clear(); }
}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($l = [Console]::In.ReadLine())) { if ($l -eq 'free') { [O]::Free(); $r='freed' } elseif ($l -eq 'count') { $r=[O]::Waiting() } else { $r=[O]::Hold($l) }; [Console]::Out.WriteLine("$r") }`);
  const c = CP.spawn("pwsh", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", f], { stdio: ["pipe", "pipe", "inherit"] }); let buf = ""; const waits = [], got = [];
  c.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); const w = waits.shift(); w ? w(l) : got.push(l); } });
  const line = () => new Promise((r) => { const g = got.shift(); g !== undefined ? r(g) : waits.push(r); }); await line();
  const send = (s) => { const p = line(); c.stdin.write(s + "\n"); return p; };
  return { hold: async (fs) => { const r = []; for (const x of fs) r.push(await send(x)); return r; }, waiting: () => send("count"), free: () => send("free"), stop: () => { c.stdin.end(); c.kill(); } };
};
const COLORS = ["#16a34a", "#2563eb", "#dc2626", "#d97706", "#9333ea", "#0891b2", "#db2777"];
const svg = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${c}"/></svg>`;
const projects = (root) => { const mk = (n, i, source) => D.gitRepo(P.join(root, n), { "t3.json": "{}", ...(source ? { "index.html": `<html><head><link rel="icon" href="/brand/logo.svg"></head></html>`, "brand/logo.svg": svg(COLORS[i]) } : { "favicon.svg": svg(COLORS[i]) }) });
  return { ok: [mk("healthy-1", 0), mk("healthy-2", 1)], bad: [mk("blocked-1", 2), mk("blocked-2", 3), mk("blocked-3", 4), mk("blocked-4", 5, true), mk("blocked-5", 6, true)] }; };
const timed = async (f, ms) => { const t = performance.now(); const r = await Promise.race([f().catch((e) => `error ${String(e).slice(0, 80)}`), sleep(ms).then(() => "NO ANSWER")]); return { r, ms: Math.round(performance.now() - t) }; };
const pages = async (origin, n = 4) => { let ok = 0, max = 0; for (let i = 0; i < n; i++) { const t = await timed(async () => { const r = await fetch(`${origin}/index.html`, { signal: AbortSignal.timeout(3000) }); await r.arrayBuffer(); return r.status; }, 3200); if (typeof t.r === "number") ok++; max = Math.max(max, t.ms); if (i === 0 && typeof t.r === "number" && t.r !== 200) out(`${L} page status ${t.r}`); } return `${ok}/${n} pages, slowest ${max} ms`; };
let id = 0;
const connect = async (origin, tok) => {
  const { ticket } = await (await fetch(`${origin}/api/auth/websocket-ticket`, { method: "POST", headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(4000) })).json();
  const w = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=${ORCHESTRATION_PROTOCOL_VERSION}&wsTicket=${encodeURIComponent(ticket)}`), wait = new Map();
  w.onmessage = (m) => { for (const x of [JSON.parse(m.data)].flat()) if (x._tag === "Exit") { wait.get(String(x.requestId))?.(x.exit); wait.delete(String(x.requestId)); } };
  await new Promise((r, j) => { w.onopen = r; w.onerror = () => j(new Error("ws")); setTimeout(() => j(new Error("ws timeout")), 5000); });
  return { close: () => w.close(), call: (tag, payload, ms = 4000) => new Promise((r) => { const i = String(++id), s = performance.now(), done = (x) => r({ r: typeof x === "string" ? x : x?._tag, x, ms: Math.round(performance.now() - s) }); wait.set(i, done); setTimeout(() => done("NO ANSWER"), ms); w.send(JSON.stringify({ _tag: "Request", id: i, tag, payload, headers: [] })); }) };
};
const icon = (c, d, ms) => c.call("assets.createUrl", { resource: { _tag: "project-favicon", cwd: d } }, ms), show = (x) => `${x.r} ${x.ms} ms`;
const good = (r) => r.filter((x) => x.r === "Success" && !/fallback/i.test(JSON.stringify(x.x))).length;
it("blocked project files", async () => {
  D.os(); D.build(L); const lock = await locker();
  try {
    if (L.endsWith("delta")) { const root = D.tmp("delta"), home = P.join(root, "home"); let srv = await startServer(home);
      const add = async (p) => { const r = await cli(home, ["project", "add", p]); if (r.code) throw new Error(r.stdout + r.stderr); };
      const tok = (await cli(home, ["auth", "session", "issue", "--token-only"])).stdout.trim();
      const names = (x) => (x.r === "Success" ? decodeURIComponent(JSON.stringify(x.x).match(/([^/"]+)"/g)?.find((s) => /svg|png|icns|fallback/i.test(s)) ?? JSON.stringify(x.x).slice(0, 160)) : x.r);
      const step = async (n, f) => { try { await f(); } catch (e) { out(`${L} STOPPED ${n}: ${String(e.stack ?? e).slice(0, 700)}`); await lock.free(); } };
      await step("slow", async () => { // every file takes 2.5 s to open, one holder per file
        const ps = []; for (let i = 0; i < 6; i++) { const p = D.gitRepo(P.join(root, `slow-${i + 1}`), { "t3.json": "{}", "favicon.svg": svg(COLORS[i]) }); await add(p); ps.push(p); }
        const files = ps.flatMap((p) => [P.join(p, "t3.json"), P.join(p, "favicon.svg")]), locks = []; for (const f of files) { const l = await locker(); const h = await l.hold([f]); if (h[0] !== "held") throw new Error(`${f} ${h}`); locks.push(l); }
        let over = false; const opened = []; const loops = locks.map(async (l) => { while (!over) { if (Number(await l.waiting()) > 0) { await sleep(2500); await l.free(); opened.push(Date.now()); return; } await sleep(50); } await l.free(); });
        const c = await connect(srv.origin, tok), t = Date.now(); const rs = ps.map((d) => icon(c, d, 60_000)); await sleep(3000); const pg = await pages(srv.origin); const r = await Promise.all(rs);
        out(`${L} slow: 6 healthy projects, each file opens after 2.5 s: ${good(r)} of 6 icons, answers after ${r.map((x) => `${x.r} ${x.ms}`).join(", ")} ms, meanwhile ${pg}, ${opened.length} slow opens`); over = true; await Promise.all(loops); locks.forEach((l) => l.stop());
        await sleep(500); const r2 = await Promise.all(ps.map((d) => icon(c, d, 15_000))); out(`${L} slow: asked again with fast files ${good(r2)} of 6`); c.close(); });
      await step("cached", async () => { // t3.json names custom.svg; asked while another read is overdue
        const blocked = D.gitRepo(P.join(root, "stuck"), { "t3.json": "{}", "favicon.svg": svg(COLORS[2]) }), one = D.gitRepo(P.join(root, "named-with-favicon"), { "t3.json": JSON.stringify({ iconPath: "custom.svg" }), "custom.svg": svg(COLORS[4]), "public/favicon.svg": svg(COLORS[0]) }), two = D.gitRepo(P.join(root, "named-only"), { "t3.json": JSON.stringify({ iconPath: "custom.svg" }), "custom.svg": svg(COLORS[4]) }); await add(blocked);
        out(`${L} cached: ${await lock.hold([P.join(blocked, "favicon.svg")])}`); const c = await connect(srv.origin, tok); const b = await icon(c, blocked, 15_000); out(`${L} cached: blocked icon ${show(b)}`); await add(one); await add(two);
        const during = [await icon(c, one, 15_000), await icon(c, two, 15_000)]; out(`${L} cached: while overdue ${during.map((x) => `${names(x)} ${x.ms} ms`).join(" | ")}, ${await pages(srv.origin)}`); await lock.free(); await sleep(1500);
        const after = [await icon(c, one, 15_000), await icon(c, two, 15_000), await icon(c, blocked, 15_000)]; out(`${L} cached: after unblocking, public/favicon.svg + iconPath -> ${names(after[0])} | iconPath only -> ${names(after[1])} | blocked one -> ${names(after[2])}`); c.close(); });
      await step("icns", async () => { // the second read, when the .icns is served over http
        const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; }; const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
        const chunk = (t, d) => { const x = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([u32(d.length), x, u32(crc(x))]); }; const z = await import("node:zlib"); const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(128 * 3, 0x55)]);
        const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", Buffer.concat([u32(128), u32(128), Buffer.from([8, 2, 0, 0, 0])])), chunk("IDAT", z.deflateSync(Buffer.concat(Array(128).fill(row)))), chunk("IEND", Buffer.alloc(0))]), icns = Buffer.concat([Buffer.from("icns"), u32(png.length + 16), Buffer.from("ic07"), u32(png.length + 8), png]);
        const ps = []; for (let i = 0; i < 5; i++) { const p = D.gitRepo(P.join(root, `mac-app-${i + 1}`), { "AppIcon.icns": icns }); await add(p); ps.push(p); } const c = await connect(srv.origin, tok), r = await Promise.all(ps.map((d) => icon(c, d, 15_000)));
        const url = (x) => { const s = JSON.stringify(x.x).match(/"(?:relativeUrl|url)":"([^"]+)"/)?.[1]; if (!s) throw new Error(`no url ${JSON.stringify(x.x).slice(0, 300)}`); return new URL(s, srv.origin).href; };
        const get = (u, ms) => timed(async () => { const q = await fetch(u, { signal: AbortSignal.timeout(ms) }); return `${q.status} ${q.headers.get("content-type")} ${(await q.arrayBuffer()).byteLength} B`; }, ms + 200), g = (x) => `${x.r} ${x.ms} ms`;
        const urls = r.map(url); out(`${L} icns: nothing blocked ${good(r)} of 5, served ${g(await get(urls[0], 4000))}`); out(`${L} icns: ${await lock.hold(ps.map((p) => P.join(p, "AppIcon.icns")))}`);
        const served = urls.map((u) => get(u, 14_000)); await sleep(700); const f = await c.call("projects.readFile", { cwd: ps[0], relativePath: "README.md" }); out(`${L} icns: 5 blocked .icns being served: ${await pages(srv.origin)}, healthy file ${show(f)}, waiting files ${await lock.waiting()}`);
        out(`${L} icns: the five answers ${(await Promise.all(served)).map(g).join(", ")}, then ${await pages(srv.origin)}`); await lock.free(); await sleep(1500); out(`${L} icns: after unblocking ${(await Promise.all(urls.map((u) => get(u, 8000)))).map(g).join(", ")}`); c.close(); });
      await srv.stop(); return; }
    if (L.endsWith("api")) { const root = D.tmp("api"), home = P.join(root, "home"), { ok, bad } = projects(root); let srv = await startServer(home);
      for (const p of [...ok, ...bad]) { const r = await cli(home, ["project", "add", p]); if (r.code) throw new Error(r.stdout + r.stderr); }
      const tok = (await cli(home, ["auth", "session", "issue", "--token-only"])).stdout.trim();
      { const c = await connect(srv.origin, tok), r = await Promise.all([...ok, ...bad].map((d) => icon(c, d))); out(`${L} nothing blocked: ${good(r)} of 7 icons, ${await pages(srv.origin)}, sample ${JSON.stringify(r[0].x).slice(0, 200)}`); c.close(); }
      const sets = { "icon files": bad.slice(0, 3).map((d) => P.join(d, "favicon.svg")).concat(bad.slice(3).map((d) => P.join(d, "brand/logo.svg"))), "icon source files": bad.slice(3).map((d) => P.join(d, "index.html")), "t3.json": bad.map((d) => P.join(d, "t3.json")) };
      for (const [name, files] of Object.entries(sets)) { try {
        await srv.stop(); out(`${L} ${name}: ${JSON.stringify(await lock.hold(files.map((f) => P.normalize(f))))}, opened by others before the start ${await lock.waiting()}`);
        const st = files.map((f) => FS.statSync(f).size > 0).every(Boolean); srv = await startServer(home); out(`${L} ${name}: stat answers ${st}, server is up, files with a waiting reader ${await lock.waiting()}`);
        for (let n = 1; n <= 3; n++) { let c; try { c = await connect(srv.origin, tok); } catch (e) { out(`${L} ${name}: client ${n} CANNOT CONNECT ${e.message}, ${await pages(srv.origin)}, waiting files ${await lock.waiting()}`); continue; }
          for (const d of bad) void icon(c, d); await sleep(500); const [f, s] = await Promise.all([c.call("projects.readFile", { cwd: ok[0], relativePath: "t3.json" }), c.call("workspace.scanFolders", { workspaceRoot: ok[1] })]);
          out(`${L} ${name}: client ${n}: ${await pages(srv.origin)}, healthy file ${show(f)}, healthy folder scan ${show(s)}, waiting files ${await lock.waiting()}`);
          if (n === 3) out(`${L} ${name}: healthy icon, long wait ${show(await icon(c, ok[0], 14_000))}, again ${show(await icon(c, ok[0]))}, then ${await pages(srv.origin)}`); c.close(); await sleep(300); }
        out(`${L} ${name}: ${await lock.free()}`); await sleep(1500); const c = await connect(srv.origin, tok), r = await Promise.all([...ok, ...bad].map((d) => icon(c, d, 12_000))); out(`${L} ${name}: after unblocking, same server, ${good(r)} of 7 icons, ${await pages(srv.origin)}`); c.close();
      } catch (e) { out(`${L} STOPPED ${name}: ${String(e.stack ?? e).slice(0, 700)}`); await lock.free(); } }
      await srv.stop(); return; }
    // The desktop app itself: start it while the five projects are blocked and use a healthy one.
    const root = D.tmp("app"), { ok, bad } = projects(root), set = { providerInstances: D.acp() }; let a = await D.launch(root, set); await a.onboarded();
    for (const p of [...ok, ...bad]) D.addProject(a.home, p); for (const p of [...ok, ...bad]) await D.thread(a.home, p, "hello", `Thread in ${P.basename(p)}`); await sleep(1000); await a.page.reload(); await sleep(5000);
    const begin = a.page.getByRole("button", { name: "Start", exact: true }); if (await begin.count()) { await begin.click(); await sleep(3000); } await sleep(8000);
    const imgs = (page) => page.evaluate(() => [...document.querySelectorAll("img")].map((i) => i.src).filter((s) => /^data:image\/svg|\/api\/assets|favicon|logo\.svg/.test(s)).length);
    out(`${L} app, nothing blocked: ${await imgs(a.page)} project icons on screen`); await D.shot(a.page, "app-1-nothing-blocked");
    out(`${L} icon cache ${JSON.stringify(await a.page.evaluate(async () => { const n = (await indexedDB.databases()).map((d) => d.name).filter((x) => /favicon/.test(x)); for (const x of n) await new Promise((r) => { const q = indexedDB.open(x); q.onsuccess = () => { const db = q.result, s = [...db.objectStoreNames]; if (!s.length) return r(0); const t = db.transaction(s, "readwrite"); for (const y of s) t.objectStore(y).clear(); t.oncomplete = () => { db.close(); r(0); }; }; q.onerror = () => r(0); }); return n; }))} emptied`); const pid = a.app.process().pid; await a.close(); CP.spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"]); await sleep(2500);
    const files = bad.flatMap((d, i) => [i < 3 ? "favicon.svg" : "index.html", "t3.json"].map((f) => P.join(d, f))); out(`${L} app: ${JSON.stringify(await lock.hold(files))}`);
    const home = a.home, runtime = P.join(home, "userdata", "server-runtime.json"); FS.rmSync(runtime, { force: true }); const t0 = Date.now();
    const app = await D.pw()._electron.launch({ executablePath: D.electronExe(), args: ["dist-electron/main.cjs"], cwd: D.desktop, env: D.cleanEnv({ T3CODE_HOME: home, T3CODE_DESKTOP_USER_DATA_DIR: P.join(root, "ud"), T3CODE_DISABLE_AUTO_UPDATE: "true" }), timeout: 120_000 }); a = { app };
    try { const page = await app.firstWindow({ timeout: 90_000 }); const row = page.getByText("Thread in healthy-1").first(); let seen = true; await row.waitFor({ timeout: 60_000 }).catch(() => (seen = false)); out(`${L} app started while blocked: thread list ${seen ? `after ${Date.now() - t0} ms` : "NOT SHOWN in 60 s"}`); await sleep(12_000);
      const origin = FS.existsSync(runtime) ? JSON.parse(FS.readFileSync(runtime, "utf8")).origin : null; out(`${L} app while blocked: ${origin ? await pages(origin, 12) : "no server"}, ${await imgs(page)} project icons, waiting files ${await lock.waiting()}`); await D.shot(page, "app-2-blocked");
      if (seen) { try { await row.click({ timeout: 8000 }); await sleep(1500); const box = page.locator('[contenteditable="true"]').first(); await box.click({ timeout: 8000 }); await page.keyboard.type("are you there"); const before = (await D.text(page)).split("Step 1 of 1").length; const t = Date.now(); await page.keyboard.press("Enter"); const ans = await D.until(async () => (await D.text(page)).split("Step 1 of 1").length > before, 25_000); out(`${L} app while blocked: message in a healthy project ${ans ? `answered after ${Date.now() - t} ms` : "NOT ANSWERED in 25 s"}`); } catch (e) { out(`${L} app while blocked: message could not be sent ${String(e).slice(0, 300)}`); } await D.shot(page, "app-3-blocked-message"); }
      await lock.free(); await sleep(2500); await page.reload(); await sleep(12_000); out(`${L} app after unblocking and a reload: ${await imgs(page)} project icons`); await D.shot(page, "app-4-unblocked");
    } finally { D.killTree(a); }
  } finally { await lock.free(); lock.stop(); }
}, 1_500_000);
