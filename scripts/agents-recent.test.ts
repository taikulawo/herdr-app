import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

// The shipped agents panel's Recently section, without a window or a core.
const source = (await readFile(new URL("../defaults/mods/sheet-side/agents.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace(/^export /gm, "");

class Element {
  id = "";
  nodes: unknown[] = [];
  constructor() {
    const state = { id: "", nodes: [] as unknown[] };
    let proxy: Element;
    proxy = new Proxy(function () {} as any, {
      get: (_target, key: string) => key === "then" || key === "catch" ? undefined : (...args: unknown[]) => {
        if (key === "id") state.id = args[0] as string;
        if (key === "when" && args[0]) (args[1] as (el: Element) => void)(proxy);
        if (key === "child") state.nodes.push(args[0]);
        if (key === "children") state.nodes.push(...(args[0] as unknown[]));
        if (key === "tooltip") TIPS.set(proxy, args[0] as string);
        if (key === "on_click") CLICKS.set(proxy, args[0] as (e: unknown, cx: unknown) => void);
        return proxy;
      },
      apply: () => proxy,
    });
    STATES.set(proxy, state);
    return proxy;
  }
}
const STATES = new WeakMap<object, { id: string; nodes: unknown[] }>();
const TIPS = new WeakMap<object, string>();
const CLICKS = new WeakMap<object, (e: unknown, cx: unknown) => void>();
const element = () => new Element();

function harness({ list = [] as any[], changed = {} as Record<string, { s: string; at: number }>, dismissed = {}, tabs = [{ id: "tab1", name: "Project", named: true }] as any[], paneCwds = {} as Record<string, string>, homeDir = "/Users/dev" } = {}) {
  const storage = new Map<string, string>();
  const runs: Array<{ name: string; args: unknown }> = [];
  if (Object.keys(changed).length) storage.set("agents.changed", JSON.stringify(changed));
  if (Object.keys(dismissed).length) storage.set("recent.dismissed", JSON.stringify(dismissed));
  const values = {
    View: class {}, div: element, image: element, svg: element, h_flex: element, v_flex: element,
    agents: () => list, terminals: () => list.map((a) => ({ address: a.address, state: "live", labels: {} })),
    panes: () => list.map((a) => ({ pane: a.pane, tab: a.tab, terminal: a.address, program: a.program, title: a.title, cwd: paneCwds[a.pane] ?? "/Users/dev/codes/project" })),
    focused: () => null, spaces: () => [{ id: "s1", folder: "/Users/dev/codes/project", tabs }],
    home: () => homeDir,
    hc: async () => ({ code: 0 }), run: (name: string, args: unknown) => { runs.push({ name, args }); }, shared: (k: string) => k === "agents.sort" ? "priority" : null, setAgentOrder: () => {},
    window: () => ({ visible: true }), layoutOptions: () => ({}), layout: () => ({ id: "sidebar", size: { px: 268 } }),
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) },
    theme: () => new Proxy({}, { get: () => "#000000" }),
  };
  const AgentList = new Function(...Object.keys(values), `${source}\nreturn AgentList;`)(...Object.values(values));
  const agents = new AgentList({ timer: { every() {} } }, true);
  agents.idleOpen = true;
  return { agents, storage, runs };
}

function idsOf(node: unknown, ids: string[] = []): string[] {
  if (Array.isArray(node)) { for (const child of node) idsOf(child, ids); return ids; }
  const state = STATES.get(node as object);
  if (!state) return ids;
  if (state.id) ids.push(state.id);
  for (const child of state.nodes) idsOf(child, ids);
  return ids;
}

function walk(node: unknown, visit: (el: object) => void): void {
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return; }
  const state = STATES.get(node as object);
  if (!state) return;
  visit(node as object);
  for (const child of state.nodes) walk(child, visit);
}

const agent = (address: string, status = "idle") => ({
  address, pane: `p-${address}`, tab: "tab1", space: "s1", space_name: "Project",
  program: { name: "Claude", key: "claude", agent: true }, title: address, status, seq: 1,
});

