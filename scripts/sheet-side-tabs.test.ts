import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

// The shipped sidebar's space rows and the busy tabs nested under them, without
// a window or a core.
const source = (await readFile(new URL("../defaults/mods/sheet-side/spaces.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "")
  .replace(/^export /gm, "");

// One element per expression, like the real builder: a call or a style method
// returns this element; `.when` runs its body against it, and `.child`/
// `.children` keep what was added so a tree can be walked.
const STATES = new WeakMap<object, { id: string; nodes: unknown[]; clicks: (() => void)[]; presses: [string, () => void][]; mouseUps: ((e: unknown, cx: unknown) => void)[] }>();
function element(): any {
  const state = { id: "", nodes: [] as unknown[], clicks: [] as (() => void)[], presses: [] as [string, () => void][], mouseUps: [] as ((e: unknown, cx: unknown) => void)[] };
  let proxy: any;
  proxy = new Proxy(function () {} as any, {
    get: (_target, key: string) => key === "then" || key === "catch" ? undefined : (...args: unknown[]) => {
      if (key === "id") state.id = args[0] as string;
      if (key === "when" && args[0]) (args[1] as (el: unknown) => void)(proxy);
      if (key === "child") state.nodes.push(args[0]);
      if (key === "children") state.nodes.push(...(args[0] as unknown[]));
      if (key === "on_click") state.clicks.push(args[0] as () => void);
      if (key === "on_mouse_up") state.clicks.push(() => (args[1] as (e: unknown, cx: unknown) => void)({}, { notify() {} }));
      if (key === "on_mouse_down") state.presses.push([args[0] as string, args[1] as () => void]);
      if (key === "on_mouse_up") state.mouseUps.push(args[1] as (e: unknown, cx: unknown) => void);
      return proxy;
    },
    apply: () => proxy,
  });
  STATES.set(proxy, state);
  return proxy;
}

function walk(node: unknown, visit: (el: any) => void) {
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  if (!node || (typeof node !== "object" && typeof node !== "function")) return;
  const state = STATES.get(node);
  if (!state) return;
  visit(node);
  for (const child of state.nodes) walk(child, visit);
}

function harness({ spaces = [], panes = [], agents = [], options = {} as Record<string, unknown> } = {}) {
  const calls: unknown[][] = [];
  const storage = new Map<string, string>();
  const values = {
    View: class {}, div: element, svg: element, image: element, v_flex: element, h_flex: element,
    spaces: () => spaces, machines: () => [{ name: null, layout: "ready" }], panes: () => panes,
    agents: () => agents, run: (...args: unknown[]) => calls.push(args),
    openOverlay() {}, exec: async () => ({ code: 1, stdout: "", stderr: "" }), hc: async () => ({ code: 1, stdout: "", stderr: "" }),
    shared: () => ({}), setShared() {}, watchFolder: () => Promise.resolve([]),
    window: () => ({ visible: true, platform: "linux" }), checking: () => false, layoutOptions: () => options,
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) },
    ScrollHandle: { new: () => ({}) },
  };
  const SpaceList = new Function(...Object.keys(values), `${source}\nreturn SpaceList;`)(...Object.values(values));
  const list = new SpaceList({ timer: { every() {}, after() {} }, spawn() {}, notify() {} }, true);
  list.refreshMachines = () => {};
  return { list, calls, storage };
}

const space = (id: string, tabs: unknown[]) => ({ id, name: id, folder: "/" + id, machine: null, active: false, status: null, tabs });

test("busy tabs are the space's working agents and commands, in tab order", () => {
  const { list } = harness();
  const s = space("s1", [
    { id: "t1", name: "build", named: true, settled: false },
    { id: "t2", name: "2", named: false, settled: false },
    { id: "t3", name: "tests", named: true, settled: false },
    { id: "t4", name: "put away", named: true, settled: true },
  ]);
  const panes = [
    { pane: "p1", tab: "t1", status: "working", running: null, program: { name: "Claude" } },
    { pane: "p2", tab: "t2", status: null, running: "cargo test --lib", program: { name: "cargo" } },
    { pane: "p3", tab: "t3", status: null, running: null, program: { name: "zsh" } },
    { pane: "p4", tab: "t4", status: null, running: "sleep 30", program: { name: "sleep" } },
  ];
  const agents = [{ address: "a1", space: "s1", tab: "t1", status: "working", program: { name: "Claude" } }];
  const rows = list.busyTabs(s, panes, agents);
  // A named tab keeps its name; an unnamed one takes what is running in it.
  expect(rows.map((r: any) => [r.id, r.name, r.agent])).toEqual([
    ["t1", "build", true],
    ["t2", "cargo test --lib", false],
  ]);
});

test("a busy agent's task note names its tab row", () => {
  const { list } = harness();
  const s = space("s1", [{ id: "t1", name: "2", named: false, settled: false }]);
  const rows = list.busyTabs(s, [{ pane: "p1", tab: "t1", status: "working", running: null, program: { name: "Claude" } }],
    [{ address: "a1", space: "s1", tab: "t1", status: "working", program: { name: "Claude" }, labels: { "hctui.goal": "Fix OAuth retry" } }]);
  expect(rows.map((r: any) => r.name)).toEqual(["Fix OAuth retry"]);
});

test("clicking a space with busy tabs folds them, and the chevron folds too", () => {
  const s = space("s1", [{ id: "t1", name: "build", named: true, settled: false }]);
  const { list, storage, calls } = harness({ spaces: [s], panes: [{ pane: "p1", tab: "t1", status: "working", running: null }], agents: [{ address: "a1", space: "s1", tab: "t1", status: "working" }] });
  list.folded = new Set();
  list.shown = new Set(["s1"]);
  list.ordered = () => [{ w: s, i: 0, g: null, tree: false }];
  list.shown = new Set(["s1"]);
  let spaceRow: any;
  walk(list.grouped({}, false, [s], [{ name: null, layout: "ready" }], { s1: "ansi6" }), (el) => { if (STATES.get(el)!.id === "space-s1") spaceRow = el; });
  expect(spaceRow).toBeDefined();
  // The press picks the space up; the release on the same row opens it and folds
  // its tabs (a drag elsewhere would move it instead).
  const state = STATES.get(spaceRow)!;
  state.presses.find(([button]) => button === "left")![1]();
  const up = state.mouseUps[0];
  up({}, { notify() {} });
  expect(calls).toContainEqual(["space.select", { id: "s1" }]);
  expect(list.tabsFolded("s1")).toBe(true);
  expect(JSON.parse(storage.get("spaces.folded") ?? "{}")).toEqual({ s1: true });
  // Folded, the tab row is gone; the chevron shows the count.
  let tabRow: any;
  walk(list.grouped({}, false, [s], [{ name: null, layout: "ready" }], { s1: "ansi6" }), (el) => { if (STATES.get(el)!.id === "space-tab-t1") tabRow = el; });
  expect(tabRow).toBeUndefined();
  list.toggleTabs("s1");
  expect(list.tabsFolded("s1")).toBe(false);
  tabRow = undefined;
  walk(list.grouped({}, false, [s], [{ name: null, layout: "ready" }], { s1: "ansi6" }), (el) => { if (STATES.get(el)!.id === "space-tab-t1") tabRow = el; });
  expect(tabRow).toBeDefined();
});

test("the layout option folds busy tabs until the person chooses for one space", () => {
  const s = space("s1", [{ id: "t1", name: "build", named: true, settled: false }]);
  const folded = harness({ spaces: [s], panes: [], agents: [{ address: "a1", space: "s1", tab: "t1", status: "working" }], options: { working_tabs: "folded" } });
  const shown = harness({ spaces: [s], panes: [], agents: [{ address: "a1", space: "s1", tab: "t1", status: "working" }] });
  for (const h of [folded, shown]) {
    h.list.folded = new Set();
    h.list.ordered = () => [{ w: s, i: 0, g: null, tree: false }];
  }
  const hasTab = (h: any) => {
    let found = false;
    walk(h.list.grouped({}, false, [s], [{ name: null, layout: "ready" }], { s1: "ansi6" }), (el) => { if (STATES.get(el)!.id === "space-tab-t1") found = true; });
    return found;
  };
  expect(hasTab(folded)).toBe(false);
  expect(hasTab(shown)).toBe(true);
  // One space's own choice wins over the option.
  folded.list.toggleTabs("s1");
  expect(hasTab(folded)).toBe(true);
});
