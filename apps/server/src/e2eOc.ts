// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path";
import { sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
/** A fresh Mac user: an empty home folder. */
export const user = (root) => { const u = P.join(root, "user"); FS.mkdirSync(u, { recursive: true }); return { HOME: u, SHELL: "/bin/zsh" }; };
export const npmWork = () => String(CP.spawnSync("ps", ["-axo", "args="], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter((l) => /opencode\.ai\/v2\/install|opencode_install|opencode-darwin|cli-darwin/.test(l)).length);
export const welcome = async (a) => { const { page } = a; await K.size(a, 1200, 1000); await K.until(async () => /Set up your agents|You.re set/.test(await K.text(page)), 90_000, "welcome page"); await sleep(4000); };
export const near = async (page, n = 6) => { const l = (await K.text(page)).split("\n").map((x) => x.trim()).filter(Boolean), i = l.findIndex((x) => x === "OpenCode"); return i < 0 ? "OpenCode is not on the page" : l.slice(i, i + n).join(" / "); };
export const setUp = (page) => page.getByRole("button", { name: "Set up OpenCode" }).filter({ visible: true }).first();
