// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as Http from "node:http"; import * as P from "node:path";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as M from "./e2eMore.ts"; import * as W from "./e2eWs.ts"; import * as C from "./e2eOc.ts";
export const txt = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => p.text ?? "").join("\n") : "");
/** Local chat completions endpoint. `answer(messages, req, res)` returns { say } | { call: [tool, args] } | { fail } | null when it answered itself. */
export async function model(answer) {
  const s = Http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", async () => { try {
    if (q.method === "GET") { r.writeHead(200, { "content-type": "application/json" }); return r.end('{"object":"list","data":[{"id":"a","object":"model"}]}'); }
    const j = JSON.parse(b), agent = (j.tools?.length ?? 0) > 0, a = agent ? await answer(j.messages ?? [], q, r) : { say: "Title" }; if (!a || r.destroyed) return;
    if (a.fail) { r.writeHead(400, { "content-type": "application/json" }); return r.end(JSON.stringify({ error: { message: a.fail, type: "invalid_request_error" } })); }
    r.writeHead(200, { "content-type": "text/event-stream" }); const send = (o) => r.write("data: " + JSON.stringify({ id: "c" + Date.now(), object: "chat.completion.chunk", created: 1, model: j.model, ...o }) + "\n\n");
    if (a.call) send({ choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call_" + Math.random().toString(36).slice(2), type: "function", function: { name: a.call[0], arguments: JSON.stringify(a.call[1]) } }] }, finish_reason: null }] }); else send({ choices: [{ index: 0, delta: { role: "assistant", content: a.say }, finish_reason: null }] });
    send({ choices: [{ index: 0, delta: {}, finish_reason: a.call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 3000, completion_tokens: 9, total_tokens: 3009 } }); r.end("data: [DONE]\n\n");
  } catch (e) { out("model " + String(e).slice(0, 300)); r.destroy(); } }); });
  await new Promise((res) => s.listen(0, "127.0.0.1", res)); return { url: `http://127.0.0.1:${s.address().port}/v1`, close: () => { s.closeAllConnections(); s.close(); } };
}
export const ocExe = (v) => K.npmExe(`https://registry.npmjs.org/@opencode/cli-darwin-arm64/-/cli-darwin-arm64-${v}.tgz`, "opencode");
export const setup = (root, url) => { const env = { ...C.user(root), XDG_DATA_HOME: P.join(root, "ocdata") }, dir = P.join(env.HOME, ".config/opencode"); FS.mkdirSync(dir, { recursive: true }); FS.writeFileSync(P.join(dir, "opencode.json"), JSON.stringify({ provider: { loop: { npm: "@ai-sdk/openai-compatible", name: "Loop", options: { baseURL: url, apiKey: "not-a-secret" }, models: { a: { name: "Model A", tool_call: true, limit: { context: 128000, output: 4000 } } } } }, small_model: "loop/a", model: "loop/a" })); return env; };
export const settings = (exe, env) => ({ oc1: { driver: "opencode", displayName: "OpenCode", enabled: true, environment: [{ name: "XDG_DATA_HOME", value: env.XDG_DATA_HOME, sensitive: false }], config: { enabled: true, binaryPath: exe } } });
export const ocPids = (exe) => CP.spawnSync("ps", ["-axo", "pid=,args="], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter((l) => l.includes(exe) && /\bserve\b/.test(l)).map((l) => Number(l.trim().split(" ")[0]));
export const stopOc = (exe, sig = "SIGTERM") => { const p = ocPids(exe); for (const x of p) try { process.kill(x, sig); } catch {} return p.length; };
/** RPC that follows the backend when the desktop app starts a new one. */
export const rpc = async (a, tag, payload) => { const ws = await W.connect(a.home, a.state().origin); try { return await ws.call(tag, payload, undefined, 30_000); } finally { ws.close(); } };
export const patch = (rel, anchor, code) => { const f = P.join(D.repo, rel), s = FS.readFileSync(f, "utf8"); if (s.split(anchor).length !== 2) throw new Error("anchor " + rel); FS.writeFileSync(f, s.replace(anchor, () => code)); };
export const quiet = (f) => { try { return f(); } catch { return null; } };
