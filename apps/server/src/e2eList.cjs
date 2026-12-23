// Preloaded into the server: runs the real process list behind a wrapper that can wait or fail.
const cp = require("node:child_process"), fs = require("node:fs"), path = require("node:path"); const dir = process.env.E2E_LIST;
if (dir && process.argv[1] && /bin\.ts$/.test(process.argv[1])) {
  const real = cp.spawn; cp.spawn = function (cmd, args, opts) {
    if (Array.isArray(args) && args.some((a) => /Win32_Process/.test(a) && /ExpandProperty CommandLine|ExecutablePath/.test(a))) { fs.appendFileSync(path.join(dir, "calls"), Date.now() + "\n"); return real.call(this, process.execPath, [path.join(__dirname, "e2eListRun.cjs"), dir, cmd, ...args], { ...opts, shell: false }); }
    return real.apply(this, arguments);
  }; require("node:module").syncBuiltinESMExports();
}
