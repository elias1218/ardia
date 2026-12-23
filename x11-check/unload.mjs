import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { holds, loadedIn } from "./watch.mjs";

const [app, where, name] = process.argv.slice(2);
const out = resolve(where);
const { filledPassword, isField, loginSite, openEntry, openOnLinux, saveLogin, scrubber, settingsOf, until, whichPassword } = await import("./core.mjs");
const plan = (process.env.PLAN ?? "").split(",").filter(Boolean).map((one) => one.split(":"));
const UNLOAD_WAIT = Number(process.env.UNLOAD_WAIT ?? 120_000);
const ended = Date.now() + Number(process.env.CHECK_SECONDS ?? 1500) * 1000;
const secret = () => randomBytes(8).toString("hex");
const hidden = new Set([process.env.ARDIA_LOGIN_PASSWORD]);
const forms = () => [...hidden].filter(Boolean).flatMap((one) => [one, Buffer.from(one).toString("hex"), Buffer.from(one).toString("base64").replace(/=+$/, "")]);
const scrub = (text) => scrubber(forms())(text);
const say = (line) => console.log(scrub(line));
const rows = [];
const MESSAGE = /Saved to|Delete the file once|Couldn.t write the file|already running/;

async function once(order, what, n, { debug = false } = {}) {
  const row = { order, what, n, debug, marks: [], questions: 0 };
  rows.push(row);
  const began = Date.now();
  const mark = (text, at = Date.now()) => row.marks.push([at, text]);
  const known = { username: `user${secret()}`, passwords: { old: `old${secret()}`, new: `new${secret()}` } };
  for (const one of [known.username, ...Object.values(known.passwords)]) hidden.add(one);
  const scratch = mkdtempSync(join(tmpdir(), "pe-"));
  writeFileSync(join(scratch, "word"), secret(), { mode: 0o600 });
  const site = await loginSite(known);
  const host = site.origin.replace("http://", "");
  let real = null;
  let watching = true, watch = null, log = null;
  try {
    real = await openOnLinux(app, `${site.origin}/form`, { scratch, name: "save", debug: true });
    await saveLogin(real.port, site.origin, known);
    await sleep(500);
    await real.close();
    real = await openOnLinux(app, order[0] === "P" ? { url: `${site.origin}/form`, second: "ardia://newtab" } : order === "F" ? "ardia://newtab" : `${site.origin}/form`, { scratch, name: "try", debug });
    log = holds(real.file);
    const isLoaded = loadedIn(real.data);
    let helper = null;
    const names = () => real.windowNames().filter((one) => /blank\.html|about:blank|chrome-extension:/i.test(one));
    let loaded = null;
    watch = (async () => {
      while (watching) {
        log.read();
        const now = isLoaded();
        if (now !== null && now !== loaded) { mark(now ? "login file opened" : "login file closed"); loaded = now; }
        const there = names();
        if ((there.length > 0) !== helper) { if (helper !== null || there.length) mark(there.length ? `helper page's window there (${[...new Set(there)].join(", ").slice(0, 80)})` : "helper page's window gone"); helper = there.length > 0; }
        await sleep(60);
      }
    })();
    const main = () => (log.seen.some((one) => one.who === "Default") ? "Default" : (log.seen[0]?.who ?? ""));
    const mine = () => log.read().filter((one) => one.who === main());
    const unloads = () => mine().filter((one) => one.kind === "UNLOADING");
    const left = () => mine().filter((one) => one.left !== null).at(-1)?.left ?? "";
    const windows = (text = left()) => Number(/(?:^|[^t])BrowserWindow \((\d+)\)/.exec(text)?.[1] ?? 0);
    const base = order.replace(/[BQ]$/, ""), closing = /Q$/.test(order);
    let hold = false;
    const answered = new Set();
    const gate = async () => {
      const id = real.question();
      if (!id || answered.has(id)) return;
      answered.add(id);
      row.questions += 1;
      const asked = Date.now();
      mark("question opens", asked);
      row.heldAtQuestion = left();
      row.unloadsBeforeQuestion = unloads().length;
      if (hold) {
        hold = false;
        row.pageAtQuestion = helper === true;
        if (closing) { await real.control.must("windows.close", { window: row.window }); mark("the browser window closed while the question is open"); }
        const wanted = base === "A" ? () => helper === false && windows() <= 1 : () => windows() === 0;
        const gone = await until("nothing", wanted, { timeoutMs: base === "A" ? 60_000 : 25_000, everyMs: 50 }).catch(() => null);
        row.pageGone = helper === false;
        row.waited = Boolean(gone);
        mark(gone ? (base === "A" ? "waited: helper page gone and one window hold left" : "waited: no window hold left") : "waited in vain");
        await sleep(1_500);
        if (real.question() !== id) throw new Error("the question closed before it was answered");
      }
      row.heldBeforeAnswer = left();
      await real.unlock();
      await until("the question stayed open after the password", () => real.question() !== id, { timeoutMs: 15_000, everyMs: 20 });
      row.answeredAt = Date.now();
      mark("answer accepted", row.answeredAt);
    };
    const settings = settingsOf({ ...real, unlock: gate });
    const within = (ms, read) => until("nothing", read, { timeoutMs: ms, everyMs: 150, between: gate }).catch((error) => (/^nothing within/.test(error.message) ? null : Promise.reject(error)));
    const texts = () => real.tree().windows.filter((one) => /settings/i.test(one.title)).flatMap((one) => one.nodes).flatMap((node) => [node.label, node.title, node.value]).filter((one) => /couldn.t|didn.t|try again|failed|error|not open/i.test(one ?? "")).slice(0, 3);
    const isRow = (node) => node.name.startsWith(host) && !isField(node);
    const onScreen = () => {
      const file = join(scratch, "message.png"), part = join(scratch, "message-part.png");
      try {
        const button = settings.controls().find((node) => node.name === "Export CSV…"), at = real.settingsAt();
        if (!button || !at) return "";
        real.picture(file);
        spawnSync("convert", [file, "-crop", `450x64+${Math.max(0, Math.round(at.x + button.x - 520))}+${Math.max(0, Math.round(at.y + button.y - 32))}`, "+repage", "-colorspace", "Gray", "-resize", "400%", "-normalize", part], { timeout: 30_000 });
        return (spawnSync("tesseract", [part, "-", "--psm", "6"], { encoding: "utf8", timeout: 30_000 }).stdout ?? "").replace(/\s+/g, " ");
      } finally { rmSync(file, { force: true }); rmSync(part, { force: true }); }
    };
    const onlyNewTab = async () => {
      const old = (await real.control.must("tabs.list")).map((tab) => tab.id);
      await real.control.must("new_tab", {});
      await until("the New Tab page didn't open", async () => !old.includes((await real.control.must("status")).activeTab), { timeoutMs: 10_000 });
      for (const tab of old) {
        if (!(await real.control.must("tabs.list")).some((one) => one.id === tab)) continue;
        await real.control.must("close_tab", { tab }).catch((error) => { if (!/no such tab/.test(error.message)) throw error; });
      }
      if ((await real.control.must("tabs.list")).some((tab) => /^https?:/.test(tab.url ?? ""))) throw new Error("a web page is still open");
    };
    const openPasswords = async () => { if (["W", "P"].includes(base) && settings.controls().some((node) => node.name === "Export CSV…")) return; await real.control.must("open_url", { url: "ardia://settings/passwords" }); };
    const act = async () => {
      const before = row.questions;
      const done = {};
      if (what === "export") {
        const file = join(scratch, "exported.csv");
        rmSync(file, { force: true });
        await openPasswords();
        const button = await settings.named("Export CSV…");
        mark("request: Export CSV…");
        await settings.click(button);
        await within(20_000, () => row.questions > before);
        if (row.questions === before) return { saw: "nothing", detail: "Export asked no question" };
        let message = null;
        await within(12_000, () => { message = MESSAGE.exec(onScreen())?.[0] ?? null; return message; });
        const content = existsSync(file) ? readFileSync(file, "utf8") : null;
        rmSync(file, { force: true });
        const complete = content !== null && content.includes(known.username) && (content.includes(known.passwords.old) || content.includes(known.passwords.new));
        if (complete) mark("file complete");
        const good = complete && /Saved to|Delete the file/.test(message ?? "");
        return { saw: good ? "right" : message && !/Saved to|Delete the file/.test(message) ? `message: ${message}` : complete ? "file complete, no message" : "nothing", detail: `file ${content === null ? "missing" : complete ? "complete" : "incomplete"}, message ${message ? "yes" : "none"}` };
      }
      await openPasswords();
      const first = await settings.find("saved login or Unlock button", (node) => node.name === "Unlock" || isRow(node));
      if (first.name === "Unlock") {
        mark("request: Unlock");
        await settings.click(first);
        await within(20_000, () => row.questions > before || settings.controls().some(isRow));
      } else done.wasOpen = true;
      const listed = await within(12_000, () => settings.controls().find(isRow));
      if (!listed) return { saw: "nothing", detail: `${row.questions > before ? "" : "no question came, "}${settings.controls().some((node) => node.name === "Unlock") ? "the list stayed locked, with the Unlock button" : "no list and no Unlock button"}; texts: ${texts().join(" / ") || "none"}` };
      done.list = row.answeredAt ? Date.now() - row.answeredAt : null;
      mark("list shown");
      await settings.click(listed);
      await settings.named("Done");
      let which = null;
      for (let turn = 0; turn < 3 && !which; turn += 1) {
        const show = await within(4_000, () => settings.controls().find((node) => node.name === "Show Password"));
        if (show) { mark("request: Show Password"); await settings.click(show); }
        if (!(await within(3_000, () => settings.controls().some((node) => node.name === "Hide Password")))) continue;
        await settings.press("Edit");
        which = whichPassword((await settings.field("Password")).value, known.passwords);
      }
      if (!which) return { saw: "nothing", detail: `the list opened, but the password never came; texts: ${texts().join(" / ") || "none"}` };
      if (what === "show") {
        mark("password shown");
        await settings.press("Cancel");
        return { saw: which === "the old password" ? "right" : `wrong: ${which}`, detail: `the list opened ${done.list} ms after the answer` };
      }
      await settings.click(await settings.field("Password"));
      await settings.send({ type: "key", key: "ctrl-a" }, { type: "text", text: known.passwords.new });
      await sleep(400);
      const asked = row.questions;
      mark("request: Save");
      await settings.press("Save");
      const closed = await within(30_000, () => (!settings.controls().some((node) => node.name === "Save") ? "closed" : texts().length ? "message" : null));
      row.askedOnSave = row.questions - asked;
      mark(closed === "closed" ? "editor closed" : "editor still open");
      return { saw: closed === "closed" ? "editor closed" : closed === "message" ? `message: ${texts().join(" / ")}` : "nothing", detail: `Save asked ${row.askedOnSave ? "a question" : "nothing"}` };
    };

    if (order !== "F") await until("the page didn't load", async () => (await real.control.must("tabs.list")).some((tab) => (tab.url ?? "").startsWith(site.origin) && tab.loading !== true), { timeoutMs: 30_000 });
    await sleep(1_500);
    row.lines = log.read().length;
    row.window = await real.control.must("windows").then((list) => (Array.isArray(list) ? list : list.windows ?? [])[0]?.id, () => undefined);
    row.names = [...new Set(real.windowNames())];
    if (base === "A" || order === "B") { await onlyNewTab(); mark("only New Tab left"); }
    const closeAll = async () => {
      for (let turn = 0; turn < 6; turn += 1) {
        const open = (await real.control.must("tabs.list")).filter((tab) => base !== "P" || (tab.profile ?? tab.profileId) === "default");
        if (!open.length) break;
        for (const { id: tab } of open) await real.control.must("close_tab", { tab }).catch(() => {});
        await sleep(300);
      }
      row.tabsLeft = (await real.control.must("tabs.list")).length;
      mark(`every tab${base === "P" ? " of the first profile" : ""} closed, ${row.tabsLeft} left`);
    };
    const settingsFirst = async () => { await openPasswords(); await settings.named("Export CSV…"); mark("Settings open"); };
    if (base === "N") await closeAll();
    if (base === "W" || base === "P") await settingsFirst();
    if (base === "W" && !closing) {
      await real.control.must("windows.close", { window: row.window });
      await sleep(1_000);
      row.windowsLeft = (await real.control.must("status")).windows;
      mark(`the browser window closed with Settings open, ${row.windowsLeft} left`);
    }
    if (base === "P") {
      await real.control.must("windows.switchProfile", { window: row.window, profile: "work" });
      mark("the window moved to the second profile");
      await sleep(500);
      await closeAll();
    }
    if (order === "F") mark("started with only New Tab");
    if (order === "B" || /.[BQ]$/.test(order)) hold = true;
    else if (base === "A") {
      await until("nothing", () => helper === false && windows() === 1, { timeoutMs: 40_000, everyMs: 50 }).catch(() => null);
      row.settled = helper === false && windows() === 1;
      mark(`before the request: helper page's window ${helper ? "there" : "gone"}, window holds ${windows()}`);
    } else {
      const seen = await until("nothing", () => unloads().length > 0, { timeoutMs: UNLOAD_WAIT, everyMs: 50 }).catch(() => null);
      row.unloadFirst = Boolean(seen);
      await sleep(1_000);
    }
    if (what === "look") {
      await sleep(Number(process.env.LOOK_MS ?? 5_000));
      row.saw = unloads().length ? "unloaded" : "stayed loaded";
    } else {
      const result = await act();
      row.finished = Date.now();
      mark("action finished", row.finished);
      Object.assign(row, result);
      row.good = result.saw === "right" || result.saw === "editor closed";
      await sleep(2_000);
      if (!row.good && !real.ended()) {
        const still = settings.controls().some((node) => node.name === "Done" || node.name === "Cancel");
        if (still) await settings.press(settings.controls().some((node) => node.name === "Cancel") ? "Cancel" : "Done").catch(() => {});
        hold = false;
        await real.control.must("new_tab", { url: `${site.origin}/form?again` });
        await sleep(3_000);
        mark("second attempt, with an ordinary page open");
        row.again = await act().catch((error) => ({ saw: `not run: ${error.message.slice(0, 120)}` }));
      }
      const list = await real.control.must("passwords.list").catch(() => null);
      row.listed = list ? list.some((login) => login.origin === site.origin && login.username === known.username) : null;
    }
    log.read();
    row.unloads = unloads().map((one) => one.at);
    const from = row.marks.find(([, text]) => /^request/.test(text))?.[0], till = row.finished;
    if (from && till) {
      const known = mine().filter((one) => one.left !== null), before = known.filter((one) => one.at <= from).at(-1), during = known.filter((one) => one.at > from && one.at <= till);
      row.least = Math.min(...[before, ...during].filter(Boolean).map((one) => windows(one.left)));
      row.held = during.map((one) => `${((one.at - from) / 1000).toFixed(2)} s ${one.kind}${one.origin ? ` ${one.origin}` : ""} -> ${one.left}`);
      row.unloadDuring = unloads().some((one) => one.at >= from && one.at <= till);
      const lost = mine().filter((one) => one.kind === "hold removed" && one.origin === "kBrowserWindow").map((one) => one.at), shut = row.marks.find(([, text]) => text === "helper page's window gone")?.[0];
      row.match = shut && lost.length ? Math.min(...lost.map((one) => Math.abs(one - shut))) : null;
    }
    row.cleared = mine().some((one) => one.kind === "first-window hold cleared");
    row.profile = mine();
    row.others = log.seen.filter((one) => one.who !== main() && one.kind === "UNLOADING").length;
    if (real.ended()) row.crashed = true;
  } catch (error) {
    row.error = scrub(error.message).slice(0, 300);
    if (real?.ended()) row.error = `Ardia ended by itself: ${row.error}`;
  } finally {
    watching = false;
    await watch?.catch(() => {});
    if (log && !row.profile) row.profile = log.read().slice();
    await real?.close().catch(() => {});
  }
  if (what === "change" && !row.error) {
    row.stored = null;
    for (let turn = 0; turn < 2 && !/^the /.test(row.stored ?? ""); turn += 1) {
      let check = null;
      try {
        check = await openOnLinux(app, `${site.origin}/form`, { scratch, name: `check-${turn}`, debug: true });
        row.stored = await filledPassword({ ...check, unlock: () => {} }, site.origin, site.sent).catch((error) => `not read: ${error.message.slice(0, 100)}`);
        const list = await check.control.must("passwords.list").catch(() => null);
        row.listedAfter = list ? list.some((login) => login.origin === site.origin && login.username === known.username) : null;
      } catch (error) { row.stored = `not read: ${error.message.slice(0, 100)}`; } finally { await check?.close().catch(() => {}); }
    }
    row.good = row.good && row.stored === "the new password";
  }
  site.server.closeAllConnections();
  site.server.close();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const zero = row.marks.find(([, text]) => /^request/.test(text))?.[0] ?? row.marks[0]?.[0] ?? began;
  const at = (ms) => `${((ms - zero) / 1000).toFixed(2)} s`;
  const yes = (value) => (value === true ? "yes" : value === false ? "no" : "?");
  const near = (row.unloads ?? []);
  const answer = row.answeredAt;
  const back = near.length ? [...(row.profile ?? []).filter((one) => one.at > near[0] && one.kind !== "UNLOADING").map((one) => one.at), ...row.marks.filter(([when, text]) => when > near[0] && text === "login file opened").map(([when]) => when)].sort((a, b) => a - b)[0] : null;
  const cause = back ? row.marks.filter(([when, text]) => when <= back && !/login file/.test(text)).at(-1)?.[1] : null;
  row.unloadText = near.length ? near.map((one) => `${at(one)} from the request${answer ? `, ${one < answer ? `${((answer - one) / 1000).toFixed(2)} s before` : `${((one - answer) / 1000).toFixed(2)} s after`} the answer` : ""}`).join(" and ") : "UNLOAD NOT SEEN";
  say(`TRY | ${name} | order ${order} | ${what} | ${n}${debug ? " | WITH the debugging port" : ""} | ${row.error ? `NOT RUN: ${row.error}` : `person sees: ${row.saw}${row.good ? (row.unloads?.length ? ", unload seen" : row.least > 0 ? ", profile held by the window" : ", UNLOAD NOT SEEN") : ""}`} | ${row.detail ?? "-"} | unloading: ${row.unloadText} | first-window hold cleared: ${yes(row.cleared)}${/[BQ]$/.test(order) ? ` | helper page's own window there at the question: ${yes(row.pageAtQuestion)}, gone before the answer: ${yes(row.pageGone)}` : ""} | helper window gone and a window hold gone within ${row.match ?? "?"} ms | window hold there from the request to the end: ${row.least === undefined ? "?" : row.least > 0 ? "YES" : "NO"} | holds during it: ${row.held?.join(", ") || "no change"} | held at the question: ${row.heldAtQuestion ?? "-"}, before the answer: ${row.heldBeforeAnswer ?? "-"} | loaded again: ${back ? `${at(back)}, last thing before it: ${cause ?? "?"}` : "-"}${what === "change" ? ` | stored: ${row.stored ?? "?"}, listed after a restart: ${yes(row.listedAfter)}` : ""} | login listed: ${yes(row.listed)}${row.again ? ` | second attempt with a page open: ${row.again.saw}` : ""}${row.tabsLeft !== undefined ? ` | tabs left ${row.tabsLeft}` : ""}${row.windowsLeft !== undefined ? ` | windows left ${row.windowsLeft}` : ""} | profile_manager lines ${row.profile?.length ?? 0} | ${Math.round((Date.now() - began) / 1000)} s`);
  if (n === 1) say(`NAMES | ${name} | order ${order} | ${what} | X11 windows with a page open: ${(row.names ?? []).filter(Boolean).join(" / ").slice(0, 600)}`);
  const story = [...row.marks.map(([when, text]) => [when, text]), ...(row.profile ?? []).map((one) => [one.at, `${one.kind}${one.origin ? ` ${one.origin}` : ""}${one.left !== null ? ` -> ${one.left}` : ""}`])].sort((a, b) => a[0] - b[0]);
  if (n <= Number(process.env.STORIES ?? 2) || (!row.good && what !== "look")) say(`STORY | ${name} | order ${order} | ${what} | ${n} | ${story.map(([when, text]) => `${at(when)} ${text}`).join("; ").slice(0, 5000)}`);
}

mkdirSync(out, { recursive: true });
let longest = 0;
for (const [order, what, count, port] of plan) for (let n = 1; n <= Number(count); n += 1) {
  const from = Date.now();
  if (from + longest > ended) rows.push({ order, what, n, error: "no time left" });
  else await once(order, what, n, { debug: port === "port" });
  longest = Math.max(longest, Date.now() - from);
}
for (const [order, what, , port] of plan) {
  const mine = rows.filter((row) => row.order === order && row.what === what && Boolean(row.debug) === (port === "port")), ran = mine.filter((row) => !row.error);
  const split = (list) => [...new Set(list.map((row) => row.saw + (what === "change" ? `, stored ${row.stored}` : "")))].map((saw) => `${saw} ${list.filter((row) => row.saw + (what === "change" ? `, stored ${row.stored}` : "") === saw).length}`).join("; ") || "-";
  const seen = ran.filter((row) => row.unloads?.length), without = ran.filter((row) => !row.unloads?.length), counted = /[BQ]$/.test(order) ? ran.filter((row) => row.pageAtQuestion && row.pageGone).length : ran.filter((row) => row.settled !== false).length;
  say(`COUNT | ${name} | order ${order} | ${what}${port === "port" ? " | WITH the debugging port" : ""} | real unload seen in ${seen.length} of ${ran.length}: ${split(seen)} | UNLOAD NOT SEEN in ${without.length}: ${split(without)} | window hold there the whole time: ${ran.filter((row) => row.least > 0).length} of ${ran.length} | the wanted moment came up: ${counted} of ${ran.length}${mine.length > ran.length ? ` | not run ${mine.length - ran.length}: ${mine.find((row) => row.error).error}` : ""}`);
}
writeFileSync(join(out, `${name}.json`), scrub(JSON.stringify(rows, null, 1)));
const bytes = readFileSync(join(out, `${name}.json`), "utf8");
if (forms().some((one) => bytes.includes(one))) { rmSync(join(out, `${name}.json`)); say("a result file held a password and was deleted"); }
say(`VERDICT ${name} | ${rows.some((row) => row.error) ? "NOT RUN in part" : "complete"}`);
