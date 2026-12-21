import type { AppSettings } from "../services/bridge";
import { clampSidebarPreference, DEFAULT_SIDEBAR_WIDTH } from "../ui/sidebarState";
import { createStore } from "./createStore";

export const DEFAULT_EDITOR_FONT_SIZE = 15.5;
export const MIN_EDITOR_FONT_SIZE = 11;
export const MAX_EDITOR_FONT_SIZE = 32;
export const EDITOR_FONT_STEP = 1;
export const DEFAULT_EDITOR_LINE_HEIGHT = 1.82;
export const DEFAULT_EDITOR_WIDTH = 780;
export const MIN_EDITOR_WIDTH = 560;
export const MAX_EDITOR_WIDTH = 1600;

export function clampEditorFontSize(size: number): number {
  const safe = Number.isFinite(size) ? size : DEFAULT_EDITOR_FONT_SIZE;
  const clamped = Math.min(MAX_EDITOR_FONT_SIZE, Math.max(MIN_EDITOR_FONT_SIZE, safe));
  return Math.round(clamped * 10) / 10;
}

export function clampEditorLineHeight(lh: number): number {
  const safe = Number.isFinite(lh) ? lh : DEFAULT_EDITOR_LINE_HEIGHT;
  return Math.round(Math.min(2.6, Math.max(1.2, safe)) * 100) / 100;
}

export function clampEditorWidth(px: number): number {
  const safe = Number.isFinite(px) ? px : DEFAULT_EDITOR_WIDTH;
  return Math.round(Math.min(MAX_EDITOR_WIDTH, Math.max(MIN_EDITOR_WIDTH, safe)));
}

export function formatFontSizeLabel(size: number): string {
  return Number.isInteger(size) ? String(size) : size.toFixed(1);
}

export interface SettingsState {
  settings: AppSettings;
  bootReady: boolean;
  isSessionOwner: boolean;
  editorFontSize: number;
  editorLineHeight: number;
  editorWidth: number;
  editorFullWidth: boolean;
  sidebarWidth: number;
}

function createInitialSettingsState(): SettingsState {
  return {
    settings: {},
    bootReady: false,
    isSessionOwner: false,
    editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
    editorLineHeight: DEFAULT_EDITOR_LINE_HEIGHT,
    editorWidth: DEFAULT_EDITOR_WIDTH,
    editorFullWidth: false,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  };
}

export const settingsStore = createStore<SettingsState>(createInitialSettingsState);

export function getSettings(): AppSettings {
  return settingsStore.getState().settings;
}

export function hydrateSettings(loaded: AppSettings): void {
  const snapshot: AppSettings = { ...loaded };
  const rawWidth = snapshot.editorWidth ?? snapshot.editorMaxWidth ?? DEFAULT_EDITOR_WIDTH;
  settingsStore.setState({
    settings: snapshot,
    editorFontSize:
      typeof snapshot.editorFontSize === "number"
        ? clampEditorFontSize(snapshot.editorFontSize)
        : DEFAULT_EDITOR_FONT_SIZE,
    editorLineHeight:
      typeof snapshot.editorLineHeight === "number"
        ? clampEditorLineHeight(snapshot.editorLineHeight)
        : DEFAULT_EDITOR_LINE_HEIGHT,
    editorWidth: clampEditorWidth(rawWidth),
    editorFullWidth: snapshot.editorFullWidth === true,
    sidebarWidth:
      typeof snapshot.sidebarWidth === "number"
        ? clampSidebarPreference(snapshot.sidebarWidth)
        : DEFAULT_SIDEBAR_WIDTH,
  });
}

export function patchSettings(patch: Partial<AppSettings>): void {
  settingsStore.setState((state) => {
    const nextSettings: AppSettings = { ...state.settings, ...patch };
    const next: Partial<SettingsState> = { settings: nextSettings };
    if (patch.editorFontSize !== undefined) {
      next.editorFontSize = clampEditorFontSize(patch.editorFontSize);
    }
    if (patch.editorLineHeight !== undefined) {
      next.editorLineHeight = clampEditorLineHeight(patch.editorLineHeight);
    }
    if (patch.editorWidth !== undefined || patch.editorMaxWidth !== undefined) {
      const rawWidth = patch.editorWidth ?? patch.editorMaxWidth ?? state.editorWidth;
      next.editorWidth = clampEditorWidth(rawWidth);
    }
    if (patch.editorFullWidth !== undefined) {
      next.editorFullWidth = patch.editorFullWidth === true;
    }
    if (patch.sidebarWidth !== undefined) {
      next.sidebarWidth = clampSidebarPreference(patch.sidebarWidth);
    }
    return next;
  });
}

export function setBootReady(ready: boolean): void {
  settingsStore.setState({ bootReady: ready });
}

export function setSessionOwner(owner: boolean): void {
  settingsStore.setState({ isSessionOwner: owner });
}

export function setEditorFontSize(size: number): { next: number; changed: boolean } {
  const prev = settingsStore.getState();
  const next = clampEditorFontSize(size);
  const changed = next !== prev.editorFontSize;
  settingsStore.setState({
    editorFontSize: next,
    settings: { ...prev.settings, editorFontSize: next },
  });
  return { next, changed };
}

export function setEditorLineHeight(lh: number): number {
  const prev = settingsStore.getState();
  const clamped = clampEditorLineHeight(lh);
  settingsStore.setState({
    editorLineHeight: clamped,
    settings: { ...prev.settings, editorLineHeight: clamped },
  });
  return clamped;
}

export function setEditorWidth(
  px: number,
  fullWidth?: boolean,
): { width: number; fullWidth: boolean } {
  const prev = settingsStore.getState();
  const width = clampEditorWidth(px);
  const nextFullWidth = fullWidth ?? prev.editorFullWidth;
  settingsStore.setState({
    editorWidth: width,
    editorFullWidth: nextFullWidth,
    settings: {
      ...prev.settings,
      editorWidth: width,
      editorMaxWidth: width,
      editorFullWidth: nextFullWidth,
    },
  });
  return { width, fullWidth: nextFullWidth };
}

export function setSidebarWidth(px: number): number {
  const prev = settingsStore.getState();
  const next = clampSidebarPreference(px);
  settingsStore.setState({
    sidebarWidth: next,
    settings: { ...prev.settings, sidebarWidth: next },
  });
  return next;
}
