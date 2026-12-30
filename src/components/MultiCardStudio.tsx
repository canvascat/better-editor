import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Download, FolderArchive, Loader2 } from "lucide-react";
import { CardSkinPicker } from "@/components/CardSkinPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n";
import { bridge } from "@/services/bridge";
import {
  buildMultiCardFileName,
  formatMultiCardFooterRight,
  getCardMotifDataUrl,
  getCardSkinStyle,
  MULTI_CARD_HEIGHT,
  MULTI_CARD_WIDTH,
  multiCardFolderName,
  paginateMultiCardPages,
  prepareMultiCardSource,
  renderMultiCardPngBytes,
  toReactCardStyle,
  type MultiCardMode,
  type PreparedMultiCardSource,
} from "@/services/multiCard";
import "@/services/multiCard.css";
import type { SkinId } from "@/styles/skins";
import { getMultiCardSnapshot } from "@/ui/publishDialog";
import { APP_NAME } from "@/appInfo";

export default function MultiCardStudio({ initialSkin }: { initialSkin: SkinId }) {
  const { t } = useI18n();
  const [snapshot] = useState(getMultiCardSnapshot);
  const [skin, setSkin] = useState(initialSkin);
  const [mode, setMode] = useState<MultiCardMode>("auto");
  const [cover, setCover] = useState(true);
  const [author, setAuthor] = useState("");
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [prepared, setPrepared] = useState<PreparedMultiCardSource | null>(null);
  const [preparing, setPreparing] = useState(Boolean(snapshot));
  const [previewScale, setPreviewScale] = useState(0.3);
  const stageRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // 阶段一：仅在文档快照变化时异步渲染 Mermaid 与内联图片
  useEffect(() => {
    if (!snapshot) {
      setPrepared(null);
      setPreparing(false);
      return;
    }
    const controller = new AbortController();
    setPreparing(true);
    void prepareMultiCardSource(snapshot, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted && mounted.current) {
          setPrepared(result);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && mounted.current) {
          setPrepared(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && mounted.current) {
          setPreparing(false);
        }
      });
    return () => {
      controller.abort();
    };
  }, [snapshot]);

  // 监听预览舞台尺寸，等比缩放 900 × 1200 真实卡片
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next = Math.min(rect.width / MULTI_CARD_WIDTH, rect.height / MULTI_CARD_HEIGHT);
      if (Number.isFinite(next) && next > 0) setPreviewScale(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [prepared, preparing]);

  // 阶段二：切换皮肤 / 分页方式 / 封面时瞬时重排
  const basePlan = useMemo(() => {
    if (!prepared) return null;
    try {
      return paginateMultiCardPages(prepared, { skin, mode, includeCover: cover });
    } catch {
      return null;
    }
  }, [prepared, skin, mode, cover]);

  // 署名变化不触发分页重算
  const plan = useMemo(() => {
    if (!basePlan) return null;
    return { ...basePlan, author: author.trim() || APP_NAME };
  }, [basePlan, author]);

  const skinStyle = useMemo(() => getCardSkinStyle(skin), [skin]);
  const motifUrl = useMemo(() => getCardMotifDataUrl(skinStyle.skin), [skinStyle.skin]);

  const total = plan?.pages.length ?? 0;
  const page = Math.max(0, Math.min(index, Math.max(0, total - 1)));
  const currentPage = plan?.pages[page] ?? null;

  async function output(kind: "copy" | "png" | "zip") {
    if (!plan || !total || !snapshot || busy) return;
    const current = () => mounted.current && snapshot.isCurrent();
    if (!current()) {
      snapshot.showToast(t("multiCard.toastDocChanged"));
      return;
    }
    setBusy(true);
    try {
      if (kind === "copy") {
        const bytes = await renderMultiCardPngBytes(plan, page, skinStyle.skin);
        if (!current()) return;
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) }),
        ]);
        if (current()) snapshot.showToast(t("multiCard.toastCopied"));
        return;
      }
      if (kind === "png") {
        const bytes = await renderMultiCardPngBytes(plan, page, skinStyle.skin);
        if (!current()) return;
        const saved = await bridge.exportBinaryFile(
          buildMultiCardFileName(plan.title, page, total),
          bytes,
          {
            description: t("multiCard.descPng"),
            mime: "image/png",
            extensions: ["png"],
          },
        );
        if (saved && current()) snapshot.showToast(t("multiCard.toastSaved"));
        return;
      }
      const { zipSync } = await import("fflate");
      const files: Record<string, Uint8Array> = Object.create(null);
      let size = 0;
      for (let i = 0; i < total; i++) {
        if (!current()) return;
        setProgress(t("multiCard.progressPage", { current: i + 1, total }));
        const bytes = await renderMultiCardPngBytes(plan, i, skinStyle.skin);
        size += bytes.byteLength;
        if (size > 128 * 1024 * 1024) throw new Error(t("multiCard.errTooLarge"));
        files[buildMultiCardFileName(plan.title, i, total)] = bytes;
      }
      if (!current()) return;
      const saved = await bridge.exportBinaryFile(
        multiCardFolderName(plan.title, 1) + ".zip",
        zipSync(files, { level: 0 }),
        {
          description: t("multiCard.descZip"),
          mime: "application/zip",
          extensions: ["zip"],
        },
      );
      if (saved && current()) snapshot.showToast(t("multiCard.toastAllSaved"));
    } catch (err) {
      if (current())
        snapshot.showToast(
          kind === "copy"
            ? t("multiCard.toastCopyFailed")
            : t("multiCard.toastSaveFailed", {
                err: err instanceof Error ? err.message : String(err),
              }),
        );
    } finally {
      if (mounted.current) {
        setBusy(false);
        setProgress("");
      }
    }
  }

  const noticeParts: string[] = [];
  if (prepared?.failedImageCount) {
    noticeParts.push(t("multiCard.noticeFailedImages", { count: prepared.failedImageCount }));
  }
  if (prepared?.diagramFallbackCount) {
    noticeParts.push(t("multiCard.noticeFailedDiagrams", { count: prepared.diagramFallbackCount }));
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_312px]">
      <div className="flex min-h-0 flex-col gap-3">
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-0.5">
          <div className="divide-y divide-[color-mix(in_srgb,var(--ui-border)_68%,transparent)] rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)]">
            <div className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1.5">
              <Label
                htmlFor="multi-card-mode"
                className="text-[13px] font-normal text-[var(--ui-text)]"
              >
                {t("multiCard.modeLabel")}
              </Label>
              <Select
                value={mode}
                items={[
                  { value: "auto", label: t("multiCard.modeAuto") },
                  { value: "heading", label: t("multiCard.modeHeading") },
                  { value: "hr", label: t("multiCard.modeHr") },
                ]}
                disabled={busy || preparing}
                onValueChange={(value) => {
                  if (value == null) return;
                  setMode(value as MultiCardMode);
                  setIndex(0);
                }}
              >
                <SelectTrigger id="multi-card-mode" className="w-[196px] max-sm:w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="auto">{t("multiCard.modeAuto")}</SelectItem>
                    <SelectItem value="heading">{t("multiCard.modeHeading")}</SelectItem>
                    <SelectItem value="hr">{t("multiCard.modeHr")}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <label className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1.5">
              <span className="shrink-0 text-[13px] font-normal text-[var(--ui-text)]">
                {t("multiCard.authorLabel")}
              </span>
              <Input
                value={author}
                disabled={busy}
                placeholder={t("multiCard.authorPlaceholder")}
                onChange={(e) => setAuthor(e.target.value)}
                className="max-w-[240px] bg-[var(--ui-sheet)] text-[13px] max-sm:max-w-none"
              />
            </label>

            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 px-4 py-2.5">
              <span className="flex flex-col gap-0.5">
                <span className="text-[13px] font-normal text-[var(--ui-text)]">
                  {t("multiCard.coverLabel")}
                </span>
                <small className="text-[11.5px] text-[var(--ui-muted)]">
                  {t("multiCard.coverDesc")}
                </small>
              </span>
              <Switch
                checked={cover}
                disabled={busy || preparing}
                onCheckedChange={(value) => {
                  setCover(value);
                  setIndex(0);
                }}
              />
            </label>
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-4">
            <span className="text-[12px] font-medium text-[var(--ui-text2)]">
              {t("multiCard.skinLabel")}
            </span>
            <CardSkinPicker
              value={skin}
              disabled={busy || preparing}
              onChange={(next) => setSkin(next)}
            />
          </div>

          <p className="m-0 px-1 text-[11.5px] leading-relaxed text-[var(--ui-muted)]">
            {t("multiCard.supportNote")}
          </p>
          {noticeParts.length > 0 && (
            <p role="status" className="m-0 px-1 text-[11.5px] text-amber-600 dark:text-amber-400">
              {noticeParts.join(t("multiCard.noticeJoin"))}
              {t("multiCard.noticeEnd")}
            </p>
          )}
          {progress && (
            <p role="status" className="m-0 px-1 text-xs font-medium text-[var(--ui-accent)]">
              {progress}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 pt-0.5">
          <Button
            size="sm"
            className="h-9 flex-1"
            disabled={busy || preparing || !total}
            onClick={() => void output("zip")}
          >
            <FolderArchive className="size-3.5" aria-hidden="true" />
            {t("multiCard.saveZip")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy || preparing || !total}
            onClick={() => void output("copy")}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            {t("multiCard.copyPage")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy || preparing || !total}
            onClick={() => void output("png")}
          >
            <Download className="size-3.5" aria-hidden="true" />
            {t("multiCard.savePage")}
          </Button>
        </div>
      </div>

      <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_68%,var(--ui-bg))] p-4">
        <div
          ref={stageRef}
          className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden"
        >
          {preparing ? (
            <div role="status" className="flex items-center gap-2 text-xs text-[var(--ui-muted)]">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              <span>{t("multiCard.preparing")}</span>
            </div>
          ) : currentPage && plan ? (
            <div
              aria-label={t("multiCard.previewAria")}
              className="shrink-0 overflow-hidden rounded-lg shadow-[0_12px_28px_rgba(0,0,0,0.16)]"
              style={{
                width: Math.round(MULTI_CARD_WIDTH * previewScale),
                height: Math.round(MULTI_CARD_HEIGHT * previewScale),
              }}
            >
              <div
                className={`mc-card${currentPage.kind === "cover" ? " is-cover" : ""}`}
                data-tone={skinStyle.tone}
                data-paper-dots={skinStyle.paperDots ? "true" : undefined}
                style={{
                  ...toReactCardStyle(skinStyle),
                  transform: `scale(${previewScale})`,
                  transformOrigin: "top left",
                }}
              >
                <div className="mc-sheet">
                  {motifUrl && <img className="mc-motif" src={motifUrl} alt="" />}
                  <div className="mc-accent-bar" />
                  <div className="mc-body" dangerouslySetInnerHTML={{ __html: currentPage.html }} />
                  <div className="mc-footer">
                    <span className="mc-author">{plan.author}</span>
                    <span className="mc-page-num">{formatMultiCardFooterRight(plan, page)}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="m-0 text-xs text-[var(--ui-muted)]">{t("multiCard.empty")}</p>
          )}
        </div>
        <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-1 shadow-xs">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("multiCard.prevPage")}
            className="rounded-full"
            onClick={() => setIndex(page - 1)}
            disabled={preparing || !page}
          >
            <ChevronLeft className="size-3.5" />
          </Button>
          <span
            aria-live="polite"
            className="min-w-[56px] text-center text-xs font-medium text-[var(--ui-text2)] tabular-nums"
          >
            {total ? page + 1 : 0} / {total}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t("multiCard.nextPage")}
            className="rounded-full"
            onClick={() => setIndex(page + 1)}
            disabled={preparing || page + 1 >= total}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
