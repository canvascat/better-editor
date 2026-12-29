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

const PUBLISH_TABS: { id: PublishTab; label: string; desc: string; icon: LucideIcon }[] = [
  { id: "wechat", label: "多平台发布", desc: "公众号 · 知乎 · 掘金", icon: Send },
  { id: "card", label: "图文与金句卡", desc: "单张金句 · 多页图文", icon: ImageIcon },
  { id: "export", label: "文件导出", desc: "Word · PDF · EPUB", icon: Download },
];

const PLATFORM_OPTIONS: {
  id: PublishPlatform;
  label: string;
  desc: string;
}[] = [
  { id: "wechat", label: "公众号", desc: "全内联样式 · 外链自动转文末脚注" },
  { id: "zhihu", label: "知乎", desc: "干净语义 HTML · 代码块结构保真" },
  { id: "juejin", label: "掘金 / CSDN", desc: "科技排版风格 · 适配掘金与 CSDN" },
];

const THEME_OPTIONS: {
  key: PublishThemeKey;
  label: string;
  title: string;
  color: string;
}[] = [
  { key: "blue", label: "蓝调", title: "极简蓝调", color: "#2563eb" },
  { key: "simple", label: "素雅", title: "素雅黑灰", color: "#374151" },
  { key: "tech", label: "青墨", title: "极客青墨", color: "#0f766e" },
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
      title="EPUB 电子书"
      ext=".epub"
      description="按标题组织章节和目录，保留公式与脚注，尽量嵌入图片和图表。"
    >
      {busy && (
        <Button variant="ghost" size="sm" onClick={() => active.current?.abort()}>
          取消
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={start} disabled={busy}>
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="size-3.5" aria-hidden="true" />
        )}
        {busy ? "正在整理…" : "导出 EPUB"}
      </Button>
    </ExportFormatRow>
  );
}

