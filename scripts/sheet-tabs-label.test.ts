import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

// The tab bar's label rule, without a window: an agent's task note names a tab
// nobody named, and a name the person gave always stays.
const source = (await readFile(new URL("../defaults/mods/sheet-tabs/main.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace(/^export (default )?/gm, "");
const label = new Function("View", "localStorage", `${source}\nreturn label;`)(class {}, { getItem: () => null, setItem() {} }) as (tab: { name: string; named: boolean }, lead: unknown) => string;

const claude = { program: { key: "claude", name: "Claude Code", agent: true }, terminal: "t1", title: "claude" };

test("an agent's task note names a tab nobody named", () => {
  expect(label({ name: "", named: false }, { ...claude, labels: { "hctui.goal": "Fix OAuth retry" } })).toBe("Fix OAuth retry");
  // A name the person gave wins, as a pane or tab name does everywhere.
  expect(label({ name: "login", named: true }, { ...claude, labels: { "hctui.goal": "Fix OAuth retry" } })).toBe("login");
  // Without a note the program's live title still names it.
  expect(label({ name: "", named: false }, { ...claude, title: "web login" })).toBe("web login");
});
