// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { DatabaseSync } from "node:sqlite"; import { it } from "vite-plus/test"; import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("the main case in the desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("cancel"), proj = K.repo(P.join(root, "shop")), hold = P.join(root, "hold"); FS.mkdirSync(hold);
  const a = await D.launch(root, { providerInstances: D.acp(hold), defaultRuntimeMode: "approval-required" }, { E2E_HOLD: hold }); const { page } = a;
  try {
    D.deskCli(a.home, ["project", "add", proj]); await a.onboarded(); await K.size(a, 1200, 800);
    const start = (model) => K.start(a.home, proj, `Deploy the shop (${model})`, "e2e", model, "--title", `Deploy ${model}`), open = (id) => a.go(`#/${a.environmentId}/${id}`);
    const seen = async (n) => { const t = (await K.text(page)).split("\n").map((l) => l.trim()).filter((l) => /Stopped by|You stopped|Worked for|Run interrupted|Step \d+ of|Deploy part/.test(l)); out(`${L} ${n}: ${JSON.stringify([...new Set(t)].slice(0, 14))}`); await K.shot(page, n); };
    const set = (n) => FS.writeFileSync(P.join(hold, n), ""), free = (n) => FS.rmSync(P.join(hold, n), { force: true }), hit = (n) => K.until(() => FS.existsSync(P.join(hold, `${n}.hit`)), 20_000, `${n} held`), reset = () => { for (const f of FS.readdirSync(hold)) FS.rmSync(P.join(hold, f), { force: true }); };
    const db = (id) => { const d = new DatabaseSync(P.join(a.home, "userdata", "statev2.sqlite"), { readOnly: true }); try { const runs = d.prepare("SELECT * FROM orchestration_v2_projection_runs WHERE thread_id = ?").all(id).map((r) => { const p = JSON.parse(r.payload_json ?? "{}"); return { status: r.status, started: p.startedAt ?? r.started_at, ended: p.completedAt ?? r.completed_at, checkpoint: !!(p.checkpointId ?? r.checkpoint_id) }; }); return JSON.stringify({ now: new Date().toISOString(), runs, items: d.prepare("SELECT type, status FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type IN ('run_interrupt_request','run_interrupt_result','system_notice')").all(id).map((r) => `${r.type}:${r.status}`) }); } finally { d.close(); } };
    const stop = () => page.getByRole("button", { name: /^Stop generation/ }).filter({ visible: true }).first().click();
    const late = async () => { reset(); const id = await start("late-1"); await open(id); await K.until(async () => /Deploy part 1 is running/.test(await K.text(page)), 20_000, "late work"); await sleep(1000); return id; };
    await K.part(page, "silent", async () => { await open(await start("cancel-1")); await sleep(6000); await seen("own-cancel"); });
    await K.part(page, "tool", async () => { const id = await start("toolcancel-1"); await open(id); await sleep(6500); out(`${L} own cancel after a tool ${db(id)}`); await seen("own-cancel-tool"); });
    await K.part(page, "stop", async () => { const id = await start("work-600"); await open(id); await K.until(async () => /Step 4 of/.test(await K.text(page)), 20_000, "work"); await stop(); await sleep(4000); out(`${L} ordinary stop ${db(id)}`); await seen("user-stop"); });
    await K.part(page, "reply", async () => { await open(await start("reply-1")); await sleep(5000); await seen("plain-reply"); });
    await K.part(page, "late-capture", async () => { const id = await late(); set("stop"); set("capture"); await stop(); await hit("stop"); set("go1"); await hit("capture"); await sleep(1000); out(`${L} agent's cancel stored ${db(id)}`); free("stop"); await sleep(8000); out(`${L} Stop stored, checkpoint still held ${db(id)}`); await seen("late-capture-held"); free("capture"); await sleep(3000); out(`${L} checkpoint stored ${db(id)}`); await seen("late-capture-end"); await K.say(page, "Thanks, what is next?"); await K.until(async () => /Deploy part 2/.test(await K.text(page)), 20_000, "next turn"); set("go2"); await sleep(5000); out(`${L} after the next message ${db(id)}`); await seen("late-capture-next"); });
    reset();
  } finally { await a.close(); }
}, 900_000);
