import { flushReactUpdate } from "../ui/reactMount";
import type { SidebarPane } from "../ui/sidebarState";
import { createStore } from "./createStore";

export interface OutlineListItem {
  level: number;
  text: string;
  pos: number;
}

export type OutlineEmptyMode = "none" | "large-file" | "empty";

export interface ViewState {
  sourceMode: boolean;
  splitOpen: boolean;
  immersiveMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  sidebarOpen: boolean;
  sidebarPane: SidebarPane;
  outlineFitsRight: boolean;
  outlineItems: OutlineListItem[];
  outlineCountText: string;
  outlineEmptyMode: OutlineEmptyMode;
  widthPopoverOpen: boolean;
  docLoading: boolean;
  displaySource: boolean;
  displaySplit: boolean;
  splitSyncScroll: boolean;
  wordsText: string;
  wordsTitle: string;
  readTimeText: string;
  showReadTime: boolean;
  perfText: string;
}

function createInitialViewState(): ViewState {
  return {
    sourceMode: false,
    splitOpen: false,
    immersiveMode: false,
    focusMode: false,
    typewriterMode: false,
    sidebarOpen: true,
    sidebarPane: "files",
    outlineFitsRight: false,
    outlineItems: [],
    outlineCountText: "",
    outlineEmptyMode: "none",
    widthPopoverOpen: false,
    docLoading: false,
    displaySource: false,
    displaySplit: false,
    splitSyncScroll: true,
    wordsText: "0 字",
    wordsTitle: "",
    readTimeText: "",
    showReadTime: true,
    perfText: "就绪",
  };
}

export const viewStore = createStore<ViewState>(createInitialViewState);

export function getViewState(): ViewState {
  return viewStore.getState();
}

export function setSourceMode(sourceMode: boolean): void {
  viewStore.setState({ sourceMode });
}

export function setSplitOpen(splitOpen: boolean): void {
  viewStore.setState({ splitOpen });
}

export function setImmersiveMode(immersiveMode: boolean): void {
  flushReactUpdate(() => {
    viewStore.setState({ immersiveMode });
  });
}

export function setFocusMode(focusMode: boolean): void {
  viewStore.setState({ focusMode });
}

export function setTypewriterMode(typewriterMode: boolean): void {
  viewStore.setState({ typewriterMode });
}

export function setSidebarOpen(sidebarOpen: boolean): void {
  flushReactUpdate(() => {
    viewStore.setState({ sidebarOpen });
  });
}

export function setSidebarPane(sidebarPane: SidebarPane): void {
  viewStore.setState({ sidebarPane });
}

export function setOutlineFitsRight(outlineFitsRight: boolean): void {
  if (viewStore.getState().outlineFitsRight === outlineFitsRight) return;
  flushReactUpdate(() => {
    viewStore.setState({ outlineFitsRight });
  });
}

export function setOutlineViewState(
  patch: Partial<Pick<ViewState, "outlineItems" | "outlineCountText" | "outlineEmptyMode">>,
): void {
  flushReactUpdate(() => {
    viewStore.setState(patch);
  });
}

export function setWidthPopoverOpen(widthPopoverOpen: boolean): void {
  flushReactUpdate(() => {
    viewStore.setState({ widthPopoverOpen });
  });
}

export function setDocLoading(docLoading: boolean): void {
  flushReactUpdate(() => {
    viewStore.setState({ docLoading });
  });
}

export function setDisplayModeState(patch: {
  displaySource: boolean;
  displaySplit: boolean;
}): void {
  flushReactUpdate(() => {
    viewStore.setState(patch);
  });
}

export function setSplitSyncScrollUi(splitSyncScroll: boolean): void {
  flushReactUpdate(() => {
    viewStore.setState({ splitSyncScroll });
  });
}

export function setStatusMetrics(
  patch: Partial<
    Pick<ViewState, "wordsText" | "wordsTitle" | "readTimeText" | "showReadTime" | "perfText">
  >,
): void {
  flushReactUpdate(() => {
    viewStore.setState(patch);
  });
}
