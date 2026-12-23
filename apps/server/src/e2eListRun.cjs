const cp = require("node:child_process"), fs = require("node:fs"), path = require("node:path"); const [dir, cmd, ...args] = process.argv.slice(2);
if (fs.existsSync(path.join(dir, "fail"))) process.exit(1);
const t = Date.now(), r = cp.spawnSync(cmd, args, { maxBuffer: 1 << 26, env: { ...process.env, NODE_OPTIONS: "" } }); fs.appendFileSync(path.join(dir, "took"), `${Date.now() - t}\n`);
const end = () => { process.stdout.write(r.stdout, () => process.exit(r.status ?? 1)); };
if (!fs.existsSync(path.join(dir, "hold"))) end(); else { fs.writeFileSync(path.join(dir, "at"), ""); const s = Date.now(), i = setInterval(() => { if (fs.existsSync(path.join(dir, "go")) || Date.now() - s > 7500) { clearInterval(i); end(); } }, 50); }
