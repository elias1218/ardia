const WEAKER = / --(no-sandbox|disable-setuid-sandbox|disable-namespace-sandbox|disable-seccomp-filter-sandbox|disable-gpu-sandbox)(?=[ =]|$)/;
export const line = (one) => one.argv.join(" ");
export const isBrowserBinary = (one) => /^\S*\/lib\/ardia\/ardia( |$)/.test(line(one));
export const isChild = (one) => isBrowserBinary(one) && / --type=/.test(line(one));
export const isHandOff = (one) => isBrowserBinary(one) && / --ardia-hand-off-only( |$)/.test(line(one));
export const isMain = (one) => isBrowserBinary(one) && !isChild(one) && !isHandOff(one);
export const isWeaker = (one) => WEAKER.test(line(one));
export function launched(all, from, runningPid) {
  const parents = new Map(all.map((one) => [one.pid, one.parent]));
  const ofRunning = (pid) => {
    for (let at = pid, steps = 0; at > 1 && steps < 50; at = parents.get(at) ?? 0, steps += 1) if (at === runningPid) return true;
    return false;
  };
  const fresh = all.filter((one) => one.at >= from && !ofRunning(one.pid));
  const pids = (list) => [...new Map(list.map((one) => [one.pid, one])).values()];
  return { browsers: pids(fresh.filter((one) => isMain(one) || isChild(one))), weaker: pids(fresh.filter((one) => /ardia/i.test(line(one)) && isWeaker(one))), handOffs: pids(fresh.filter(isHandOff)) };
}
