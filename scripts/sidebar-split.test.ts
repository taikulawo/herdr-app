import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

// Settings > Look's Sidebar split, without a window: the fit logic reads the
// layout and writes weights through layout.resize.
const source = (await readFile(new URL("../defaults/mods/sheet-side/sidebar.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace(/^export /gm, "");

function harness({ mode = "half", weights = { spaces: 1, agents: 1 } as Record<string, number>, stored = {} as Record<string, unknown> } = {}) {
  const calls: unknown[][] = [];
  const sharedStore: Record<string, unknown> = {};
  if (Object.keys(stored).length) sharedStore["sidebar.split"] = stored;
  const node = (id: string) => ({ id, size: weights[id] === undefined ? undefined : { weight: weights[id] } });
  const tree = { id: "root", children: [{ id: "sidebar", children: [node("spaces"), node("agents")] }] };
  const values = {
    layout: () => tree,
    layoutOptions: () => ({ sidebar_split: mode }),
    run: (...args: unknown[]) => calls.push(args),
    setShared: (key: string, value: unknown) => { sharedStore[key] = value; },
    shared: (key: string) => sharedStore[key] ?? null,
    window: () => ({ platform: "linux" }),
  };
  const mod = new Function(...Object.keys(values), `${source}\nreturn { fitSplit };`)(...Object.values(values)) as { fitSplit: (part: string, rows: number) => void };
  return { fit: mod.fitSplit, calls, sharedStore, weights };
}

test("Fit content grows a list with its rows and sets it once", () => {
  const { fit, calls, weights } = harness({ mode: "fit" });
  fit("spaces", 5);
  expect(calls).toEqual([["layout.resize", { id: "spaces", weight: 5 }]]);
  weights.spaces = 5; // layout.resize applied
  calls.length = 0;
  fit("spaces", 5);
  expect(calls).toEqual([]);
});

test("Fit content leaves a line the person dragged alone", () => {
  // The last fit set 5; the person has since dragged it to 2.
  const { fit, calls } = harness({ mode: "fit", weights: { spaces: 2, agents: 1 }, stored: { spaces: 5 } });
  fit("spaces", 9);
  expect(calls).toEqual([]);
});

test("Half puts back only a size Fit set, and forgets it", () => {
  const mine = harness({ mode: "half", weights: { spaces: 5, agents: 1 }, stored: { spaces: 5 } });
  mine.fit("spaces", 9);
  expect(mine.calls).toEqual([["layout.resize", { id: "spaces", weight: 1 }]]);
  expect(mine.sharedStore["sidebar.split"]).toBeNull();
  // A line the person dragged stays where they put it.
  const theirs = harness({ mode: "half", weights: { spaces: 3, agents: 1 }, stored: { spaces: 5 } });
  theirs.fit("spaces", 9);
  expect(theirs.calls).toEqual([]);
});

test("Fit content never asks for less than an even share or more than a full list", () => {
  // A list with no rows keeps the even share; a long one stops growing at 40.
  const { fit, calls } = harness({ mode: "fit" });
  fit("agents", 0);
  expect(calls).toEqual([]);
  fit("agents", 400);
  expect(calls).toEqual([["layout.resize", { id: "agents", weight: 40 }]]);
});
