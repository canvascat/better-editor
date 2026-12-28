import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  FileCode,
  FileText,
  Globe,
  Monitor,
  Printer,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { APP_NAME } from "@/appInfo";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { SKINS, migrateSkinId } from "@/styles/skins";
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

const PUB_PANE_CLASS = "pub-pane flex min-h-0 flex-1 flex-col gap-2.5 px-4 py-3.5";

const PUBLISH_TABS: { id: PublishTab; label: string }[] = [
  { id: "wechat", label: "公众号 / 知乎 / 掘金" },
  { id: "card", label: "小红书 / 朋友圈金句卡片" },
  { id: "export", label: "文件导出" },
];

// 独立于 Dialog 外壳挂载，确保 Radix Portal 子树渲染后再执行 useLayoutEffect 绑定原生 ref 与事件
function EpubExportCard({ open }: { open: boolean }) {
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
    <Card className="flex flex-col justify-between">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
          EPUB 电子书 (.epub)
        </CardTitle>
        <CardDescription>
          按标题组织章节和目录，保留公式与脚注，并尽量嵌入图片和图表。远程图片需要联网且允许下载。
        </CardDescription>
      </CardHeader>
      <CardFooter className="gap-2">
        <Button onClick={start} disabled={busy}>
          {busy ? "正在整理电子书…" : "导出 EPUB"}
        </Button>
        {busy && (
          <Button variant="outline" onClick={() => active.current?.abort()}>
            取消
          </Button>
        )}
      </CardFooter>
    </Card>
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

  // 同步下拉框值（兼容非受控 DOM 操作与测试派发 change 事件）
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

  return (
    <>
      <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
        <DialogTitle id="pub-title">一稿多发与导出</DialogTitle>
      </DialogHeader>

      <Tabs
        value={publish.tab}
        onValueChange={(value) => switchPublishTab(value as PublishTab)}
        className="px-5 pt-3"
      >
        <TabsList className="w-fit overflow-x-auto">
          {PUBLISH_TABS.map((tab) => {
            const active = publish.tab === tab.id;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                data-pub={tab.id}
                className={cn("ptab", active && "active")}
                onClick={() => switchPublishTab(tab.id)}
              >
                {tab.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      {/* 三个面板在弹窗打开期间保持挂载，确保金句画布与输入节点可随时读取 */}
      <div
        id="pub-pane-wechat"
        className={cn(PUB_PANE_CLASS, publish.tab !== "wechat" && "hidden")}
      >
        <p className="pub-notice m-0 flex items-center gap-[7px] rounded-[var(--ui-radius-sm)] border border-[var(--ui-border)] bg-[var(--ui-panel)] px-[11px] py-[7px] text-xs leading-[1.5] text-[var(--ui-text2)]">
          多平台复制与导出采用独立的白底成稿样式，不受编辑器当前写作皮肤影响。
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5">
            <Label htmlFor="pub-platform" className="text-muted-foreground">
              目标平台
            </Label>
            <NativeSelect id="pub-platform" ref={platformRef} defaultValue={publish.platform}>
              <NativeSelectOption value="wechat">
                微信公众号（全内联样式 + 外链转脚注）
              </NativeSelectOption>
              <NativeSelectOption value="zhihu">
                知乎专栏（干净语义 HTML + 代码保真）
              </NativeSelectOption>
              <NativeSelectOption value="juejin">掘金 / CSDN（科技风格）</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="inline-flex items-center gap-1.5">
            <Label htmlFor="pub-theme" className="text-muted-foreground">
              排版主题
            </Label>
            <NativeSelect id="pub-theme" ref={themeRef} defaultValue={publish.themeKey}>
              <NativeSelectOption value="blue">极简蓝调</NativeSelectOption>
              <NativeSelectOption value="simple">素雅黑灰</NativeSelectOption>
              <NativeSelectOption value="tech">极客青墨</NativeSelectOption>
            </NativeSelect>
          </div>
          <ToggleGroup aria-label="预览宽度" className="shrink-0">
            <ToggleGroupItem
              data-pub-width="desktop"
              active={publish.previewWidth === "desktop"}
              title="桌面宽屏预览"
              onClick={() => handlePublishPreviewWidthChange("desktop")}
            >
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
              <span>桌面</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              data-pub-width="mobile"
              active={publish.previewWidth === "mobile"}
              title="预览手机阅读效果"
              onClick={() => handlePublishPreviewWidthChange("mobile")}
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>手机</span>
            </ToggleGroupItem>
          </ToggleGroup>
          <Button
            id="btn-cn-fix"
            ref={btnCnFixRef}
            variant="outline"
            size="sm"
            className="h-8 text-[12.5px]"
            title="一键修正中英文空格与全角标点，支持 Ctrl+Z 整批撤回 (Ctrl+Shift+T)"
            onClick={handlePublishCnFix}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            整理中文排版
          </Button>
          <Button
            id="btn-pub-copy"
            size="sm"
            className="h-8 text-[12.5px]"
            disabled={publish.previewLoading}
            onClick={() => void handleCopyPublishArticle()}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            一键复制正文
          </Button>
        </div>
        <div className="relative flex min-h-0 flex-1">
          <div
            ref={previewStageRef}
            className="pub-preview-stage flex min-h-0 flex-1 items-start justify-center overflow-y-auto rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] px-5 py-[18px] [scrollbar-width:none] [background:radial-gradient(ellipse_at_top,var(--ui-bg),var(--ui-panel))] [box-shadow:inset_0_2px_6px_var(--ui-border)]"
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
        <ToggleGroup className="self-start" aria-label="卡片类型">
          <ToggleGroupItem active={!multiCard} onClick={() => setMultiCard(false)}>
            单张金句
          </ToggleGroupItem>
          <ToggleGroupItem active={multiCard} onClick={() => setMultiCard(true)}>
            多页图文
          </ToggleGroupItem>
        </ToggleGroup>
        {multiCard && publish.open && publish.tab === "card" && (
          <Suspense fallback={<p role="status">正在准备图文卡片…</p>}>
            <MultiCardStudio key={publish.openSeq} initialSkin={publish.cardSkin} />
          </Suspense>
        )}
        <div
          hidden={multiCard}
          className={cn(
            "card-studio grid min-h-0 flex-1 grid-cols-[1fr_296px] gap-4",
            multiCard && "!hidden",
          )}
        >
          <div className="card-controls flex flex-col gap-2.5 overflow-y-auto pr-0.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-text" className="text-muted-foreground">
                卡片文案（默认取选中文字或首段）
              </Label>
              <Textarea
                id="card-text"
                ref={cardTextRef}
                rows={5}
                defaultValue={publish.cardText}
                placeholder="输入或粘贴一段想分享的金句…"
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
              <Label htmlFor="card-author" className="text-muted-foreground">
                标题 / 署名
              </Label>
              <Input
                id="card-author"
                ref={cardAuthorRef}
                type="text"
                defaultValue={publish.cardAuthor}
                placeholder={`例如：《${APP_NAME} 写作手记》`}
              />
            </div>
            <div className="card-skin-field flex flex-col gap-1.5">
              <span className="field-label text-xs text-[var(--ui-text2)]">卡片风格</span>
              <div
                id="card-skin-picker"
                className="card-skin-picker grid grid-cols-3 gap-1.5"
                role="radiogroup"
                aria-label="卡片风格"
              >
                {SKINS.map((s) => {
                  const active = s.id === safeCardSkin;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={cn(
                        "card-skin-opt inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-[var(--ui-radius-sm)] border border-[var(--ui-border)] bg-[var(--ui-card)] px-2 text-[11.5px] text-[var(--ui-text2)] transition-[border-color,background-color,color] duration-150 hover:border-[var(--ui-border2)] hover:text-[var(--ui-text)]",
                        active &&
                          "active border-[var(--ui-accent)] bg-[var(--ui-accent-soft)] font-semibold text-[var(--ui-accent)]",
                      )}
                      data-card-skin={s.id}
                      role="radio"
                      aria-checked={active}
                      title={`${s.name} · ${s.desc}`}
                      onClick={() => {
                        if (cardSkinRef.current) cardSkinRef.current.value = s.id;
                        flushReactUpdate(() => {
                          setPublishDialogState({ cardSkin: s.id });
                        });
                      }}
                    >
                      <span
                        className="card-skin-swatch size-3 shrink-0 rounded-full border border-[var(--ui-border2)]"
                        style={{
                          background: `linear-gradient(135deg, ${s.preview.bg} 50%, ${s.preview.accent} 50%)`,
                        }}
                      />
                      <span>{s.name}</span>
                    </button>
                  );
                })}
              </div>
              <input
                type="hidden"
                id="card-skin"
                ref={cardSkinRef}
                defaultValue={safeCardSkin}
                readOnly
              />
            </div>
            <div className="card-btns mt-1.5 flex gap-2">
              <Button
                id="btn-card-copy"
                className="flex-1"
                onClick={() => void handleCopyQuoteCard(canvasRef.current)}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                复制高清卡片图
              </Button>
              <Button
                id="btn-card-save"
                variant="outline"
                onClick={() => void handleSaveQuoteCard(canvasRef.current)}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                保存 PNG
              </Button>
            </div>
          </div>
          <div className="card-stage flex items-center justify-center rounded-[var(--ui-radius-md)] border border-[var(--ui-border)] bg-[var(--ui-panel)] p-3">
            <canvas
              id="card-canvas"
              ref={canvasRef}
              width={900}
              height={1200}
              className="h-auto max-h-full w-auto max-w-full rounded-[var(--ui-radius-sm)] shadow-[0_8px_24px_rgba(0,0,0,0.16)]"
            />
          </div>
        </div>
      </div>

      <div
        id="pub-pane-export"
        className={cn(PUB_PANE_CLASS, "overflow-y-auto", publish.tab !== "export" && "hidden")}
      >
        <div className="grid grid-cols-1 gap-3.5 overflow-y-auto sm:grid-cols-2">
          <Card className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
                Word 文档 (.docx)
              </CardTitle>
              <CardDescription>
                内置纯原生生成器，无需安装 Pandoc，直接保留标题层级、列表、代码块、引用与表格。
              </CardDescription>
            </CardHeader>
            <CardFooter>
              <Button id="btn-export-docx" onClick={() => void handleExportDocx()}>
                导出 Word (.docx)
              </Button>
            </CardFooter>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                单文件网页 (.html)
              </CardTitle>
              <CardDescription>
                内联排版样式与本地图片，发给任何人双击浏览器即可完美阅读。
              </CardDescription>
            </CardHeader>
            <CardFooter>
              <Button id="btn-export-html" onClick={() => void handleExportHtml()}>
                导出单文件 HTML
              </Button>
            </CardFooter>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Printer
                  className="h-4 w-4 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                导出 PDF (.pdf)
              </CardTitle>
              <CardDescription>
                调用浏览器打印面板生成白底 A4 分页 PDF，选择「另存为 PDF」并取消勾选页眉页脚即可。
              </CardDescription>
            </CardHeader>
            <CardFooter>
              <Button id="btn-export-pdf" onClick={() => void handleExportPdf()}>
                打印 / 导出 PDF
              </Button>
            </CardFooter>
          </Card>

          <Card className="flex flex-col justify-between">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileCode className="h-4 w-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                Markdown 副本 (.md)
              </CardTitle>
              <CardDescription>
                将当前文档单独下载为标准 UTF-8 Markdown 文件，方便备份或发送给他人。
              </CardDescription>
            </CardHeader>
            <CardFooter>
              <Button id="btn-export-md" onClick={() => void handleExportMarkdown()}>
                导出 Markdown (.md)
              </Button>
            </CardFooter>
          </Card>
          <EpubExportCard open={publish.open && publish.tab === "export"} />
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
        aria-labelledby="pub-title"
        aria-describedby={undefined}
        className="flex h-[min(86vh,760px)] w-[min(920px,95vw)] max-w-[920px] flex-col gap-0 overflow-hidden p-0"
      >
        <PublishDialogBody publish={publish} />
      </DialogContent>
    </Dialog>
  );
}
