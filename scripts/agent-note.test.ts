import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

// The shipped task-note dialog, without a window or a core.
const source = (await readFile(new URL("../defaults/mods/agent-note/main.js", import.meta.url), "utf8"))
  .replace(/^import .*;\n/gm, "").replace("export default class AgentNote", "class AgentNote");

function harness({ terminals = [] as any[], focused = null as any, props = {} as any } = {}) {
  const calls: string[][] = [];
  const overlays: unknown[] = [];
  const focus = { focused: "" };
  const values = {
    View: class {}, div: () => null, v_flex: () => null, h_flex: () => null,
    InputState: { new: ({ value }: { value: string }) => ({ value: () => value, on() {}, focus() {} }) },
    Input: () => null, terminals: () => terminals, focused: () => focused, theme: () => new Proxy({}, { get: () => "#000" }),
    props: () => props, closeOverlay: (id: unknown) => overlays.push(id), checking: () => false,
    hc: async (args: string[]) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; },
  };
  const AgentNote = new Function(...Object.keys(values), `${source}\nreturn AgentNote;`)(...Object.values(values));
  const note = new AgentNote();
  note.init({}, { focus_handle: () => ({ focus() {} }), timer: { after() {} }, spawn: (f: any) => f({ notify() {} }) });
  return { note, calls, overlays, focus };
}

test("the dialog opens for the agent it was given, with its note", () => {
  const { note } = harness({
    terminals: [{ address: "t1", labels: { "hctui.goal": "Fix  OAuth retry", "hctui.summary": "Tests green" } }],
    props: { terminal: "t1" },
  });
  expect(note.goal).toBe("Fix OAuth retry");
  expect(note.summary).toBe("Tests green");
});

test("opened from the palette, it falls back to the focused terminal", () => {
  const { note } = harness({
    terminals: [{ address: "t7", labels: { "hctui.goal": "Ship the sidebar" } }],
    focused: { terminal: "t7" },
    props: {},
  });
  expect(note.address()).toBe("t7");
  expect(note.goal).toBe("Ship the sidebar");
});

test("saving writes both labels in one call and closes the dialog", async () => {
  const { note, calls, overlays } = harness({ terminals: [{ address: "t1", labels: {} }], props: { terminal: "t1", overlay: "o9" } });
  note.goal = "  Fix OAuth\nretry ";
  note.summary = " Tests  green ";
  note.save({ notify() {}, spawn: (f: any) => f({ notify() {} }) });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls).toEqual([["label", "t1", "hctui.goal=Fix OAuth retry", "hctui.summary=Tests green"]]);
  expect(overlays).toEqual(["o9"]);
});
