// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as Lp from "./e2eLoop.ts"; import * as R from "./e2eRig.ts";
const L = K.LABEL;
it("approval card in the macOS desktop app", async () => {
  D.os(); W.dropGitEnv(); const root = K.tmp("desk"), api = await R.scripted(); const [exe] = await Promise.all([Lp.ocExe("2.6.7"), Promise.resolve().then(() => D.build(L))]);
  const env = Lp.setup(root, api.url), proj = K.repo(P.join(root, "shop")), a = await D.launch(root, { providerInstances: Lp.settings(exe, env), defaultModelSelection: { instanceId: "oc1", model: "loop/a" } }, env), { page } = a; let c;
  const card = page.getByRole("button", { name: /^(Approve|Allow once)/ }).filter({ visible: true }).first(), more = page.getByRole("button", { name: "More approval options" }).filter({ visible: true }).first(), done = () => page.getByText(/finished in 42 seconds/).count();
  /** Waits until the turn asks or ends. */
  const next = async (n) => { await K.until(async () => (await card.isVisible()) || (await done()) > n, 60_000, "card or answer"); await sleep(1200); return card.isVisible(); };
  const buttons = () => page.getByRole("button").evaluateAll((b) => b.filter((x) => x.offsetParent).map((x) => x.getAttribute("aria-label") ?? x.innerText).filter((x) => /approv|allow|declin|cancel/i.test(x)).join(" / "));
  try {
    await a.onboarded(); await K.size(a, 1100, 760); K.must(a.home, ["project", "add", proj]); c = await R.client(a.home, a.state().origin, W.projectId(a.home, proj), L);
    const B = await c.thread("Quarterly numbers"), A = await c.thread("Deploy check"); await c.send(B, "B stores a csv", [["read", { path: "$OWN" }]], { attachments: [await c.upload("numbers.csv", "name,amount\n", "text/csv")] }); R.uiOther.path = c.stored(B, /csv$/);
    await a.go(`#/${a.environmentId}/${A}`); await sleep(2000); const f = P.join(root, "deploy.log"); FS.writeFileSync(f, "deploy ok 42s\n");
    await K.part(page, "own", async () => { await page.locator("input[type=file]").first().setInputFiles(f); await sleep(2000); await K.say(page, "Summarize the deploy log"); const asked = await next(0); out(`${L} UI own file: asked ${asked}; ${asked ? await buttons() : "answered at once"}`); await K.shot(page, "own"); if (asked) { await card.click(); await K.until(async () => (await done()) > 0, 30_000, "answer"); } });
    for (const i of [1, 2]) await K.part(page, `other-${i}`, async () => { const n = await done(); await K.say(page, "Read the csv from the other thread"); const asked = await next(n); out(`${L} UI other thread's file, time ${i}: asked ${asked}; ${asked ? await buttons() : "answered at once"}`); await K.shot(page, `other-${i}`); if (!asked) return;
      await more.click(); await sleep(700); const items = page.getByRole("menuitem").filter({ visible: true }); out(`${L} UI menu ${i}: ${(await items.allInnerTexts()).join(" / ")}`); await K.shot(page, `menu-${i}`); const session = items.filter({ hasText: /session/i }).first(); if (await session.count()) { await session.click(); out(`${L} UI clicked the session option`); } else { await page.keyboard.press("Escape"); await sleep(500); await card.click(); out(`${L} UI clicked approve`); } await K.until(async () => (await done()) > n, 30_000, "answer"); await sleep(600); });
    await K.part(page, "decline", async () => { await K.say(page, "Read the csv from the other thread"); if (!(await next(await done()))) return out(`${L} UI decline: nothing asked`); await page.getByRole("button", { name: /^(Decline|Deny|Reject)/ }).filter({ visible: true }).first().click(); await sleep(4000); out(`${L} UI declined: card gone ${!(await card.isVisible())}; ${R.log.at(-1)?.result.slice(0, 160).replace(/\n/g, " ")}`); await K.shot(page, "declined"); });
  } finally { c?.close(); await a.close(); api.close(); }
}, 900_000);