function PublishDialogBody({ publish }: { publish: PublishDialogState }) {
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
      hint.textContent = truncated ? "文字较长，卡片已自动精简显示。" : "";
    }
  }, [publish.cardSkin]);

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
        一稿多发与导出
      </DialogTitle>

      {/* 左侧导航栏（与设置中心 / 云端仓库统一） */}
      <aside className="flex w-[196px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-md:w-full max-md:border-r-0 max-md:border-b max-md:p-2.5">
        <div className="mb-2 px-2.5 pt-1 text-[11.5px] font-medium text-[var(--ui-muted)] max-md:hidden">
          一稿多发与导出
        </div>

        <nav
          role="tablist"
          aria-label="发布与导出方式"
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
                    {tab.label}
                  </span>
                  <span className="truncate text-[10.5px] leading-tight text-[var(--ui-muted)] max-md:hidden">
                    {tab.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-[var(--ui-muted)] max-md:hidden">
          <p className="m-0 font-medium text-[var(--ui-text2)]">成稿样式说明</p>
          <p className="m-0 mt-0.5 opacity-85">
            多平台复制与导出采用独立白底成稿样式，不受当前写作皮肤影响。
          </p>
        </div>
      </aside>

      {/* 右侧画布 */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]">
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label="关闭"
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
              <h2 className={PAGE_TITLE_CLASS}>多平台发布</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">{activePlatformMeta.desc}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                id="btn-cn-fix"
                ref={btnCnFixRef}
                variant="outline"
                size="sm"
                className="h-8 text-[12.5px]"
                title="一键修正中英文空格与全角标点，支持 Ctrl+Z 整批撤回 (Ctrl+Shift+T)"
                onClick={handlePublishCnFix}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                整理中文排版
              </Button>
              <Button
                id="btn-pub-copy"
                size="sm"
                className="h-8 text-[12.5px]"
                disabled={publish.previewLoading}
                onClick={() => void handleCopyPublishArticle()}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                一键复制正文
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
                  {item.label}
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
                  {item.title}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup aria-label="目标平台" className="shrink-0">
                {PLATFORM_OPTIONS.map((item) => (
                  <ToggleGroupItem
                    key={item.id}
                    data-pub-platform={item.id}
                    active={publish.platform === item.id}
                    title={item.desc}
                    onClick={() => handlePublishPlatformChange(item.id)}
                  >
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>

              <span
                aria-hidden="true"
                className="h-4 w-px bg-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] max-sm:hidden"
              />

              <ToggleGroup aria-label="排版主题" className="shrink-0">
                {THEME_OPTIONS.map((item) => (
                  <ToggleGroupItem
                    key={item.key}
                    data-pub-theme={item.key}
                    active={publish.themeKey === item.key}
                    title={item.title}
                    onClick={() => handlePublishThemeChange(item.key)}
                  >
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.label}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <ToggleGroup aria-label="预览宽度" className="shrink-0">
              <ToggleGroupItem
                data-pub-width="desktop"
                active={publish.previewWidth === "desktop"}
                title="桌面宽屏预览"
                onClick={() => handlePublishPreviewWidthChange("desktop")}
              >
                <Monitor className="size-3.5" aria-hidden="true" />
                <span>桌面</span>
              </ToggleGroupItem>
              <ToggleGroupItem
                data-pub-width="mobile"
                active={publish.previewWidth === "mobile"}
                title="预览手机阅读效果"
                onClick={() => handlePublishPreviewWidthChange("mobile")}
              >
                <Smartphone className="size-3.5" aria-hidden="true" />
                <span>手机</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="relative flex min-h-0 flex-1">
            <div
              ref={previewStageRef}
              className="pub-preview-stage flex min-h-0 flex-1 items-start justify-center overflow-y-auto rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_68%,var(--ui-bg))] px-5 py-5 [scrollbar-width:none]"
            >
              {publish.previewLoading ? (
                <div
                  id="pub-preview"
                  className={cn("pub-preview", publish.previewWidth === "mobile" && "is-mobile")}
                >
                  正在准备图表…
                </div>
              ) : (
                <div
                  id="pub-preview"
                  className={cn("pub-preview", publish.previewWidth === "mobile" && "is-mobile")}
                  dangerouslySetInnerHTML={{ __html: publish.previewHtml }}
                />
              )}
            </div>
          </div>
        </div>

        <div id="pub-pane-card" className={cn(PUB_PANE_CLASS, publish.tab !== "card" && "hidden")}>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-9">
            <div className="flex flex-col gap-0.5">
              <h2 className={PAGE_TITLE_CLASS}>图文与金句卡</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">
                {multiCard
                  ? "将整篇文档自动分页生成 900 × 1200 系列图文卡片"
                  : "生成 900 × 1200 高清金句分享卡，适合小红书与朋友圈"}
              </p>
            </div>
            <ToggleGroup aria-label="卡片类型" className="shrink-0">
              <ToggleGroupItem active={!multiCard} onClick={() => setMultiCard(false)}>
                单张金句
              </ToggleGroupItem>
              <ToggleGroupItem active={multiCard} onClick={() => setMultiCard(true)}>
                多页图文
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {multiCard && publish.open && publish.tab === "card" && (
            <Suspense
              fallback={
                <p role="status" className="m-0 text-xs text-[var(--ui-muted)]">
                  正在准备图文卡片…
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
                      卡片文案（默认取选中文字或首段）
                    </Label>
                    <Textarea
                      id="card-text"
                      ref={cardTextRef}
                      rows={5}
                      defaultValue={publish.cardText}
                      placeholder="输入或粘贴一段想分享的金句…"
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
                      标题 / 署名
                    </Label>
                    <Input
                      id="card-author"
                      ref={cardAuthorRef}
                      type="text"
                      defaultValue={publish.cardAuthor}
                      placeholder={`例如：《${APP_NAME} 写作手记》`}
                      className="bg-[var(--ui-sheet)] text-[13px]"
                    />
                  </div>
                </div>

                <div className="card-skin-field flex flex-col gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-4">
                  <span className="field-label text-[12px] font-medium text-[var(--ui-text2)]">
                    卡片风格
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
                  复制高清卡片图
                </Button>
                <Button
                  id="btn-card-save"
                  variant="outline"
                  className="h-9"
                  onClick={() => void handleSaveQuoteCard(canvasRef.current)}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  保存 PNG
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
              <h2 className={PAGE_TITLE_CLASS}>文件导出</h2>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">
                全部格式均在本地浏览器直接生成，无需安装 Pandoc 或上传文稿。
              </p>
            </div>

            <SettingsGroupCard title="排版文档与电子书">
              <ExportFormatRow
                icon={FileText}
                iconClassName="bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300"
                title="Word 文档"
                ext=".docx"
                description="纯原生生成，保留标题层级、列表、代码块、引用与表格。"
              >
                <Button
                  id="btn-export-docx"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportDocx()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  导出 Word
                </Button>
              </ExportFormatRow>

              <ExportFormatRow
                icon={Printer}
                iconClassName="bg-amber-500/10 text-amber-600 dark:bg-amber-400/15 dark:text-amber-300"
                title="打印 / PDF"
                ext=".pdf"
                description="生成白底 A4 分页版式，在打印窗口选择「另存为 PDF」即可。"
              >
                <Button
                  id="btn-export-pdf"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportPdf()}
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  打印 / PDF
                </Button>
              </ExportFormatRow>

              <EpubExportRow open={publish.open && publish.tab === "export"} />
            </SettingsGroupCard>

            <SettingsGroupCard title="网页与源文件">
              <ExportFormatRow
                icon={Globe}
                iconClassName="bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300"
                title="单文件网页"
                ext=".html"
                description="内联排版样式与本地图片，发给任何人双击浏览器即可阅读。"
              >
                <Button
                  id="btn-export-html"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportHtml()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  导出 HTML
                </Button>
              </ExportFormatRow>

              <ExportFormatRow
                icon={FileCode}
                iconClassName="bg-rose-500/10 text-rose-600 dark:bg-rose-400/15 dark:text-rose-300"
                title="Markdown 副本"
                ext=".md"
                description="将当前文档单独下载为标准 UTF-8 Markdown 文件，便于备份分享。"
              >
                <Button
                  id="btn-export-md"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleExportMarkdown()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  导出 MD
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
