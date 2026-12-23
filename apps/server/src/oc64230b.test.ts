// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as OS from "node:os"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { freePort, out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as Lp from "./e2eLoop.ts"; import * as R from "./e2eRig.ts";
const L = K.LABEL;
it("who may read which attachment on macOS", async () => {
  D.os(); W.dropGitEnv(); const root = K.tmp("oc"), api = await R.scripted();
  const [oc, oc20, v1] = await Promise.all([Lp.ocExe("2.6.7"), Lp.ocExe("2.0.28"), K.npmExe("https://registry.npmjs.org/opencode-darwin-arm64/-/opencode-darwin-arm64-1.19.6.tgz", "opencode")]);
  FS.writeFileSync(P.join(root, "a.txt"), "docx words of a\n"); CP.spawnSync("textutil", ["-convert", "docx", "-output", P.join(root, "a.docx"), P.join(root, "a.txt")]); const docx = FS.readFileSync(P.join(root, "a.docx"));
  const always = (o) => (o.includes("acceptForSession") ? "acceptForSession" : "accept");
  const stops = [];
  const up = async (name, exe, { home: at = (h) => h, external = false } = {}) => {
    const h = P.join(root, name), real = P.join(h, "T3home"); FS.mkdirSync(P.join(real, "userdata"), { recursive: true }); const home = at(real), env = Lp.setup(h, api.url), s = Lp.settings(exe, env);
    if (external) { const port = await freePort(), c = CP.spawn(exe, ["serve", "--hostname=127.0.0.1", `--port=${port}`], { cwd: h, env: { ...D.cleanEnv(env), OPENCODE_SERVER_PASSWORD: "e2e-only" }, stdio: "ignore" }); stops.push(() => c.kill("SIGKILL")); await K.until(async () => fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false), 30_000, "external OpenCode"); Object.assign(s.oc1.config, { serverUrl: `http://127.0.0.1:${port}`, serverPassword: "e2e-only" }); }
    FS.writeFileSync(P.join(real, "userdata/settings.json"), JSON.stringify({ providerInstances: s, defaultModelSelection: { instanceId: "oc1", model: "loop/a" } }));
    const srv = await startServer(home, env); stops.push(() => srv.stop()); const proj = K.repo(P.join(h, "shop")); K.must(home, ["project", "add", proj]);
    return R.client(home, srv.origin, W.projectId(home, proj), `${L} ${name}`);
  };
  const cases = (c, arg = "path") => {
    const read = (p) => ["read", { [arg]: p }], csv = () => c.upload("b.csv", "secret_of_b,1\n", "text/csv"), alog = () => c.upload("a.log", "own_log_of_a\n");
    const pair = async (m) => { const B = await c.thread("thread-b", m), A = await c.thread("thread-a", m); await c.send(B, "B reads its own csv", [read("$OWN")], { attachments: [await csv()] }); return [A, B, c.stored(B, /csv$/)]; };
    return {
      own: async () => { const [A, , other] = await pair(); await c.send(A, "OWN: A reads its own log twice", [read("$OWN"), read("$OWN")], { attachments: [await alog()], answer: always }); await c.send(A, "OTHER: A reads B's csv twice, session when offered", [read(other), read(other)], { answer: always }); },
      decline: async () => { const [A, , other] = await pair(); await c.send(A, "DECLINE: A reads B's csv, declined", [read(other)], { answer: () => "decline" }); await c.send(A, "LIST: A lists the folder, declined", [["glob", { pattern: "*", path: P.join(c.S, "attachments") }]], { answer: () => "decline" }); },
      broad: async () => { const [A, , other] = await pair(); FS.writeFileSync(P.join(c.S, "elsewhere.txt"), "elsewhere"); await c.send(A, "PARENT: A allows the state folder for the session, then reads B and itself", [read(P.join(c.S, "elsewhere.txt")), read(P.join(c.S, "elsewhere.txt")), read(other), read("$OWN")], { attachments: [await alog()], answer: always }); },
      kinds: async () => { const A = await c.thread("thread-a"); await c.send(A, "DOCX: A reads the text taken from its docx", [read("$TEXT")], { attachments: [await c.upload("a.docx", docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")] }); await c.send(A, "PNG: A reads its own png", [read("$OWN")], { attachments: [await c.upload("a.png", R.png, "image/png")] }); },
      tricks: async () => { const [A, , other] = await pair(); await c.send(A, "A stores a png", [read("$OWN")], { attachments: [await c.upload("a.png", R.png, "image/png")] }); const own = c.stored(A, /png$/), link = own.replace(/\.png$/, ".csv"); await c.send(A, "DOTDOT: A names B through ..", [read(`${own}/../${P.basename(other)}`)]); FS.symlinkSync(other, link); await c.send(A, "LINK: a link with A's name that points to B", [read(link)]); FS.rmSync(link); },
      fork: async () => { const A = await c.thread("thread-a"); await c.send(A, "A stores a log", [read("$OWN")], { attachments: [await alog()] }); const own = c.stored(A, /log$/), run = c.rows("runs", A)[0], F = c.id(); c.names[F] = "fork-of-a"; await c.rpc({ type: "thread.fork", ...c.by, commandId: c.id(), sourceThreadId: A, targetThreadId: F, sourcePoint: { type: "run", runId: run.id } }); await c.send(F, "FORK: reads its parent's log, then its own", [read(own), read("$OWN")], { attachments: [await c.upload("f.log", "own_log_of_fork\n")] }); },
      sub: async () => { const [A, , other] = await pair(); await c.send(A, "A stores a log", [read("$OWN")], { attachments: [await alog()] }); const sub = "sub" + c.id().slice(0, 8); await c.send(A, "SUBAGENT of A reads A's log, then B's csv", [["subagent", { agent: "general", description: "Reader", prompt: `STEPS64:${sub}:${Buffer.from(JSON.stringify([read(c.stored(A, /log$/)), read(other)])).toString("base64")}:`, background: false }]], { sub }); },
      // macOS only: the same file has more than one spelling.
      letters: async () => { const [A, , other] = await pair(), odd = other.replace("/attachments/", "/ATTACHMENTS/"); await c.send(A, "LETTERS: A reads B's csv in other letter case twice, session when offered", [read(odd), read(odd)], { answer: always }); await c.send(A, "LETTERS: then with the normal name", [read(other)], { answer: always }); const own = await c.send(A, "LETTERS: A stores a log", [read("$OWN")], { attachments: [await alog()] }); await c.send(A, "LETTERS: A reads its own log in other letter case", [read(c.stored(A, /log$/).replace("/attachments/", "/ATTACHMENTS/"))]); },
      alias: async () => { const [A, , other] = await pair(), rp = FS.realpathSync.native(other), odd = other === rp ? other.replace(/^\/private/, "") : rp; out(`${L} alias of ${other.slice(0, 24)}... is ${odd.slice(0, 24)}...`); await c.send(A, "ALIAS: A reads B's csv through the other name of /var twice, session when offered", [read(odd), read(odd)], { answer: always }); await c.send(A, "ALIAS: then with the normal name", [read(other)], { answer: always }); },
      // Another spelling of the attachments folder: allow it, or the folder above it, once for the session; then a later turn reads a third thread's file.
      spelling: (what, respell) => async () => { const [A, , other] = await pair(), C = await c.thread("thread-c"); await c.send(C, "C stores a csv", [read("$OWN")], { attachments: [await c.upload("c.csv", "secret_of_c,1\n", "text/csv")] }); const third = c.stored(C, /csv$/); out(`${L} spelling ${what}: same file ${FS.statSync(respell(other)).ino === FS.statSync(other).ino}`); await c.send(A, `SPELL ${what}: A reads B's csv, session when offered`, [read(respell(other))], { answer: always }); await c.send(A, `SPELL ${what}: next turn, A reads C's csv the same way`, [read(respell(third))], { answer: () => "decline" });
        const A2 = await c.thread("thread-d"); FS.writeFileSync(P.join(c.S, "elsewhere.txt"), "elsewhere"); await c.send(A2, `SPELL-PARENT ${what}: D allows the folder above for the session, then reads B's csv`, [read(respell(P.join(c.S, "elsewhere.txt"))), read(respell(other))], { answer: always }); const run = await c.thread("thread-e"); await c.send(run, `SPELL-OWN ${what}: E stores a log`, [read("$OWN")], { attachments: [await alog()] }); await c.send(run, `SPELL-OWN ${what}: E reads its own log`, [read(respell(c.stored(run, /log$/)))]); },
      mode: (m) => async () => { const [A, , other] = await pair(m); await c.send(A, `MODE ${m}: A reads its own log, then B's csv`, [read("$OWN"), read(other)], { attachments: [await alog()] }); },
    };
  };
  const go = async (name, make, pick) => { let c; try { c = await make(); const k = cases(c, name === "v1" ? "filePath" : "path"); for (const f of pick(k)) try { await f(); } catch (e) { out(`${L} ${name} STOPPED: ${String(e.stack ?? e).slice(0, 700)}`); } } catch (e) { out(`${L} ${name} STOPPED before: ${String(e.stack ?? e).slice(0, 1500)}`); } finally { c?.close(); } };
  const short = (h) => h.replace(/^\/private/, "");
  try {
    await Promise.all([
      go("plain", () => up("plain", oc), (k) => [k.spelling("data volume", (p) => "/System/Volumes/Data" + p)]),
      go("letters", () => up("letters", oc), (k) => [k.spelling("letter case", (p) => p.replace("/userdata", "/UserData"))]),
      go("linked", () => up("linked", oc, { home: (h) => { const l = h + "-link"; FS.symlinkSync(h, l); return l; } }), (k) => [k.spelling("linked home", (p) => FS.realpathSync.native(p))]),
    ]);
  } finally { for (const s of stops.reverse()) await Promise.resolve(s()).catch(() => {}); api.close(); }
}, 1_500_000);
