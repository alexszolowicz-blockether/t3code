// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
const { DatabaseSync } = process.getBuiltinModule("node:sqlite"); const L = D.LABEL;
const wrap = () => {
  const Real = window.WebSocket; window.__net = "up"; window.__sent = []; const all = new Set();
  window.__setNet = (n) => { window.__net = n; if (n === "down") { for (const w of all) w.close(); all.clear(); } };
  window.WebSocket = class extends Real {
    constructor(url, protocols) { const app = String(url).includes("orchestrationProtocol"); super(app && window.__net === "down" ? "ws://127.0.0.1:9/" : url, protocols); if (!app) return; this.app = true; all.add(this); this.addEventListener("message", (e) => { if (window.__net !== "up") e.stopImmediatePropagation(); }, true); }
    send(m) { if (!this.app) return super.send(m); if (typeof m === "string") for (const h of m.matchAll(/"type":"thread\.(settle|unsettle|snooze|unsnooze|pin)"/g)) window.__sent.push(`${h[1]}:${window.__net === "up" ? "reached" : "lost"}`); if (window.__net === "up") super.send(m); }
  };
};

/** Each case gets its own fresh app. With one thread the app stays on it after a settle and offers Un-settle; with two it moves on and offers Cmd+Z. */
async function walk(n, titles, f) {
  const root = D.tmp("undo"), proj = D.gitRepo(P.join(root, "acme")), t = titles[0]; let a;
  try {
    a = await D.launch(root, { providerInstances: D.acp() }); D.addProject(a.home, proj); let id; for (const x of [...titles].reverse()) id = await D.thread(a.home, proj, `Write the ${x.toLowerCase()}`, x); await sleep(2500);
    await a.page.addInitScript(wrap); await a.onboarded(); await sleep(2500); const p = a.page; p.setDefaultTimeout(8000);
    const start = p.getByRole("button", { name: /^Start( without an agent)?$/ }).first(); if (await start.isVisible()) { await start.click(); await sleep(2500); }
    const file = P.join(a.home, "userdata", "statev2.sqlite"); let table;
    const events = () => { const d = new DatabaseSync(file, { readOnly: true }); try { table ??= d.prepare("select m.name n from sqlite_master m join pragma_table_info(m.name) c on c.name='event_type' where m.type='table'").all().map((r) => r.n); return table.flatMap((t) => d.prepare(`select * from ${t} where event_type like 'thread.%settled' or event_type like 'thread.%snoozed'`).all().filter((r) => Object.values(r).some((v) => typeof v === "string" && v.includes(id))).map((r) => r.event_type));  } finally { d.close(); } };
    const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem("t3code:thread-triage-outbox") ?? '{"entries":[]}').entries.map((e) => e.action.type)), net = (x) => p.evaluate((x) => window.__setNet(x), x), off = () => p.mouse.move(800, 450);
    const row = p.locator("[data-thread-item]").filter({ hasText: t }).first(), bar = p.getByRole("button", { name: /^Un-settle$/ }).first(), wake = p.getByRole("button", { name: /^Wake( now| thread)?$/ }).first();
    const say = async (w) => out(`${L} [${n}] ${w}: stored ${JSON.stringify(await stored())} | failed toasts ${JSON.stringify((await p.getByText(/^Failed to/).allInnerTexts()).map((x) => x.slice(0, 80)))} | bar un-settle ${await bar.count()} wake ${await wake.count()} | row in list ${await row.count()} | sent ${JSON.stringify(await p.evaluate(() => window.__sent))} | server events ${JSON.stringify(events())}`);
    const pin = async () => { await p.keyboard.press("Meta+Shift+KeyP"); await sleep(300); }, settle = async () => { await p.keyboard.press("Meta+Shift+KeyS"); await sleep(900); };
    const snooze = async () => { await row.hover(); await row.getByRole("button", { name: /snooze/i }).first().click({ timeout: 4000 }); await p.getByText(/^Tomorrow/).first().click({ timeout: 4000 }); await off(); await sleep(700); };
    const drop = async () => { await net("down"); await sleep(2500); await say("offline"); await D.shot(p, `${n}-1-offline`); await net("up"); await sleep(16_000); await say("reconnected"); await D.shot(p, `${n}-2-reconnected`); };
    const cmdZ = async () => { out(`${L} [${n}] undo offered ${await p.getByText(/to undo$/).count()}`); await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press("Meta+KeyZ"); };
    await row.click(); await off(); await sleep(2000); await p.evaluate(() => { window.__sent = []; });
    await D.part(p, n, () => f({ p, net, say, pin, settle, snooze, drop, bar, wake, cmdZ }));
  } catch (e) { out(`${L} [${n}] STOPPED ${String(e.stack ?? e).slice(0, 900)}`); if (a) await D.shot(a.page, `stopped-${n}`).catch(() => {}); } finally { await a?.close(); }
}
it("undo of a settle or snooze while offline, desktop app", async () => {
  D.os(); D.build(L);
  await walk("twice", ["Search index"], async (x) => { await x.net("down"); await sleep(2500); await x.p.evaluate(() => { const k = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", code: "KeyS", metaKey: true, shiftKey: true, bubbles: true, cancelable: true })); k(); requestAnimationFrame(k); }); await sleep(1500); await x.drop(); });
  await walk("keep", ["Billing export"], async (x) => { await x.net("down"); await sleep(2500); await x.settle(); await x.drop(); });
  await walk("cmdz", ["Trip plan", "Other work"], async (x) => { await x.net("silent"); await x.pin(); await x.settle(); await x.say("settled while silent"); await x.cmdZ(); await sleep(500); await x.drop(); });
}, 600_000);
