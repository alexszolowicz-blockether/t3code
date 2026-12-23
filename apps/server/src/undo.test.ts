// @ts-nocheck -- throwaway e2e proof
import * as P from "node:path"; import { DatabaseSync } from "node:sqlite"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const L = D.LABEL;
it("undo while the connection dies", async () => {
  D.os(); D.build(L); const root = D.tmp("undo"), proj = D.gitRepo(P.join(root, "acme")); const a = await D.launch(root, { providerInstances: D.acp() }), { page } = a; page.setDefaultTimeout(8000);
  try {
    await a.onboarded(); D.addProject(a.home, proj);
    const T = ["Release notes", "Fix the login form", "Update the changelog", "Plan the launch", "Rename the project", "Clean up styles"], ids = {};
    for (const t of T) ids[t] = await D.thread(a.home, proj, "hello", t); await sleep(2500);
    // The page's own server sockets: silent drops both ways, down closes them and refuses new ones.
    await page.addInitScript(() => { const Real = window.WebSocket; window.__net = "up"; window.__sent = []; const all = new Set(); window.__live = () => [...all].some((w) => w.readyState === 1); window.__setNet = (n) => { window.__net = n; if (n === "down") for (const w of all) w.close(); };
      window.WebSocket = class extends Real { constructor(url, protocols) { const app = String(url).includes("orchestrationProtocol"); super(app && window.__net === "down" ? "ws://127.0.0.1:9/" : url, protocols); if (!app) return; window.__wrapped = (window.__wrapped ?? 0) + 1; all.add(this); this.addEventListener("message", (e) => { if (window.__net !== "up") e.stopImmediatePropagation(); }, true); }
        send(m) { const s = typeof m === "string" ? m : new TextDecoder().decode(m); for (const h of s.matchAll(/"type":"thread\.(settle|unsettle|snooze|unsnooze|pin)"/g)) window.__sent.push(`${h[1]}:${window.__net}`); if (window.__net === "up") super.send(m); } }; });
    await page.reload(); await sleep(5000); const begin = page.getByRole("button", { name: /^Start( without an agent)?$/ }).first(); if (await begin.count()) { await begin.click(); await sleep(3000); }
    out(`${L} sockets through the switch: ${await page.evaluate(() => window.__wrapped ?? 0)}`);
    const net = (n) => page.evaluate((n) => window.__setNet(n), n), row = (t) => page.locator("[data-thread-item]").filter({ hasText: t }).first();
    const stored = () => page.evaluate(() => (JSON.parse(localStorage.getItem("t3code:thread-triage-outbox") ?? '{"entries":[]}').entries ?? []).map((e) => e.action.type));
    const server = (t) => { const db = new DatabaseSync(P.join(a.home, "userdata", "statev2.sqlite"), { readOnly: true }); try { return db.prepare("select command_type, status from orchestration_v2_command_receipts where thread_id = ? order by accepted_at, rowid").all(ids[t]).map((r) => `${r.command_type}:${r.status}`); } finally { db.close(); } };
    const toast = async () => (await D.text(page)).match(/(Failed to|Could not) [^.]{0,90}/g) ?? [];
    const line = async () => ({ unsettle: await page.getByRole("button", { name: "Un-settle", exact: true }).count(), wake: await page.getByRole("button", { name: "Wake now", exact: true }).count() });
    let href = ""; const open = async (t) => { await row(t).click(); await sleep(1800); href = await page.evaluate(() => location.href); await page.evaluate(() => { window.__sent = []; }); };
    const back = async () => { await page.evaluate((h) => { if (location.href !== h) location.href = h; }, href); await sleep(1500); };
    const pin = async () => { await page.keyboard.press("Control+Shift+KeyP"); await sleep(300); };
    const settle = async () => { await page.keyboard.press("Control+Shift+KeyS"); await sleep(900); };
    const snooze = async (t) => { await row(t).hover(); await row(t).getByRole("button", { name: "Snooze thread" }).first().click(); await page.getByText(/^Tomorrow/).first().click(); await sleep(900); await page.mouse.move(800, 450); };
    const press = (n) => page.getByRole("button", { name: n, exact: true }).first().click();
    const drop = async (n) => { await net("down"); await sleep(2500); out(`${L} ${n}: offline, stored ${JSON.stringify(await stored())}, messages ${JSON.stringify(await toast())}`); await D.shot(page, `${n}-1-offline`); };
    const online = async () => { await net("up"); const t0 = Date.now(); await sleep(800); while (Date.now() - t0 < 60_000) { const b = page.getByRole("button", { name: "Retry now", exact: true }).first(); const off = /is reconnecting|is not connected|is offline/.test(await D.text(page)) || (await b.count()) > 0; if (!off) break; if (await b.count()) await b.click({ timeout: 2000 }).catch(() => {}); await sleep(1000); } const ok = await page.evaluate(() => window.__live()); out(`${L} online ${ok} after ${Date.now() - t0} ms`); if (!ok) throw new Error("not reconnected"); };
    const rejoin = async (n, t) => { await online(); await sleep(6000); await back(); out(`${L} ${n}: reconnected, stored ${JSON.stringify(await stored())}, sent ${JSON.stringify(await page.evaluate(() => window.__sent))}, server received ${JSON.stringify(server(t))}, open thread shows ${JSON.stringify(await line())}`); await D.shot(page, `${n}-2-reconnected`); };
    const part = (n, f) => D.part(page, n, async () => { await f(n); }).finally(() => online().catch((e) => out(`${L} ${n}: ${e.message}`)));
    await part("settle", async (n) => { const t = T[0]; await open(t); await net("silent"); await pin(); await settle(); out(`${L} ${n}: settled while silent ${JSON.stringify(await line())}`); await press("Un-settle"); await sleep(500); out(`${L} ${n}: after the undo ${JSON.stringify(await line())}`); await drop(n); await rejoin(n, t); });
    await part("snooze", async (n) => { const t = T[1]; await open(t); await net("silent"); await pin(); await snooze(t); out(`${L} ${n}: snoozed while silent ${JSON.stringify(await line())}`); await press("Wake now"); await sleep(500); out(`${L} ${n}: after the undo ${JSON.stringify(await line())}`); await drop(n); await rejoin(n, t); });
    await part("double-press", async (n) => { const t = T[2]; await open(t); await net("down"); await sleep(2500); await page.evaluate(() => { const p = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); p(); requestAnimationFrame(p); }); await sleep(1500); await drop(n); await rejoin(n, t); });
    // Neighbors: a settle and a snooze that nobody undoes must still be kept and sent.
    await part("kept-settle", async (n) => { const t = T[3]; await open(t); await net("down"); await sleep(2500); await settle(); await drop(n); await rejoin(n, t); });
    await part("kept-snooze", async (n) => { const t = T[4]; await open(t); await net("down"); await sleep(2500); await snooze(t); await drop(n); await rejoin(n, t); });
    await part("connected", async (n) => { const t = T[5]; await open(t); await settle(); await sleep(1500); await back(); const s1 = await line(); await press("Un-settle"); await sleep(1500); const s2 = await line(); await snooze(t); await sleep(1500); await back(); const s3 = await line(); await press("Wake now"); await sleep(2000); out(`${L} ${n}: settled ${JSON.stringify(s1)}, un-settled ${JSON.stringify(s2)}, snoozed ${JSON.stringify(s3)}, woken ${JSON.stringify(await line())}, stored ${JSON.stringify(await stored())}, server received ${JSON.stringify(server(t))}, messages ${JSON.stringify(await toast())}`); await D.shot(page, n); });
  } finally { D.killTree(a); }
}, 1_200_000);
