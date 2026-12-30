import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Copy,
  Download,
  FileCode,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Printer,
  Send,
  Smartphone,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import { APP_NAME } from "@/appInfo";
import { CardSkinPicker } from "@/components/CardSkinPicker";
import { SettingsGroupCard, SettingsRow } from "@/components/SettingsPrimitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { renderQuoteCard, type PublishPlatform, type PublishThemeKey } from "@/services/publish";
import {
  setPublishDialogState,
  type PublishDialogState,
  type PublishTab,
} from "@/store/dialogStore";
import { useDialogStore } from "@/store/useStore";
import { migrateSkinId } from "@/styles/skins";
import {
  closePublishDialog,
  handleCopyPublishArticle,
  handleCopyQuoteCard,
  handleExportDocx,
  handleExportEpub,
  handleExportHtml,
  handleExportMarkdown,
  handleExportPdf,
  handlePublishCnFix,
  handlePublishPlatformChange,
  handlePublishPreviewWidthChange,
  handlePublishThemeChange,
  handleSaveQuoteCard,
  isSamePublishTab,
  notifyPublishTabChanged,
  switchPublishTab,
} from "@/ui/publishDialog";
import { attachOverlayScrollbar } from "@/ui/overlayScrollbar";
import { flushReactUpdate } from "@/ui/reactMount";

const MultiCardStudio = lazy(() => import("./MultiCardStudio"));

const PUB_PANE_CLASS = "pub-pane flex min-h-0 flex-1 flex-col gap-3.5 px-6 pt-5 pb-5 max-md:px-4";
const PAGE_TITLE_CLASS =
  "m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]";

const PUBLISH_TABS: {
  id: PublishTab;
  labelKey: MessageKey;
  descKey: MessageKey;
  icon: LucideIcon;
}[] = [
  { id: "wechat", labelKey: "publish.tabWechat", descKey: "publish.tabWechatDesc", icon: Send },
  { id: "card", labelKey: "publish.tabCard", descKey: "publish.tabCardDesc", icon: ImageIcon },
  { id: "export", labelKey: "publish.tabExport", descKey: "publish.tabExportDesc", icon: Download },
];

const PLATFORM_OPTIONS: {
  id: PublishPlatform;
  labelKey: MessageKey;
  descKey: MessageKey;
}[] = [
  { id: "wechat", labelKey: "publish.platformWechat", descKey: "publish.platformWechatDesc" },
  { id: "zhihu", labelKey: "publish.platformZhihu", descKey: "publish.platformZhihuDesc" },
  { id: "juejin", labelKey: "publish.platformJuejin", descKey: "publish.platformJuejinDesc" },
];

const THEME_OPTIONS: {
  key: PublishThemeKey;
  labelKey: MessageKey;
  titleKey: MessageKey;
  color: string;
}[] = [
  {
    key: "blue",
    labelKey: "publish.themeBlue",
    titleKey: "publish.themeBlueTitle",
    color: "#2563eb",
  },
  {
    key: "simple",
    labelKey: "publish.themeSimple",
    titleKey: "publish.themeSimpleTitle",
    color: "#374151",
  },
  {
    key: "tech",
    labelKey: "publish.themeTech",
    titleKey: "publish.themeTechTitle",
    color: "#0f766e",
  },
];

function ExportRowIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-black/5 dark:border-white/10",
        className,
      )}
    >
      <Icon className="size-4" strokeWidth={1.8} />
    </span>
  );
}

function ExportFormatRow({
  icon,
  iconClassName,
  title,
  ext,
  description,
  children,
}: {
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  ext: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <SettingsRow
      title={
        <span className="flex items-center gap-3">
          <ExportRowIcon icon={icon} className={iconClassName} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--ui-heading)]">
              <span>{title}</span>
              <code className="rounded bg-[var(--ui-panel)] px-1.5 py-0.5 font-mono text-[10.5px] font-normal text-[var(--ui-muted)]">
                {ext}
              </code>
            </span>
            <small className="text-[12px] font-normal leading-snug text-[var(--ui-muted)]">
              {description}
            </small>
          </span>
        </span>
      }
      className="min-h-[68px]"
    >
      {children}
    </SettingsRow>
  );
}

