import { layout, layoutOptions, run, setShared, shared, window } from "herdr";

export const SIDEBAR = { id: "sidebar" };
export const DEFAULT_SIDEBAR_WIDTH = 268;
export const expanded = width => typeof width === "number" && width >= 160;
export const railWidth = () => window()?.platform === "macos" ? 76 : 44;
export const sidebarMode = () => layoutOptions().sidebar_button === "hide" ? "hide" : "rail";
export const sidebarWidthKey = (name = shared("layout")) => JSON.stringify(["sidebar.width", name]);
export const resizeSidebar = px => run("layout.resize", { ...SIDEBAR, px });
// A hidden sidebar leaves the sheet at the window's edge, so a margin takes its place.
// Both changes go out together: one resize for the terminals, not two.
const MARGIN = { id: "sheet-left-margin" };
export const hideSidebar = () => { run("layout.hide", SIDEBAR); run("layout.show", MARGIN); };
export const showSidebar = () => { run("layout.show", SIDEBAR); run("layout.hide", MARGIN); };

export function rememberWidth(root, sidebar) {
  if (!sidebar || (!sidebar.hidden && expanded(sidebar.size?.px))) return;
  const key = sidebarWidthKey();
  if (expanded(shared(key))) return;
  const source = root?.cloned_from?.name;
  const inherited = [
    sidebar.size?.px,
    source ? shared(sidebarWidthKey(source)) : null,
    shared("sidebar.width"),
  ].find(expanded);
  if (inherited !== undefined) setShared(key, inherited);
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// The Spaces/Agents split. With Settings > Look's "Sidebar split" on Fit
// content, each list grows with the rows it shows and the other takes what is
// left; Half keeps the even split. A person's own drag of the line wins: once
// the sizes differ from what this set, it leaves the line alone until the
// option changes.
const SPLIT_KEY = "sidebar.split";
const SPLIT_MAX = 40;

function splitWeight(part) {
  const node = findNode(layout(), part);
  return node?.size?.weight ?? null;
}

export function fitSplit(part, rows) {
  const fit = layoutOptions().sidebar_split === "fit";
  const stored = shared(SPLIT_KEY) ?? {};
  const mine = stored[part];
  const now = splitWeight(part);
  if (now === null) return;
  if (!fit) {
    // Back to Half: only a size this set goes back to 1; a person's own stays.
    if (mine !== undefined && now === mine) run("layout.resize", { id: part, weight: 1 });
    if (mine !== undefined) {
      const { [part]: _gone, ...rest } = stored;
      setShared(SPLIT_KEY, Object.keys(rest).length ? rest : null);
    }
    return;
  }
  // The person moved the line since this last set it: keep their choice.
  if (mine !== undefined && now !== mine) return;
  const weight = Math.min(SPLIT_MAX, Math.max(1, rows));
  if (now !== weight) run("layout.resize", { id: part, weight });
  if (mine !== weight) setShared(SPLIT_KEY, { ...stored, [part]: weight });
}

export function toggleSidebar() {
  const root = layout();
  const sidebar = findNode(root, SIDEBAR.id);
  if (!sidebar) return;
  const width = sidebar.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
  if (sidebar.hidden || !expanded(width)) {
    rememberWidth(root, sidebar);
    const remembered = shared(sidebarWidthKey());
    resizeSidebar(expanded(width) ? width : expanded(remembered) ? remembered : DEFAULT_SIDEBAR_WIDTH);
    if (sidebar.hidden) showSidebar();
    return;
  }
  setShared(sidebarWidthKey(), width);
  if (sidebarMode() === "hide") hideSidebar();
  else resizeSidebar(railWidth());
}
