// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, PART = L.split("-")[1], HELD = PART === "held", COMPOSER = '[contenteditable="true"]', TERM = "setup-install";
const acp = { e2e: { driver: "acpRegistry", displayName: "E2E", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eAgent.mjs")] } } };
it("late setup output after a terminal clear on Windows", async () => {
  D.os(); W.dropGitEnv(); for (const k of Object.keys(process.env)) if (/^(PSModulePath|PSExecutionPolicyPreference)$/i.test(k)) delete process.env[k];
  if (HELD) { const f = P.join(D.server, "src/project/ProjectSetupScriptRunner.ts"), s = FS.readFileSync(f, "utf8"), a = "return Effect.forEach(lines, handleLine, { discard: true }).pipe("; if (s.split(a).length !== 2) throw new Error("anchor"); FS.writeFileSync(f, s.replace(a, () => 'return Effect.sleep("200 millis").pipe(Effect.andThen(Effect.forEach(lines, handleLine, { discard: true })),')); out(`${L} setup watcher waits 200 ms on this server`); }
  const root = K.tmp("clear"), proj = K.repo(P.join(root, "acme")), js = P.join(root, "install.mjs"), stop = P.join(root, "stop.txt");
  FS.writeFileSync(js, HELD
    ? `import fs from "node:fs"; const z = (ms) => new Promise((r) => setTimeout(r, ms)); let n = 0; while (!fs.existsSync(${JSON.stringify(stop)})) { n++; console.log("round " + n + " resolving packages"); await z(50); console.log(Array.from({ length: 8 }, (_, i) => "round " + n + " install step " + (i + 1)).join("\\n")); await z(3500); } console.log("install stopped"); process.exit(3);`
    : `import fs from "node:fs"; const z = (ms) => new Promise((r) => setTimeout(r, ms)); let n = 0; while (!fs.existsSync(${JSON.stringify(stop)})) { n++; const t = Date.now(); let i = 0; while (Date.now() - t < 260) { console.log("round " + n + " install step " + ++i); await z(2); } await z(1000); } console.log("install stopped"); process.exit(3);`);
  const settings = { providerInstances: acp, defaultProjectScripts: [{ id: "install", name: "Install", command: `node "${js}"`, icon: "configure", runOnWorktreeCreate: true }] };
  D.build(L); const a = await D.launch(root, settings), { page } = a; page.setDefaultTimeout(15_000);
  let tid = "", cleared = 0, newer = 0, late = null, outs = 0, bytes = 0, first = 0;
  page.on("websocket", (s) => s.on("framereceived", (f) => { let m; try { m = JSON.parse(String(f.payload)); } catch { return; } for (const x of [m].flat()) for (const v of x.values ?? []) { if (v?.terminalId !== TERM || v.threadId !== tid) continue; if (v.type === "output") { outs++; bytes += v.data.length; first ||= Date.now(); if (v.sequence > cleared) newer++; else late = { clear: cleared, output: v.sequence, bytes: v.data.length, text: (v.data.match(/round \d+ [a-z ]+\d*/) ?? [""])[0] }; } if (v.type === "cleared") { cleared = v.sequence; newer = 0; late = null; } } }));
  const screen = async () => (await page.evaluate(() => [...document.querySelectorAll("[data-terminal-owner] .sr-only")].map((e) => e.textContent).join("\n"))).replace(/\s+/g, " ").trim().slice(-260) || "EMPTY";
  const step = (n, f) => K.part(page, n, f);
  try {
    await a.onboarded(); await K.size(a, 1100, 720); K.must(a.home, ["project", "add", proj]);
    let ws = await W.connect(a.home, a.state().origin); const pid = W.projectId(a.home, FS.realpathSync.native(proj)); const clear = () => ws.call("terminal.clear", { threadId: tid, terminalId: TERM });
    tid = W.uid(); await W.launch(ws, pid, { threadId: tid, title: "Install demo", provider: "e2e", model: "reply-1" }); await K.until(() => W.worktree(a.home, tid), 60_000, "worktree"); await a.go(`#/${a.environmentId}/${tid}`); await page.locator(COMPOSER).first().waitFor(); await sleep(2500);
    const open = async () => { if (await page.locator("[data-terminal-owner]").count()) return; await page.getByRole("button", { name: "Open terminal", exact: true }).filter({ hasText: "Open terminal" }).last().click(); await sleep(3000); };
    await open(); await K.until(() => outs > 0, 30_000, "setup output"); out(`${L} terminal open, outputs ${outs}, screen: ${await screen()}`); await K.shot(page, "open");
    await step("clears", async () => {
      let n = 0, wrong = 0, last = 0, back = 0, clean = 0; const end = Date.now() + (HELD ? 45_000 : 200_000), want = HELD ? 4 : 5;
      while (Date.now() < end && back < want) {
        let q = -1; while (bytes !== q) { q = bytes; await sleep(HELD ? 700 : 250); } first = 0; await K.until(() => first, 15_000, "next burst"); if (!HELD) await sleep(Math.random() * 270);
        await clear(); n++; q = -1; await sleep(100); while (bytes !== q) { q = bytes; await sleep(HELD ? 700 : 250); }
        if (late) wrong++; if (newer) { last++; continue; }
        const text = await screen(); if (late) { back++; out(`${L} RESULT old output after the clear, nothing newer: ${JSON.stringify(late)} | screen: ${text}`); if (back <= 2) await K.shot(page, `late-${back}`); } else if (clean++ < 2) { out(`${L} clear with nothing after it | screen: ${text}`); }
      }
      out(`${L} RESULT ${n} clears, ${wrong} with old output delivered after the clear, ${last} followed by newer output, ${back} of the quiet ones with old output, ${clean} quiet and clean`);
    });
    await step("next round still prints", async () => { await clear(); const o = outs; await K.until(() => outs > o && newer > 0, 15_000, "newer output"); await sleep(900); out(`${L} RESULT output printed after a clear shows: ${await screen()}`); await K.shot(page, "newer"); });
    const typeIn = async (s) => { await page.locator("[data-terminal-owner] canvas").first().click(); await page.keyboard.type(s, { delay: 15 }); await page.keyboard.press("Enter"); await sleep(2500); };
    await step("typing", async () => { FS.writeFileSync(stop, ""); await sleep(6000); out(`${L} script ended: ${await screen()}`); await typeIn("echo before-clear"); out(`${L} typed: ${await screen()}`); await clear(); await sleep(1200); out(`${L} RESULT idle shell after a clear: ${await screen()}`); await K.shot(page, "idle-clear"); await typeIn("echo after-clear"); out(`${L} RESULT typed after the clear: ${await screen()}`); await K.shot(page, "typed"); await page.locator("[data-terminal-owner] canvas").first().click(); await page.keyboard.press("Control+l"); await sleep(1500); out(`${L} RESULT neighbor Ctrl+L: ${await screen()}`); await typeIn("echo after-ctrl-l"); out(`${L} RESULT typed after Ctrl+L: ${await screen()}`); });
    await step("reload", async () => { await clear(); await sleep(500); await typeIn("echo kept-line"); await page.reload(); await sleep(5000); await open(); await sleep(1500); out(`${L} RESULT reload after a clear: ${await screen()}`); await typeIn("echo after-reload"); out(`${L} RESULT typed after the reload: ${await screen()}`); await K.shot(page, "reload"); });
    await step("server restart", async () => { await clear(); await sleep(500); const p = a.state().pid; ws.close(); process.kill(p, "SIGKILL"); await K.until(() => { try { return a.state().pid !== p; } catch { return false; } }, 60_000, "new server"); await sleep(9000); await open(); out(`${L} server ${p} -> ${a.state().pid}, screen: ${await screen()}`); await typeIn("echo after-server-restart"); out(`${L} RESULT typed after a clear and a server restart: ${await screen()}`); await K.shot(page, "restarted"); });
    out(`${L} done`);
  } finally { FS.writeFileSync(stop, ""); await a.close(); }
}, 1_200_000);
