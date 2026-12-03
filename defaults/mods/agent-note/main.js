// A task note for an agent: a short goal and the latest conclusion, kept as
// terminal labels (`hctui.goal`, `hctui.summary`) so every Herdr client shows
// them — the sidebar's rows, a toast, the pane header. Opened from an agent's
// menu with props { terminal }; the sidebar's rows open it for their agent.
//
// The labels are written with `hc label`, the same call a person would make,
// and the app's terminals() carries them back. Empty text removes a label.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { terminals, focused, theme, props, closeOverlay, hc, checking } from "herdr";

const GOAL = "hctui.goal";
const SUMMARY = "hctui.summary";
const norm = (s) => (s ?? "").split(/\s+/).filter(Boolean).join(" ");

export default class AgentNote extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    const t = terminals().find((x) => x.address === this.address());
    this.goal = norm(t?.labels?.[GOAL]);
    this.summary = norm(t?.labels?.[SUMMARY]);
    this.error = null;
    this.saving = false;
    this.field = "goal";
    this.goalInput = this.input(cx, "What this agent is doing", () => this.goal, (v) => (this.goal = v));
    this.summaryInput = this.input(cx, "What it just finished, or asks", () => this.summary, (v) => (this.summary = v));
    cx.timer.after(600, () => this.focusField("goal"));
  }

  // The row or menu names its agent; the palette entry falls back to the
  // focused terminal, which is the one the person is looking at.
  address() {
    return props()?.terminal || focused()?.terminal || "";
  }

  input(cx, placeholder, read, write) {
    const state = InputState.new({ value: read() });
    state.on("change", (_e, cx) => { write(state.value()); cx.notify(); });
    state.on("focus", (_e, cx) => { this.field = placeholder.startsWith("What this agent") ? "goal" : "summary"; cx.notify(); });
    state.on("submit", (_e, cx) => { this.save(cx); });
    return state;
  }

  focusField(which) {
    this.field = which;
    (which === "goal" ? this.goalInput : this.summaryInput).focus();
  }

  save(cx) {
    if (this.saving) return;
    const address = this.address();
    if (!address) return;
    this.saving = true;
    this.error = null;
    cx.notify();
    // One call, both labels: the core writes them together, so no client sees half.
    const labels = { [GOAL]: norm(this.goal), [SUMMARY]: norm(this.summary) };
    cx.spawn(async (cx) => {
      let failure = null;
      try {
        const r = await hc(["label", address, `${GOAL}=${labels[GOAL]}`, `${SUMMARY}=${labels[SUMMARY]}`]);
        if (r.code !== 0) {
          let why = null;
          try { why = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
          failure = why || (r.stderr || r.stdout || "the core did not take it").trim();
        }
      } catch (e) {
        failure = String(e?.message ?? e);
      }
      this.saving = false;
      if (failure) this.error = failure;
      else closeOverlay(props().overlay);
      cx.notify();
    });
  }

  key(e, cx) {
    // The render context works for saving and repainting; an input's own
    // submit may hand us one whose scope is the field.
    this.cx = cx;
    if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
    else if (e.key === "enter" && (e.modifiers?.control || e.modifiers?.platform)) { this.save(cx); cx.stop_propagation(); }
    else if (e.key === "tab") { this.focusField(this.field === "goal" ? "summary" : "goal"); cx.stop_propagation(); }
  }

  render(cx) {
    this.cx = cx;
    const t = theme();
    const term = terminals().find((x) => x.address === this.address());
    const name = term?.name || term?.title || this.address();
    const label = (text) => div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover((s) => s.opacity(0.88)).on_click(action).child(text);
    const input = (state, which) => Input.new(state).h(36).px(10).rounded(9).border_1()
      .border_color(this.field === which ? t.accent : t.input).bg(t.background).text_size(12.8).text_color(t.foreground);
    return v_flex().id("agent-note").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Task note"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(2).text_size(12).text_color(t.muted).child(name))
      .child(label("Goal: what this agent is doing"))
      .child(input(this.goalInput, "goal"))
      .child(label("Summary: what it just finished, or asks"))
      .child(input(this.summaryInput, "summary"))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(!checking(), (el) => el.child(div().pt(8).text_size(11).text_color(t.dim)
        .child("Kept on the terminal as hctui.goal and hctui.summary, so every client shows it.")))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("note-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("note-save", this.saving ? "Saving…" : "Save", true, () => this.save(this.cx))));
  }
}
