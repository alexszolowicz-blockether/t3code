// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Http from "node:http";
import * as P from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "vite-plus/test";
import * as D from "./e2eDesk.ts";
import { out, sleep } from "./e2eSrv.ts";
const SHA = "2b8add1e769f5cd2366996ef17e08c7d6a7da4e9cace1dbb7bc9d14f00ac1e6f";
const URL_ = "https://lookaside.facebook.com/lookaside/muse/download/?channel=muse&version=1.5.4-R11531.1&file=muse-aarch64-macos";
const PORTS = { midreset: 9301, reset: 9302, dead: 9303, http502: 9304, cut: 9305, back: 9306, mixed: 9307, unreachable: 0 };
const hits = {}; let healed = false;
const api = (mode, port) => { let k = 0; const s = Http.createServer((q, r) => { q.resume().on("end", () => {
  if (q.method !== "POST") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ object: "list", data: [{ id: "muse-spark-1.2", object: "model" }] })); }
  hits[mode] = (hits[mode] ?? 0) + 1; const m = mode === "mixed" ? (k++ % 2 ? "http502" : "reset") : mode;
  if (m === "reset") return q.socket.resetAndDestroy();
  if (m === "http502") { r.writeHead(502, { "content-type": "text/plain" }); return r.end("upstream connect error: connect ECONNREFUSED 10.0.0.1:443"); }
  const id = "resp_" + Date.now(), mid = "msg_" + Date.now(), t = "The migration has three steps. "; let n = 0; r.writeHead(200, { "content-type": "text/event-stream" });
  const e = (type, d) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: n++, ...d })}\n\n`);
  e("response.created", { response: { id, object: "response", status: "in_progress", model: "muse-spark-1.2", output: [] } });
  e("response.output_item.added", { output_index: 0, item: { type: "message", id: mid, role: "assistant", status: "in_progress", content: [] } });
  e("response.content_part.added", { item_id: mid, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } });
  e("response.output_text.delta", { item_id: mid, output_index: 0, content_index: 0, delta: t });
  setTimeout(() => { if (m === "midreset" || (m === "back" && !healed)) return q.socket.resetAndDestroy(); if (m === "cut") return r.end();
    const item = { type: "message", id: mid, role: "assistant", status: "completed", content: [{ type: "output_text", text: t, annotations: [] }] };
    e("response.output_text.done", { item_id: mid, output_index: 0, content_index: 0, text: t }); e("response.output_item.done", { output_index: 0, item });
    e("response.completed", { response: { id, object: "response", status: "completed", model: "muse-spark-1.2", output: [item], usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 } } }); r.end(); }, 600);
}); }); s.listen(port, "127.0.0.1"); return s; };
it("muse", async () => {
  D.os(); const root = D.tmp("muse"), bin = P.join(root, "muse-bin"); const t0 = Date.now();
  D.sh("curl", ["-sSfL", "--retry", "3", "-o", bin, URL_]); FS.chmodSync(bin, 0o755);
  const sum = D.sh("shasum", ["-a", "256", bin]).split(" ")[0]; out(`muse download ${Math.round((Date.now() - t0) / 1000)} s checksum ${sum === SHA}`); if (sum !== SHA) throw new Error("checksum");
  const v = CP.spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 60_000 }); out(`muse version ${v.status} ${v.signal} ${(v.stdout + v.stderr).trim().slice(0, 200)}`);
  const servers = Object.entries(PORTS).filter(([k, p]) => p && k !== "dead").map(([k, p]) => api(k, p));
  const pi = {}; for (const [k, port] of Object.entries(PORTS)) { const f = P.join(root, "w-" + k), h = port ? `127.0.0.1:${port}` : "10.255.255.1:9";
    FS.writeFileSync(f, `#!/bin/bash\nexport META_API_KEY=placeholder\n[ "$1" = serve ] || exec '${bin}' "$@"\nshift\nexec '${bin}' serve --model muse-spark-1.2 -c 'endpoint_transport.base_url="http://${h}/v1"' -c 'endpoint_transport.auth="bearer"' "$@"\n`, { mode: 0o755 });
    pi["muse_" + k] = { driver: "muse", displayName: "Muse " + k, enabled: true, environment: [{ name: "META_API_KEY", value: "placeholder", sensitive: false }], config: { enabled: true, binaryPath: f } }; }
  const settings = { providerInstances: pi, defaultModelSelection: { instanceId: "muse_midreset", model: "muse-spark-1.2" } };
  D.build(D.LABEL); let a = await D.launch(root, settings); await a.onboarded(); a.page.setDefaultTimeout(9000);
  const proj = D.gitRepo(P.join(root, "atlas-api")); D.addProject(a.home, proj);
  const ids = {}, start = {}; const KINDS = Object.keys(PORTS);
  for (const k of KINDS) { try { start[k] = Date.now(); ids[k] = await D.thread(a.home, proj, "Explain the migration steps", "Muse " + k, "muse_" + k, "muse-spark-1.2"); } catch (e) { out(`start ${k} failed ${String(e).slice(0, 700)}`); } }
  out(`threads ${Object.keys(ids).join(" ")}`);
  const db = (q, ...x) => { const d = new DatabaseSync(P.join(a.home, "userdata/statev2.sqlite"), { readOnly: true }); try { return d.prepare(q).all(...x); } finally { d.close(); } };
  const status = (k) => db("select status s from orchestration_v2_projection_runs where thread_id=? order by ordinal", ids[k]).at(-1)?.s;
  const items = (k) => db("select payload_json p from orchestration_v2_projection_turn_items where thread_id=?", ids[k]).map((r) => JSON.parse(r.p)).filter((x) => /error|retry/i.test(x.type)).map((x) => JSON.stringify(x));
  const lines = async () => (await a.page.evaluate(() => document.body.innerText)).split("\n").map((s) => s.trim()).filter((s) => /network|provider|transport|request failed|error|three steps|gave up|recovered/i.test(s)).slice(0, 14);
  const see = async (tag, k, { open, shot, hover } = {}) => D.part(a.page, `${tag}-${k}`, async () => {
    await a.go(`#/${a.environmentId}/${ids[k]}`); await sleep(1200);
    if (open) { await a.page.getByText(/(Network error|Provider error|Retrying provider)/).last().click(); await sleep(800); }
    if (hover) { await a.page.getByText("Muse " + k, { exact: true }).first().hover(); await sleep(1500); }
    out(`${tag} ${k} t=${Math.round((Date.now() - start[k]) / 1000)}s run=${status(k)} posts=${hits[k] ?? 0} LINES ${JSON.stringify(await lines())}`); if (shot) await D.shot(a.page, `${tag}-${k}`); });
  await sleep(25_000);
  for (const k of KINDS) await see("retrying", k, { shot: ["midreset", "dead", "http502"].includes(k) });
  await see("retryopen", "dead", { open: true, shot: true });
  healed = true; const done = new Set(), end = Date.now() + 24 * 60_000;
  while (Date.now() < end && done.size < KINDS.length) { for (const k of KINDS) if (ids[k] && !done.has(k) && !/running|queued|starting|pending|waiting/.test(status(k) ?? "running")) { done.add(k); out(`ENDED ${k} ${status(k)} after ${Math.round((Date.now() - start[k]) / 1000)} s last ${items(k).at(-1)?.slice(0, 900)}`); } await sleep(3000); }
  out(`not ended: ${KINDS.filter((k) => !done.has(k)).join(" ") || "none"}`);
  for (const k of KINDS) await see("final", k, { shot: true });
  for (const k of ["midreset", "http502"]) await see("hover", k, { hover: true, shot: k === "midreset" });
  await a.page.emulateMedia({ colorScheme: "dark" }); await see("dark", "unreachable", { shot: true });
  await a.close(); for (const s of servers) { s.closeAllConnections(); s.close(); } out("DONE");
}, 65 * 60_000);
