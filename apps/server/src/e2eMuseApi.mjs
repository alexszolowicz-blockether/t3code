// Stand-in for Muse's model API, one port per failure. back: resets until its flag file exists.
import http from "node:http"; import fs from "node:fs";
const [flag, log] = process.argv.slice(2), n = {};
const mk = (mode, port) => { const s = http.createServer((q, r) => { q.resume().on("end", () => {
  if (q.method !== "POST") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ object: "list", data: [{ id: "muse-spark-1.2", object: "model" }] })); }
  n[mode] = (n[mode] ?? 0) + 1; fs.writeFileSync(log, JSON.stringify(n));
  if (mode === "reset") return q.socket.resetAndDestroy();
  if (mode === "refused") { s.close(); s.closeAllConnections(); return; }
  if (mode === "http502") { r.writeHead(502, { "content-type": "text/plain" }); return r.end("upstream connect error: connect ECONNREFUSED 10.0.0.1:443"); }
  const id = "resp_" + Date.now(), mid = "msg_" + Date.now(); let k = 0; r.writeHead(200, { "content-type": "text/event-stream" }); const e = (type, d) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: k++, ...d })}\n\n`); const t = "The migration has three steps. ";
  e("response.created", { response: { id, object: "response", status: "in_progress", model: "muse-spark-1.2", output: [] } }); e("response.output_item.added", { output_index: 0, item: { type: "message", id: mid, role: "assistant", status: "in_progress", content: [] } }); e("response.content_part.added", { item_id: mid, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } }); e("response.output_text.delta", { item_id: mid, output_index: 0, content_index: 0, delta: t });
  setTimeout(() => { if (mode === "midreset" || (mode === "back" && !fs.existsSync(flag))) return q.socket.resetAndDestroy(); if (mode === "cut") return r.end();
    const item = { type: "message", id: mid, role: "assistant", status: "completed", content: [{ type: "output_text", text: t, annotations: [] }] }; e("response.output_text.done", { item_id: mid, output_index: 0, content_index: 0, text: t }); e("response.output_item.done", { output_index: 0, item }); e("response.completed", { response: { id, object: "response", status: "completed", model: "muse-spark-1.2", output: [item], usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 } } }); r.end(); }, 600);
}); }); s.listen(port, "127.0.0.1"); };
mk("midreset", 9301); mk("refused", 9302); mk("reset", 9303); mk("http502", 9304); mk("cut", 9305); mk("back", 9306);
