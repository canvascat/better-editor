import type { SidebarPane } from "../ui/sidebarState";
import { createStore } from "./createStore";

export interface ViewState {
  sourceMode: boolean;
  splitOpen: boolean;
  immersiveMode: boolean;
  focusMode: boolean;
  typewriterMode: boolean;
  sidebarOpen: boolean;
  sidebarPane: SidebarPane;
  outlineFitsRight: boolean;
  widthPopoverOpen: boolean;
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
    widthPopoverOpen: false,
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
  viewStore.setState({ immersiveMode });
}

export function setFocusMode(focusMode: boolean): void {
  viewStore.setState({ focusMode });
}

export function setTypewriterMode(typewriterMode: boolean): void {
  viewStore.setState({ typewriterMode });
}

export function setSidebarOpen(sidebarOpen: boolean): void {
  viewStore.setState({ sidebarOpen });
}

export function setSidebarPane(sidebarPane: SidebarPane): void {
  viewStore.setState({ sidebarPane });
}

export function setOutlineFitsRight(outlineFitsRight: boolean): void {
  viewStore.setState({ outlineFitsRight });
}

export function setWidthPopoverOpen(widthPopoverOpen: boolean): void {
  viewStore.setState({ widthPopoverOpen });
}
