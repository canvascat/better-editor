import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Copy, Download, FolderArchive } from "lucide-react";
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
import { bridge } from "@/services/bridge";
import {
  buildMultiCardFileName,
  buildMultiCardPlan,
  multiCardFolderName,
  renderMultiCardPage,
  renderMultiCardPngBytes,
  type MultiCardMode,
} from "@/services/multiCard";
import type { SkinId } from "@/styles/skins";
import { getMultiCardSnapshot } from "@/ui/publishDialog";

export default function MultiCardStudio({ initialSkin }: { initialSkin: SkinId }) {
  const [snapshot] = useState(getMultiCardSnapshot);
  const [skin, setSkin] = useState(initialSkin);
  const [mode, setMode] = useState<MultiCardMode>("auto");
  const [cover, setCover] = useState(true);
  const [author, setAuthor] = useState("");
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const plan = useMemo(() => {
    if (!snapshot) return null;
    try {
      return buildMultiCardPlan({ ...snapshot, skin, mode, author, includeCover: cover });
    } catch {
      return null;
    }
  }, [snapshot, skin, mode, cover, author]);
  const total = plan?.pages.length ?? 0;
  const page = Math.max(0, Math.min(index, total - 1));
  useLayoutEffect(() => {
    if (canvas.current && plan && total) renderMultiCardPage(canvas.current, plan, page);
  }, [plan, page, total]);

  async function output(kind: "copy" | "png" | "zip") {
    if (!plan || !total || !snapshot || busy) return;
    const current = () => mounted.current && snapshot.isCurrent();
    if (!current()) {
      snapshot.showToast("文档已切换，请重新打开发布窗口");
      return;
    }
    setBusy(true);
    try {
      if (kind === "copy") {
        const image = renderMultiCardPngBytes(plan, page).then((bytes) => {
          if (!current()) throw new Error("已取消");
          return new Blob([bytes], { type: "image/png" });
        });
        await navigator.clipboard.write([new ClipboardItem({ "image/png": image })]);
        if (current()) snapshot.showToast("已复制这一页");
        return;
      }
      if (kind === "png") {
        const bytes = await renderMultiCardPngBytes(plan, page);
        if (!current()) return;
        const saved = await bridge.exportBinaryFile(
          buildMultiCardFileName(plan.title, page, total),
          bytes,
          {
            description: "PNG 图片",
            mime: "image/png",
            extensions: ["png"],
          },
        );
        if (saved && current()) snapshot.showToast("这一页已保存");
        return;
      }
      const { zipSync } = await import("fflate");
      const files: Record<string, Uint8Array> = Object.create(null);
      let size = 0;
      for (let i = 0; i < total; i++) {
        if (!current()) return;
        setProgress(`正在生成第 ${i + 1} / ${total} 页`);
        const bytes = await renderMultiCardPngBytes(plan, i);
        size += bytes.byteLength;
        if (size > 128 * 1024 * 1024) throw new Error("图片太多，请分段导出");
        files[buildMultiCardFileName(plan.title, i, total)] = bytes;
      }
      if (!current()) return;
      const saved = await bridge.exportBinaryFile(
        multiCardFolderName(plan.title, 1) + ".zip",
        zipSync(files, { level: 0 }),
        {
          description: "ZIP 压缩包",
          mime: "application/zip",
          extensions: ["zip"],
        },
      );
      if (saved && current()) snapshot.showToast("全部卡片已保存");
    } catch (err) {
      if (current())
        snapshot.showToast(
          kind === "copy"
            ? "复制图片失败，可以保存 PNG"
            : `保存卡片失败（${err instanceof Error ? err.message : String(err)}）`,
        );
    } finally {
      if (mounted.current) {
        setBusy(false);
        setProgress("");
      }
    }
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
                分页方式
              </Label>
              <Select
                value={mode}
                disabled={busy}
                onValueChange={(value) => {
                  setMode(value as MultiCardMode);
                  setIndex(0);
                }}
              >
                <SelectTrigger id="multi-card-mode" className="w-[196px] max-sm:w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="auto">自动分页</SelectItem>
                    <SelectItem value="heading">每个二级标题另起一页</SelectItem>
                    <SelectItem value="hr">每条分隔线另起一页</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <label className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-1.5">
              <span className="shrink-0 text-[13px] font-normal text-[var(--ui-text)]">署名</span>
              <Input
                value={author}
                disabled={busy}
                placeholder="选填，显示在卡片底部"
                onChange={(e) => setAuthor(e.target.value)}
                className="max-w-[240px] bg-[var(--ui-sheet)] text-[13px] max-sm:max-w-none"
              />
            </label>

            <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-4 px-4 py-2.5">
              <span className="flex flex-col gap-0.5">
                <span className="text-[13px] font-normal text-[var(--ui-text)]">添加封面页</span>
                <small className="text-[11.5px] text-[var(--ui-muted)]">
                  首页自动展示文档标题与署名
                </small>
              </span>
              <Switch
                checked={cover}
                disabled={busy}
                onCheckedChange={(value) => {
                  setCover(value);
                  setIndex(0);
                }}
              />
            </label>
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-4">
            <span className="text-[12px] font-medium text-[var(--ui-text2)]">卡片风格</span>
            <CardSkinPicker value={skin} disabled={busy} onChange={(next) => setSkin(next)} />
          </div>

          <p className="m-0 px-1 text-[11.5px] leading-relaxed text-[var(--ui-muted)]">
            图片、表格和公式会自动转换为文字占位提示。
          </p>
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
            disabled={busy || !total}
            onClick={() => void output("zip")}
          >
            <FolderArchive className="size-3.5" aria-hidden="true" />
            保存全部 ZIP
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy || !total}
            onClick={() => void output("copy")}
          >
            <Copy className="size-3.5" aria-hidden="true" />
            复制本页
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9"
            disabled={busy || !total}
            onClick={() => void output("png")}
          >
            <Download className="size-3.5" aria-hidden="true" />
            保存本页
          </Button>
        </div>
      </div>

      <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_68%,var(--ui-bg))] p-4">
        <div className="flex min-h-0 w-full flex-1 items-center justify-center">
          {total ? (
            <canvas
              ref={canvas}
              aria-label="图文卡片预览"
              className="h-auto max-h-full w-auto max-w-full rounded-lg shadow-[0_12px_28px_rgba(0,0,0,0.16)]"
            />
          ) : (
            <p className="m-0 text-xs text-[var(--ui-muted)]">暂无可生成卡片的内容</p>
          )}
        </div>
        <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-1 shadow-xs">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="上一页"
            className="rounded-full"
            onClick={() => setIndex(page - 1)}
            disabled={!page}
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
            aria-label="下一页"
            className="rounded-full"
            onClick={() => setIndex(page + 1)}
            disabled={page + 1 >= total}
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
