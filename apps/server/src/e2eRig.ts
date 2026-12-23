// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path";
import { out, sleep } from "./e2eSrv.ts"; import * as K from "./e2eKit.ts"; import * as M from "./e2eMore.ts"; import * as W from "./e2eWs.ts"; import * as Lp from "./e2eLoop.ts";
export const log = [];
export let uiOther = { path: "" };
const nice = (t) => /other thread/.test(t) ? `STEPS:ui:${JSON.stringify([["read", { path: uiOther.path }]])}:END` : /deploy log/.test(t) ? `${t} STEPS:ui:[["read",{"path":"$OWN"}]]:END` : t;
/** Scripted model: the last user message carries STEPS:<key>:<json [tool,args][]>:END. $OWN and $TEXT become the saved path and the extracted text path. */
export const scripted = () => Lp.model((m) => {
  const iu = m.findLastIndex((x) => x.role === "user" && /STEPS(64)?:|deploy log|other thread/.test(Lp.txt(x.content))); if (iu < 0) return { say: "Hello." };
  const t = nice(Lp.txt(m[iu].content)), r = t.match(/STEPS:(\w+):([\s\S]*?):END/) ?? t.match(/STEPS64:(\w+):([\w+/=]+):/); if (!r) return { say: "Hello." };
  const own = Lp.txt(m[iu].content).match(/saved at: (.*?)(?: \(text extracted to: (.*?)\))?\]/), steps = JSON.parse((r[0].startsWith("STEPS64") ? Buffer.from(r[2], "base64").toString() : r[2]).replaceAll("$OWN", own?.[1] ?? "").replaceAll("$TEXT", own?.[2] ?? "")), done = m.slice(iu + 1).filter((x) => x.role === "tool");
  if (done.length) log.push({ key: r[1], n: done.length, call: steps[done.length - 1], result: Lp.txt(done.at(-1).content).slice(0, 260) });
  return steps[done.length] ? { call: steps[done.length] } : { say: r[1] === "ui" ? "The deploy finished in 42 seconds with no errors." : `DONE ${r[1]}` };
});
export const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
/** One T3 server seen as a client: real uploads, real turns, answers to approvals. */
export async function client(home, origin, projectId, tag) {
  const ws = await W.connect(home, origin), q = M.db(home), S = P.join(home, "userdata"), names = {}, id = W.uid, by = { createdBy: "user", creationSource: "web" }, modelSelection = { instanceId: "oc1", model: "loop/a" };
  await K.until(async () => ((await ws.call("server.getConfig", {})).providers ?? []).find((x) => x.instanceId === "oc1" && x.version && x.status === "ready"), 60_000).then((p) => out(`${tag} provider ${JSON.stringify(p && { status: p.status, version: p.version })}`));
  const real = FS.realpathSync.native(S), short = (s) => String(s).replaceAll(real, "<real state>").replaceAll(S, "<state>").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (u) => names[u.toLowerCase()] ?? u.slice(0, 4)).replace(/\s*\n\s*/g, " | ");
  const rpc = (p) => ws.call("orchestration.dispatchCommand", p), rows = (t, th) => W.recs(home, t, th);
  const upload = async (name, body, mimeType = "text/plain") => { const b = typeof body === "string" ? Buffer.from(body) : body, type = mimeType.startsWith("image/") ? "image" : "file", u = await ws.call("attachments.createUploadUrl", { type, name, mimeType, sizeBytes: b.length }); const r = await fetch(origin + u.relativeUrl, { method: "POST", body: b, headers: { "content-type": mimeType } }); if (!r.ok) throw new Error(`upload ${r.status} ${await r.text()}`); return { type, id: u.attachmentId, name, mimeType, sizeBytes: b.length }; };
  const thread = async (label, mode = "approval-required") => { const t = id(); names[t] = label; await rpc({ type: "thread.create", ...by, commandId: id(), threadId: t, projectId, title: label, titleRenamed: true, modelSelection, runtimeMode: mode, interactionMode: "default", branch: null, worktreePath: null }); return t; };
  const stored = (t, re) => FS.readdirSync(P.join(S, "attachments")).filter((f) => f.startsWith(t) && re.test(f)).map((f) => P.join(S, "attachments", f))[0];
  const send = async (t, label, steps, { attachments = [], answer = () => "accept", sub } = {}) => {
    const key = "k" + id().slice(0, 8), before = rows("runs", t).length, seen = new Set(rows("runtime_requests", t).map((r) => r.id)), L = []; let nth = 0;
    await rpc({ type: "message.dispatch", ...by, commandId: id(), threadId: t, messageId: id(), text: `STEPS:${key}:${JSON.stringify(steps)}:END`, attachments, dispatchMode: { type: "start_immediately" }, modelSelection });
    const end = Date.now() + 75_000; let status = "TIMEOUT";
    while (Date.now() < end) {
      for (const r of rows("runtime_requests", t)) if (r.status === "pending" && !seen.has(r.id)) { seen.add(r.id); const item = rows("turn_items", t).find((i) => i.requestId === r.id), d = answer((item?.options ?? []).map((o) => o.decision), nth++); L.push(`ASKED ${item?.title}: ${item?.prompt} [${(item?.options ?? []).map((o) => o.label).join(" / ")}] -> ${d}`); await rpc({ type: "runtime-request.respond", commandId: id(), threadId: t, requestId: r.id, decision: d }); }
      const runs = rows("runs", t).toSorted((a, b) => a.ordinal - b.ordinal); if (runs.length > before && ["completed", "failed", "interrupted", "cancelled"].includes(runs.at(-1).status)) { status = runs.at(-1).status; break; } await sleep(120);
    }
    await sleep(300); const got = log.filter((x) => x.key === key || x.key === sub).map((x) => `${x.call[0]} got "${x.result.slice(0, 170)}"`);
    out(`${tag} ${label}: asked ${nth}, turn ${status}`); for (const l of [...L, ...got]) out(`${tag}    ${short(l).slice(0, 600)}`); return nth;
  };
  return { ws, S, real, names, rows, rpc, by, id, upload, thread, stored, send, short, close: () => ws.close() };
}
