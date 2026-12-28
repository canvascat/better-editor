import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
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
import { SKINS, type SkinId } from "@/styles/skins";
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
    <div className="grid min-h-0 flex-1 gap-3 overflow-auto sm:grid-cols-[1fr_296px]">
      <div className="flex flex-col gap-2 sm:overflow-auto">
        <p className="text-xs text-muted-foreground">
          每页 900 × 1200。图片、表格和公式等内容会用文字提示替代。
        </p>
        <label className="flex flex-col gap-1 text-sm">
          分页方式
          <NativeSelect
            value={mode}
            disabled={busy}
            onChange={(e) => {
              setMode(e.target.value as MultiCardMode);
              setIndex(0);
            }}
          >
            <NativeSelectOption value="auto">自动分页</NativeSelectOption>
            <NativeSelectOption value="heading">每个二级标题另起一页</NativeSelectOption>
            <NativeSelectOption value="hr">每条分隔线另起一页</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          卡片风格
          <NativeSelect
            value={skin}
            disabled={busy}
            onChange={(e) => setSkin(e.target.value as SkinId)}
          >
            {SKINS.map((s) => (
              <NativeSelectOption key={s.id} value={s.id}>
                {s.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          署名
          <Input value={author} disabled={busy} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={cover}
            disabled={busy}
            onCheckedChange={(value) => {
              setCover(value);
              setIndex(0);
            }}
          />
          加封面
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !total}
            onClick={() => void output("copy")}
          >
            复制本页
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !total}
            onClick={() => void output("png")}
          >
            保存本页
          </Button>
          <Button size="sm" disabled={busy || !total} onClick={() => void output("zip")}>
            保存全部 ZIP
          </Button>
        </div>
        {progress && (
          <p role="status" className="text-xs text-muted-foreground">
            {progress}
          </p>
        )}
      </div>
      <div className="flex min-h-0 flex-col items-center gap-2">
        {total ? (
          <canvas
            ref={canvas}
            aria-label="图文卡片预览"
            className="min-h-0 max-w-full flex-1 object-contain"
          />
        ) : (
          <p>暂无可生成卡片的内容</p>
        )}
        <div className="flex items-center gap-2">
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="上一页"
            onClick={() => setIndex(page - 1)}
            disabled={!page}
          >
            <ChevronLeft />
          </Button>
          <span aria-live="polite" className="text-xs tabular-nums">
            {total ? page + 1 : 0} / {total}
          </span>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="下一页"
            onClick={() => setIndex(page + 1)}
            disabled={page + 1 >= total}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
