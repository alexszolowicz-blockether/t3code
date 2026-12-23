import { execFile, execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { it } from "vitest";
const [kind, put] = fs.readFileSync(new URL("./e2eLabel.txt", import.meta.url), "utf8").trim().split(" ") as [string, string];
const repo = path.resolve(import.meta.dirname, "../../.."), log = path.join(os.tmpdir(), "rel.log"), t0 = Date.now();
const env: NodeJS.ProcessEnv = { ...process.env, LANG: "en_US.UTF-8", PATH: `${os.homedir()}/.bun/bin:${process.env.PATH}`, CI: "1", MOBILE_VERSION_POLICY: "appVersion", T3CODE_IOS_PERSONAL_TEAM: "0", EXPO_NO_GIT_STATUS: "1", EXPO_NO_TELEMETRY: "1", APP_VARIANT: "preview", SENTRY_DISABLE_AUTO_UPLOAD: "true" };
for (const k of Object.keys(env)) if (/VITEST|^NODE_ENV$|TOKEN|SECRET/.test(k)) delete env[k];
const send = (name: string, file: string) => { try { execFileSync("curl", ["-sS", "-m", "300", "-T", file, `${put}/${name}`]); } catch (e) { console.log("send failed", String(e).slice(0, 200)); } };
const sh = (cmd: string, cwd = repo) => new Promise<void>((ok, no) => {
  fs.appendFileSync(log, `\n### ${((Date.now() - t0) / 1000) | 0}s ${cmd}\n`);
  execFile("bash", ["-c", `set -o pipefail; ( ${cmd} ) >> ${log} 2>&1`], { cwd, env }, (e) => { send(`${kind}-base.log`, log); e ? no(new Error(`${cmd.slice(0, 80)}: ${fs.readFileSync(log, "utf8").slice(-3000)}`)) : ok(); });
});
it("release build", { timeout: 55 * 60_000 }, async () => {
  const tick = setInterval(() => send(`${kind}-base.log`, log), 60_000);
  try {
    await sh("ls -d /Applications/Xcode*.app; sudo -n xcode-select -s /Applications/Xcode_27.1.app/Contents/Developer; xcodebuild -version; xcodebuild -showsdks | grep -i simul; which pod; git rev-parse HEAD");
    const out = path.join(os.tmpdir(), "dd"), common = `-configuration Release -destination 'generic/platform=iOS Simulator' -derivedDataPath ${out} ARCHS=arm64 ONLY_ACTIVE_ARCH=NO`;
    if (kind === "nitro") {
      await sh("curl -fsSL https://bun.sh/install | bash");
      await sh("vp run prepare:native", path.join(repo, "apps/mobile-nitro"));
      await sh(`xcodebuild -project ios/ReactNitro.xcodeproj -scheme ReactNitro ${common} CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO build`, path.join(repo, "apps/mobile-nitro"));
    } else {
      const app = path.join(repo, "apps/mobile");
      await sh("vp exec expo prebuild --clean --platform ios --no-install", app);
      await sh("which pod || brew install cocoapods; pod install", path.join(app, "ios"));
      const ws = fs.readdirSync(path.join(app, "ios")).find((f) => f.endsWith(".xcworkspace"))!;
      await sh(`xcrun xcodebuild -workspace ios/${ws} -scheme ${ws.replace(".xcworkspace", "")} ${common} build`, app);
    }
    const dir = path.join(out, "Build/Products/Release-iphonesimulator"), app = fs.readdirSync(dir).find((f) => f.endsWith(".app"))!;
    await sh(`ls; /usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' '${app}/Info.plist'; tar czf ${kind}-base-rel.tgz '${app}'; ls -la ${kind}-base-rel.tgz`, dir);
    send(`${kind}-base-rel.tgz`, path.join(dir, `${kind}-base-rel.tgz`));
    console.log("E2E sent", kind, app, ((Date.now() - t0) / 1000) | 0);
  } finally { clearInterval(tick); }
});