test("an idle agent that worked within two hours reads as Recently, not Idle", () => {
  const now = Date.now();
  const { agents } = harness({
    list: [agent("t1"), agent("t2")],
    changed: { t1: { s: "idle", at: now - 30 * 60 * 1000 }, t2: { s: "idle", at: now - 3 * 60 * 60 * 1000 } },
  });
  const ids = idsOf(agents.rows({}, false));
  expect(ids).toContain("agent-section-status-recent");
  expect(ids).toContain("agent-section-status-idle");
  // t1 is in Recently; t2 aged out to Idle.
  expect(ids).toContain("agent-recent-x-t1");
  expect(ids).not.toContain("agent-recent-x-t2");
});

test("a dismissed Recently row moves to Idle and stays there until it works again", () => {
  const now = Date.now();
  const { agents, storage } = harness({
    list: [agent("t1")],
    changed: { t1: { s: "idle", at: now - 30 * 60 * 1000 } },
  });
  expect(agents.dismissed("t1")).toBe(false);
  agents.dismiss("t1");
  expect(JSON.parse(storage.get("recent.dismissed")!)).toHaveProperty("t1");
  expect(agents.dismissed("t1")).toBe(true);
  const ids = idsOf(agents.rows({}, false));
  expect(ids).not.toContain("agent-recent-x-t1");
  // Working again is a later change, so the dismissal no longer applies.
  agents.changed.t1 = { s: "working", at: Date.now() + 1 };
  expect(agents.dismissed("t1")).toBe(false);
});

test("the core's own clock marks a just-finished agent Recently on a fresh window", () => {
  const now = Date.now();
  // A window that only just opened has no change stamp of its own; the core's
  // `since` says when the agent stopped.
  const { agents } = harness({ list: [{ ...agent("t1"), since: now - 10 * 60 * 1000 }, { ...agent("t2"), since: now - 5 * 60 * 60 * 1000 }] });
  agents.idleOpen = true;
  const ids = idsOf(agents.rows({}, false));
  expect(ids).toContain("agent-recent-x-t1");
  expect(ids).not.toContain("agent-recent-x-t2");
});

test("an agent row's hover label previews its note and where it lives", () => {
  const now = Date.now();
  const { agents } = harness({
    list: [{
      ...agent("t1", "blocked"),
      labels: { "hctui.goal": "Fix OAuth retry", "hctui.summary": "Waiting on the token" },
    }],
    changed: { t1: { s: "blocked", at: now - 3 * 60 * 1000 } },
  });
  const tips: string[] = [];
  walk(agents.rows({}, false), (el) => {
    const tip = TIPS.get(el);
    if (tip) tips.push(tip);
  });
  const tip = tips.find((t) => t.includes("Goal: Fix OAuth retry"));
  expect(tip).toBeDefined();
  expect(tip).toContain("Needs you · 3m");
  expect(tip).toContain("Summary: Waiting on the token");
  expect(tip).toContain("Project");
});

test("priority sections render in exact order Needs you, Done, Working, Recently, Idle with a single Recently header", () => {
  const now = Date.now();
  const { agents } = harness({
    list: [
      { ...agent("t-idle", "idle"), since: now - 5 * 60 * 60 * 1000 },
      { ...agent("t-recent-1", "idle"), since: now - 5 * 60 * 1000 },
      { ...agent("t-working", "working"), since: now - 2 * 60 * 1000 },
      { ...agent("t-done", "done"), since: now - 1 * 60 * 1000 },
      { ...agent("t-blocked", "blocked"), since: now - 3 * 60 * 1000 },
      // Second recently-idle agent with an older changed.at than t-idle's changed.at
      // (previously caused two separate Recently sections).
      { ...agent("t-recent-2", "idle"), since: now - 20 * 60 * 1000 },
    ],
    changed: {
      "t-idle": { s: "idle", at: now - 3 * 60 * 60 * 1000 },
      "t-recent-1": { s: "idle", at: now - 5 * 60 * 1000 },
      "t-recent-2": { s: "idle", at: now - 6 * 60 * 60 * 1000 },
      "t-working": { s: "working", at: now - 2 * 60 * 1000 },
      "t-done": { s: "done", at: now - 1 * 60 * 1000 },
      "t-blocked": { s: "blocked", at: now - 3 * 60 * 1000 },
    },
  });
  const sectionIds = idsOf(agents.rows({}, false)).filter((id) => id.startsWith("agent-section-"));
  expect(sectionIds).toEqual([
    "agent-section-status-blocked",
    "agent-section-status-done",
    "agent-section-status-working",
    "agent-section-status-recent",
    "agent-section-status-idle",
  ]);
});

