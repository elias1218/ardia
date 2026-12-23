import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { devtools, freePort, session, sleep } from "../scripts/lib/instance.mjs";
const [exe, work, dylib] = process.argv.slice(2);
const jxa = (code) => JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", code], { timeout: 20000 }).toString());
const truth = () => jxa(`ObjC.import("AppKit"); const s = $.NSScreen.screens.objectAtIndex(0), f = s.frame, v = s.visibleFrame; JSON.stringify([v.origin.x, f.size.height - v.origin.y - v.size.height, v.size.width, v.size.height])`);
const frames = (pid) => jxa(`ObjC.import("CoreGraphics"); JSON.stringify(ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0))).filter((w) => w.kCGWindowOwnerPID === ${pid}).map((w) => [w.kCGWindowNumber, w.kCGWindowBounds.X, w.kCGWindowBounds.Y, w.kCGWindowBounds.Width, w.kCGWindowBounds.Height]))`);
const dock = (side) => { execFileSync("defaults", ["write", "com.apple.dock", "orientation", "-string", side]); execFileSync("killall", ["Dock"]); };
const late = join(work, "late"); const counts = async () => { await sleep(60); for (;;) { const n = readFileSync(`${late}.n`, "utf8").trim(); if (n) return n.split(" ").map(Number); await sleep(5); } }; const slow = (ms) => writeFileSync(late, String(ms));
const server = createServer((_, res) => res.end(`<!doctype html><title>dock</title><body style="margin:0;height:100vh"><input type=date style="position:absolute;left:0;bottom:0">`));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
const data = join(work, "d"); mkdirSync(data, { mode: 0o700 });
writeFileSync(join(data, "onboarding.json"), JSON.stringify({ version: 1, completedAt: 1 }));
writeFileSync(join(data, "session.json"), JSON.stringify(session({ windows: [{ frame: [0, 60, 900, 600], sidebarOpen: false }], tabs: [{ id: "t1", url, title: "dock" }] })));
const port = await freePort(); slow(0); dock("bottom"); await sleep(3000);
const log = openSync(join(work, "app.out"), "w");
const app = spawn(exe, ["--background", "--data-dir", data, "--disable-features=MediaRouter", "--use-mock-keychain"], { stdio: ["ignore", log, log], env: { ...process.env, ARDIA_BACKGROUND: "1", ARDIA_DATA_DIR: data, ARDIA_REMOTE_DEBUGGING_PORT: String(port), DYLD_INSERT_LIBRARIES: dylib, LATE_FILE: late } });
const list = async () => { try { return await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { return []; } };
let target; for (let i = 0; i < 120 && !target; i++) { target = (await list()).find((t) => t.type === "page" && t.url.startsWith(url)); await sleep(500); }
if (!target) { console.log("no page", JSON.stringify((await list()).map((t) => [t.type, t.url]))); console.log(readFileSync(join(work, "app.out"), "utf8").slice(-3000)); app.kill("SIGKILL"); process.exit(1); }
const page = await devtools(target);
const avail = () => page.eval("[screen.availLeft, screen.availTop, screen.availWidth, screen.availHeight]", { timeout: 30000 });
const browser = await devtools({ url: "browser", webSocketDebuggerUrl: (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl });
await sleep(4000);
console.log("START free area", JSON.stringify(truth()), "page", JSON.stringify(await avail()));
const same = (a, b) => a.every((n, i) => Math.abs(n - b[i]) <= 1);
async function round(name, side, ms, act) {
  const base = new Set(frames(app.pid).map((f) => f[0]));
  const before = await avail(); slow(ms);
  if (act === "menu") { await page.eval("document.querySelector('input').showPicker()", { userGesture: true }); await sleep(800 + ms * 2); }
  const popup = () => frames(app.pid).filter((f) => !base.has(f[0]));
  const opened = act === "menu" ? popup() : [];
  const asked = await counts(); dock(side); const t0 = Date.now(); const seen = []; let worst = 0, made = null, blocked = 0, done = false; const x = side === "left" ? 50 : 0;
  if (act === "window") { await sleep(900); made = browser.send("Target.createTarget", { url: `${url}?new`, newWindow: true }, { timeout: 60000 }).then(() => Date.now() - t0, (e) => e.message); made.then(() => { done = true; }); }
  let previous = "";
  let right = 0; while (Date.now() - t0 < 40000 && !(done && right && Date.now() - right > 1500)) {
    const a = Date.now(); const now = await avail(); worst = Math.max(worst, Date.now() - a); if (Date.now() - a > 200) blocked += Date.now() - a; if (now[0] !== x) right = 0; else right ||= Date.now();
    if (JSON.stringify(now) !== previous) { previous = JSON.stringify(now); seen.push([((Date.now() - t0) / 1000).toFixed(1), now]); }
    await sleep(50);
  }
  const extra = popup(); const total = await counts(); slow(0); const free = truth(); const last = await avail();
  console.log(`ROUND ${name} dock=${side} late_ms=${ms} free=${JSON.stringify(free)} page_before=${JSON.stringify(before)} page_seen=${JSON.stringify(seen)} page_right_at_end=${same(last, free)} slowest_page_answer_ms=${worst} stood_still_total_ms=${blocked} right_after_ms=${right - t0} asked_on_main=${total[0] - asked[0]} asked_on_worker=${total[1] - asked[1]}`);
  if (act === "menu") { console.log(`   open picker before=${JSON.stringify(opened)} after=${JSON.stringify(extra)}`); await page.eval("document.querySelector('input').blur(); document.body.focus()"); await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }).catch(() => {}); }
  if (act === "window") console.log(`   new window made_after_ms=${await made} frames=${JSON.stringify(extra)} inside_free_area=${extra.length ? extra.every(([, x, y, w, h]) => x >= free[0] - 1 && y >= free[1] - 1 && x + w <= free[0] + free[2] + 1 && y + h <= free[1] + free[3] + 1) : "none"}`);
  await sleep(2000);
}
for (const [n, side, ms] of [["window-on-time", "left", 0], ["window-late", "bottom", 300], ["window-late", "left", 300]]) await round(n, side, ms, "window");
console.log("END"); app.kill("SIGKILL"); process.exit(0);