// 独立于 Dialog 外壳挂载，确保 Radix Portal 子树渲染后再执行 useLayoutEffect 绑定原生 ref 与事件
function EpubExportRow({ open }: { open: boolean }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!open) active.current?.abort();
  }, [open]);
  const start = () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    void handleExportEpub(controller.signal).finally(() => {
      active.current = null;
      setBusy(false);
    });
  };
  return (
    <ExportFormatRow
      icon={BookOpen}
      iconClassName="bg-violet-500/10 text-violet-600 dark:bg-violet-400/15 dark:text-violet-300"
      title={t("publish.exportEpubTitle")}
      ext=".epub"
      description={t("publish.exportEpubDesc")}
    >
      {busy && (
        <Button variant="ghost" size="sm" onClick={() => active.current?.abort()}>
          {t("common.cancel")}
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={start} disabled={busy}>
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="size-3.5" aria-hidden="true" />
        )}
        {busy ? t("publish.exportEpubBusy") : t("publish.exportEpubBtn")}
      </Button>
    </ExportFormatRow>
  );
}

function PublishDialogBody({ publish }: { publish: PublishDialogState }) {
  const { t } = useI18n();
  const [multiCard, setMultiCard] = useState(false);
  const platformRef = useRef<HTMLSelectElement | null>(null);
  const themeRef = useRef<HTMLSelectElement | null>(null);
  const btnCnFixRef = useRef<HTMLButtonElement | null>(null);
  const cardTextRef = useRef<HTMLTextAreaElement | null>(null);
  const cardAuthorRef = useRef<HTMLInputElement | null>(null);
  const cardSkinRef = useRef<HTMLInputElement | null>(null);
  const cardHintRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = previewStageRef.current;
    if (!el || !publish.open || publish.tab !== "wechat") return;
    return attachOverlayScrollbar(el);
  }, [publish.open, publish.tab]);

  const redrawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const text = cardTextRef.current?.value ?? "";
    const author = cardAuthorRef.current?.value ?? "";
    const skin = cardSkinRef.current?.value || publish.cardSkin;
    const { truncated } = renderQuoteCard(canvas, text, author, skin);
    const hint = cardHintRef.current;
    if (hint) {
      hint.hidden = !truncated;
      hint.textContent = truncated ? t("publish.cardTruncatedHint") : "";
    }
  }, [publish.cardSkin, t]);

  // 同步隐藏原生下拉框值（兼容非受控 DOM 操作与测试派发 change 事件）
  useLayoutEffect(() => {
    if (platformRef.current && platformRef.current.value !== publish.platform) {
      platformRef.current.value = publish.platform;
    }
    if (themeRef.current && themeRef.current.value !== publish.themeKey) {
      themeRef.current.value = publish.themeKey;
    }
  }, [publish.platform, publish.themeKey]);

  // 每次打开弹窗时重置金句文案与署名（避免切换卡片风格时覆盖用户输入）
  useLayoutEffect(() => {
    if (cardTextRef.current) cardTextRef.current.value = publish.cardText;
    if (cardAuthorRef.current) cardAuthorRef.current.value = publish.cardAuthor;
  }, [publish.openSeq, publish.cardText, publish.cardAuthor]);

  // 每次打开或切换风格时同步隐藏字段并重绘画布
  useLayoutEffect(() => {
    if (cardSkinRef.current) cardSkinRef.current.value = publish.cardSkin;
    redrawCard();
  }, [publish.openSeq, publish.cardSkin, redrawCard]);

  // 使用 useLayoutEffect 确保 flushSync 打开弹窗后原生事件监听立即就绪
  useLayoutEffect(() => {
    const platformEl = platformRef.current;
    const themeEl = themeRef.current;
    const btnCnFix = btnCnFixRef.current;
    const cardTextEl = cardTextRef.current;
    const cardAuthorEl = cardAuthorRef.current;
    const cardSkinEl = cardSkinRef.current;

    const onPlatformChange = () => {
      if (!platformEl) return;
      handlePublishPlatformChange(platformEl.value as PublishPlatform);
    };
    const onThemeChange = () => {
      if (!themeEl) return;
      handlePublishThemeChange(themeEl.value as PublishThemeKey);
    };
    // 切换标签后必须在捕获阶段拦截排版按钮，避免影响后续监听或改到另一篇
    const onCnFixCapture = (event: MouseEvent) => {
      if (isSamePublishTab()) return;
      event.stopImmediatePropagation();
      notifyPublishTabChanged();
    };
    const onCardFieldChange = () => redrawCard();

    platformEl?.addEventListener("change", onPlatformChange);
    themeEl?.addEventListener("change", onThemeChange);
    btnCnFix?.addEventListener("click", onCnFixCapture, true);
    cardTextEl?.addEventListener("input", onCardFieldChange);
    cardTextEl?.addEventListener("change", onCardFieldChange);
    cardAuthorEl?.addEventListener("input", onCardFieldChange);
    cardAuthorEl?.addEventListener("change", onCardFieldChange);
    cardSkinEl?.addEventListener("input", onCardFieldChange);
    cardSkinEl?.addEventListener("change", onCardFieldChange);

    return () => {
      platformEl?.removeEventListener("change", onPlatformChange);
      themeEl?.removeEventListener("change", onThemeChange);
      btnCnFix?.removeEventListener("click", onCnFixCapture, true);
      cardTextEl?.removeEventListener("input", onCardFieldChange);
      cardTextEl?.removeEventListener("change", onCardFieldChange);
      cardAuthorEl?.removeEventListener("input", onCardFieldChange);
      cardAuthorEl?.removeEventListener("change", onCardFieldChange);
      cardSkinEl?.removeEventListener("input", onCardFieldChange);
      cardSkinEl?.removeEventListener("change", onCardFieldChange);
    };
  }, [redrawCard]);

  const safeCardSkin = migrateSkinId(publish.cardSkin);
  const activePlatformMeta =
    PLATFORM_OPTIONS.find((item) => item.id === publish.platform) ?? PLATFORM_OPTIONS[0];

  return (
    <>
      <DialogTitle id="pub-title" className="sr-only">
        {t("publish.title")}
      </DialogTitle>

      {/* 左侧导航栏（与设置中心 / 云端仓库统一） */}
      <aside className="flex w-[196px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-md:w-full max-md:border-r-0 max-md:border-b max-md:p-2.5">
        <div className="mb-2 px-2.5 pt-1 text-[11.5px] font-medium text-[var(--ui-muted)] max-md:hidden">
          {t("publish.title")}
        </div>

        <nav
          role="tablist"
          aria-label={t("publish.navLabel")}
          aria-orientation="vertical"
          className="flex flex-1 flex-col gap-1 max-md:flex-row max-md:overflow-x-auto max-md:pr-9"
        >
          {PUBLISH_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = publish.tab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-pub={tab.id}
                onClick={() => switchPublishTab(tab.id)}
                className={cn(
                  "ptab flex w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 max-md:w-auto max-md:py-1.5",
                  active
                    ? "active bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] text-[var(--ui-heading)]"
                    : "text-[var(--ui-text2)] hover:bg-[color-mix(in_srgb,var(--ui-text)_4%,transparent)] hover:text-[var(--ui-text)]",
                )}
              >
                <Icon
                  className={cn(
                    "size-[15px] shrink-0",
                    active ? "text-[var(--ui-accent)]" : "opacity-75",
                  )}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span
                    className={cn(
                      "truncate text-[13px] leading-tight",
                      active ? "font-medium" : "font-normal",
                    )}
                  >
                    {t(tab.labelKey)}
                  </span>
                  <span className="truncate text-[10.5px] leading-tight text-[var(--ui-muted)] max-md:hidden">
                    {t(tab.descKey)}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-[var(--ui-muted)] max-md:hidden">
          <p className="m-0 font-medium text-[var(--ui-text2)]">{t("publish.styleNoteTitle")}</p>
          <p className="m-0 mt-0.5 opacity-85">{t("publish.styleNoteDesc")}</p>
        </div>
      </aside>

      {/* 右侧画布 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]">
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label={t("common.close")}
        >
          <X className="size-3.5" aria-hidden="true" />
        </DialogClose>

        {/* 三个面板在弹窗打开期间保持挂载，确保金句画布与输入节点可随时读取 */}
        <div
          id="pub-pane-wechat"
          className={cn(PUB_PANE_CLASS, publish.tab !== "wechat" && "hidden")}
        >
          <div className="flex flex-wrap items-end justify-between gap-2 pr-9">
            <div className="flex flex-col gap-0.5">
              <h2 className={PAGE_TITLE_CLASS}>{t("publish.tabWechat")}</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">
                {t(activePlatformMeta.descKey)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                id="btn-cn-fix"
                ref={btnCnFixRef}
                variant="outline"
                size="sm"
                className="h-8 text-[12.5px]"
                title={t("publish.cnFixTitle")}
                onClick={handlePublishCnFix}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                {t("publish.cnFix")}
              </Button>
              <Button
                id="btn-pub-copy"
                size="sm"
                className="h-8 text-[12.5px]"
                disabled={publish.previewLoading}
                onClick={() => void handleCopyPublishArticle()}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                {t("publish.copyArticle")}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[var(--ui-card)] px-2.5 py-1.5">
            {/* 保留真实 select 供既有测试与原生 change 事件契约同步 */}
            <select
              id="pub-platform"
              ref={platformRef}
              defaultValue={publish.platform}
              aria-hidden="true"
              tabIndex={-1}
              className="sr-only"
            >
              {PLATFORM_OPTIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {t(item.labelKey)}
                </option>
              ))}
            </select>
            <select
              id="pub-theme"
              ref={themeRef}
              defaultValue={publish.themeKey}
              aria-hidden="true"
              tabIndex={-1}
              className="sr-only"
            >
              {THEME_OPTIONS.map((item) => (
                <option key={item.key} value={item.key}>
                  {t(item.titleKey)}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup aria-label={t("publish.targetPlatformAria")} className="shrink-0">
                {PLATFORM_OPTIONS.map((item) => (
                  <ToggleGroupItem
                    key={item.id}
                    data-pub-platform={item.id}
                    active={publish.platform === item.id}
                    title={t(item.descKey)}
                    onClick={() => handlePublishPlatformChange(item.id)}
                  >
                    {t(item.labelKey)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>

              <span
                aria-hidden="true"
                className="h-4 w-px bg-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] max-sm:hidden"
              />

              <ToggleGroup aria-label={t("publish.themeAria")} className="shrink-0">
                {THEME_OPTIONS.map((item) => (
                  <ToggleGroupItem
                    key={item.key}
                    data-pub-theme={item.key}
                    active={publish.themeKey === item.key}
                    title={t(item.titleKey)}
                    onClick={() => handlePublishThemeChange(item.key)}
                  >
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{t(item.labelKey)}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <ToggleGroup aria-label={t("publish.previewWidthAria")} className="shrink-0">
              <ToggleGroupItem
                data-pub-width="desktop"
                active={publish.previewWidth === "desktop"}
                title={t("publish.previewDesktopTitle")}
                onClick={() => handlePublishPreviewWidthChange("desktop")}
              >
                <Monitor className="size-3.5" aria-hidden="true" />
                <span>{t("publish.previewDesktop")}</span>
              </ToggleGroupItem>
              <ToggleGroupItem
                data-pub-width="mobile"
                active={publish.previewWidth === "mobile"}
                title={t("publish.previewMobileTitle")}
                onClick={() => handlePublishPreviewWidthChange("mobile")}
              >
                <Smartphone className="size-3.5" aria-hidden="true" />
                <span>{t("publish.previewMobile")}</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="relative flex min-h-0 flex-1">
            <div
              ref={previewStageRef}
              className="pub-preview-stage flex min-h-0 flex-1 items-start justify-center overflow-y-auto rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_68%,var(--ui-bg))] px-5 py-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {publish.previewLoading ? (
                <div
                  id="pub-preview"
                  className={cn(
                    "pub-preview box-border min-h-full w-full max-w-full min-w-0 overflow-x-hidden rounded-[10px] border border-slate-900/[0.07] bg-white px-[30px] py-[26px] text-[#1f2937] shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_24px_-10px_rgba(15,23,42,0.14)] transition-[max-width,border-radius,padding] duration-200",
                    publish.previewWidth === "mobile" &&
                      "is-mobile mb-2 min-h-0 max-w-[375px] rounded-[26px] px-4 pt-3.5 pb-6 shadow-[0_0_0_5px_#242834,0_0_0_6px_#697080,0_14px_32px_#10162840] before:mx-auto before:mb-5 before:block before:h-[5px] before:w-14 before:rounded-[5px] before:bg-[#242834] before:content-['']",
                  )}
                >
                  {t("publish.previewLoading")}
                </div>
              ) : (
                <div
                  id="pub-preview"
                  className={cn(
                    "pub-preview box-border min-h-full w-full max-w-full min-w-0 overflow-x-hidden rounded-[10px] border border-slate-900/[0.07] bg-white px-[30px] py-[26px] text-[#1f2937] shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_24px_-10px_rgba(15,23,42,0.14)] transition-[max-width,border-radius,padding] duration-200",
                    publish.previewWidth === "mobile" &&
                      "is-mobile mb-2 min-h-0 max-w-[375px] rounded-[26px] px-4 pt-3.5 pb-6 shadow-[0_0_0_5px_#242834,0_0_0_6px_#697080,0_14px_32px_#10162840] before:mx-auto before:mb-5 before:block before:h-[5px] before:w-14 before:rounded-[5px] before:bg-[#242834] before:content-['']",
                  )}
                  dangerouslySetInnerHTML={{ __html: publish.previewHtml }}
                />
              )}
            </div>
          </div>
        </div>

        <div id="pub-pane-card" className={cn(PUB_PANE_CLASS, publish.tab !== "card" && "hidden")}>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-9">
            <div className="flex flex-col gap-0.5">
              <h2 className={PAGE_TITLE_CLASS}>{t("publish.tabCard")}</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">
                {multiCard ? t("publish.cardSubtitleMulti") : t("publish.cardSubtitleSingle")}
              </p>
            </div>
            <ToggleGroup aria-label={t("publish.cardModeAria")} className="shrink-0">
              <ToggleGroupItem active={!multiCard} onClick={() => setMultiCard(false)}>
                {t("publish.cardModeSingle")}
              </ToggleGroupItem>
              <ToggleGroupItem active={multiCard} onClick={() => setMultiCard(true)}>
                {t("publish.cardModeMulti")}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {multiCard && publish.open && publish.tab === "card" && (
            <Suspense
              fallback={
                <p role="status" className="m-0 text-xs text-[var(--ui-muted)]">
                  {t("publish.cardLoadingMulti")}
                </p>
              }
            >
              <MultiCardStudio key={publish.openSeq} initialSkin={publish.cardSkin} />
            </Suspense>
          )}

          <div
            hidden={multiCard}
            className={cn(
              "card-studio grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_312px]",
              multiCard && "!hidden",
            )}
          >
            <div className="card-controls flex min-h-0 flex-col gap-3">
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
                <div className="flex flex-col gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-4">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="card-text" className="text-[12px] text-[var(--ui-text2)]">
                      {t("publish.cardTextLabel")}
                    </Label>
                    <Textarea
                      id="card-text"
                      ref={cardTextRef}
                      rows={5}
                      defaultValue={publish.cardText}
                      placeholder={t("publish.cardTextPlaceholder")}
                      className="resize-none bg-[var(--ui-sheet)] text-[13px] leading-relaxed"
                    />
                    <small
                      id="card-length-hint"
                      ref={cardHintRef}
                      role="status"
                      className="text-[11px] text-amber-600 dark:text-amber-400"
                      hidden
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="card-author" className="text-[12px] text-[var(--ui-text2)]">
                      {t("publish.cardAuthorLabel")}
                    </Label>
                    <Input
                      id="card-author"
                      ref={cardAuthorRef}
                      type="text"
                      defaultValue={publish.cardAuthor}
                      placeholder={t("publish.cardAuthorPlaceholder", { appName: APP_NAME })}
                      className="bg-[var(--ui-sheet)] text-[13px]"
                    />
                  </div>
                </div>

                <div className="card-skin-field flex flex-col gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-4">
                  <span className="field-label text-[12px] font-medium text-[var(--ui-text2)]">
                    {t("publish.cardSkinLabel")}
                  </span>
                  <CardSkinPicker
                    id="card-skin-picker"
                    value={safeCardSkin}
                    onChange={(skinId) => {
                      if (cardSkinRef.current) cardSkinRef.current.value = skinId;
                      flushReactUpdate(() => {
                        setPublishDialogState({ cardSkin: skinId });
                      });
                    }}
                  />
                  <input
                    type="hidden"
                    id="card-skin"
                    ref={cardSkinRef}
                    defaultValue={safeCardSkin}
                    readOnly
                  />
                </div>
              </div>

              <div className="card-btns flex shrink-0 items-center gap-2 pt-0.5">
                <Button
                  id="btn-card-copy"
                  className="h-9 flex-1"
                  onClick={() => void handleCopyQuoteCard(canvasRef.current)}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  {t("publish.cardCopyBtn")}
                </Button>
                <Button
                  id="btn-card-save"
                  variant="outline"
                  className="h-9"
                  onClick={() => void handleSaveQuoteCard(canvasRef.current)}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("publish.cardSaveBtn")}
                </Button>
              </div>
            </div>

            <div className="card-stage flex min-h-[260px] items-center justify-center rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_68%,var(--ui-bg))] p-4">
              <canvas
                id="card-canvas"
                ref={canvasRef}
                width={900}
                height={1200}
                className="h-auto max-h-full w-auto max-w-full rounded-lg shadow-[0_12px_28px_rgba(0,0,0,0.16)]"
              />
            </div>
          </div>
        </div>

        <div
          id="pub-pane-export"
          className={cn(PUB_PANE_CLASS, "overflow-y-auto", publish.tab !== "export" && "hidden")}
        >
          <div className="mx-auto flex w-full max-w-[660px] flex-col gap-5 pb-4">
            <div className="flex flex-col gap-0.5 pr-9">
              <h2 className={PAGE_TITLE_CLASS}>{t("publish.tabExport")}</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">{t("publish.exportDesc")}</p>
            </div>

            <SettingsGroupCard title={t("publish.exportGroupDocs")}>
              <ExportFormatRow
                icon={FileText}
                iconClassName="bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300"
                title={t("publish.exportDocxTitle")}
                ext=".docx"
                description={t("publish.exportDocxDesc")}
              >
                <Button
                  id="btn-export-docx"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportDocx()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("publish.exportDocxBtn")}
                </Button>
              </ExportFormatRow>

              <ExportFormatRow
                icon={Printer}
                iconClassName="bg-amber-500/10 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300"
                title={t("publish.exportPdfTitle")}
                ext=".pdf"
                description={t("publish.exportPdfDesc")}
              >
                <Button
                  id="btn-export-pdf"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportPdf()}
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  {t("publish.exportPdfBtn")}
                </Button>
              </ExportFormatRow>

              <EpubExportRow open={publish.open && publish.tab === "export"} />
            </SettingsGroupCard>

            <SettingsGroupCard title={t("publish.exportGroupWeb")}>
              <ExportFormatRow
                icon={Globe}
                iconClassName="bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300"
                title={t("publish.exportHtmlTitle")}
                ext=".html"
                description={t("publish.exportHtmlDesc")}
              >
                <Button
                  id="btn-export-html"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportHtml()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("publish.exportHtmlBtn")}
                </Button>
              </ExportFormatRow>

              <ExportFormatRow
                icon={FileCode}
                iconClassName="bg-rose-500/10 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300"
                title={t("publish.exportMdTitle")}
                ext=".md"
                description={t("publish.exportMdDesc")}
              >
                <Button
                  id="btn-export-md"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportMarkdown()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {t("publish.exportMdBtn")}
                </Button>
              </ExportFormatRow>
            </SettingsGroupCard>
          </div>
        </div>
      </div>
    </>
  );
}

export function PublishDialog() {
  const publish = useDialogStore((s) => s.publish);

  return (
    <Dialog
      open={publish.open}
      onOpenChange={(open) => {
        if (!open) closePublishDialog();
      }}
    >
      <DialogContent
        id="publish-dialog"
        hideClose
        aria-labelledby="pub-title"
        aria-describedby={undefined}
        className="flex h-[min(86vh,740px)] w-[min(980px,95vw)] max-w-[980px] flex-row gap-0 overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-0 shadow-[var(--ui-shadow-lg)] max-md:h-[min(90vh,780px)] max-md:flex-col"
      >
        <PublishDialogBody publish={publish} />
      </DialogContent>
    </Dialog>
  );
}