test("agent row follows tab name live, shows machine on the same line, and shows path below", () => {
  const now = Date.now();
  const tabs = [
    { id: "tab1", name: "Fix OAuth login", named: true },
    { id: "tab2", name: "2", named: false },
  ];
  const { agents } = harness({
    list: [
      { ...agent("t1", "working"), tab: "tab1" },
      { ...agent("devbox/t2", "working"), tab: "tab2", labels: { "hctui.goal": "Review gateway" } },
    ],
    tabs,
    paneCwds: {
      "p-t1": "/Users/dev/codes/herdr-app",
      "p-devbox/t2": "/data00/codes/gateway",
    },
    changed: {
      t1: { s: "working", at: now - 60 * 1000 },
      "devbox/t2": { s: "working", at: now - 30 * 1000 },
    },
  });
  const textOf = (tree: unknown, id: string) => {
    let found: unknown[] | null = null;
    walk(tree, (el) => { if (STATES.get(el)!.id === id) found = STATES.get(el)!.nodes; });
    return found;
  };
  let tree = agents.rows({}, false);
  expect(textOf(tree, "agent-name-t1")).toEqual(["Fix OAuth login"]);
  expect(textOf(tree, "agent-machine-t1")).toEqual(["This computer"]);
  expect(textOf(tree, "agent-path-t1")).toEqual(["~/codes/herdr-app"]);
  expect(textOf(tree, "agent-name-devbox/t2")).toEqual(["Review gateway"]);
  expect(textOf(tree, "agent-machine-devbox/t2")).toEqual(["devbox"]);
  expect(textOf(tree, "agent-path-devbox/t2")).toEqual(["/data00/codes/gateway"]);

  // Renaming the tab updates the agent row's name immediately.
  tabs[0].name = "Renamed tab";
  tree = agents.rows({}, false);
  expect(textOf(tree, "agent-name-t1")).toEqual(["Renamed tab"]);
});

test("Idle rows show an x button that permanently deletes the agent", () => {
  const now = Date.now();
  const { agents, runs } = harness({
    list: [
      agent("t-recent", "idle"),
      agent("t-idle", "idle"),
      { ...agent("t-pinned", "idle"), pinned: true },
      agent("t-working", "working"),
    ],
    changed: {
      "t-recent": { s: "idle", at: now - 30 * 60 * 1000 },
      "t-idle": { s: "idle", at: now - 3 * 60 * 60 * 1000 },
      "t-pinned": { s: "idle", at: now - 3 * 60 * 60 * 1000 },
      "t-working": { s: "working", at: now - 5 * 60 * 1000 },
    },
  });
  const tree = agents.rows({}, false);
  const ids = idsOf(tree);
  expect(ids).toContain("agent-idle-x-t-idle");
  expect(ids).not.toContain("agent-idle-x-t-recent");
  expect(ids).not.toContain("agent-idle-x-t-pinned");
  expect(ids).not.toContain("agent-idle-x-t-working");

  let btn: object | null = null;
  walk(tree, (el) => { if (STATES.get(el)!.id === "agent-idle-x-t-idle") btn = el; });
  expect(btn).not.toBeNull();
  expect(TIPS.get(btn!)).toBe("Delete agent");

  agents.hovered = "t-idle";
  let stopped = false;
  let notified = false;
  CLICKS.get(btn!)!({}, { stop_propagation: () => { stopped = true; }, notify: () => { notified = true; } });
  expect(stopped).toBe(true);
  expect(notified).toBe(true);
  expect(agents.hovered).toBeNull();
  expect(runs).toEqual([{ name: "pane.close", args: { pane: "p-t-idle" } }]);
});

test("Idle remove falls back to terminal.kill when an agent has no pane", () => {
  const { agents, runs } = harness();
  let notified = false;
  agents.remove({ address: "t-orphan", pane: null }, { notify: () => { notified = true; } });
  expect(notified).toBe(true);
  expect(runs).toEqual([{ name: "terminal.kill", args: { terminal: "t-orphan" } }]);
});



