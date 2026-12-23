import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Cloud, ExternalLink, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { bridge } from "@/services/bridge";
import { parseGitHubRepoInput } from "@/services/githubFs";
import { setCloudWorkspaceOpen, useDialogStore } from "@/store";
import { useAppShellHandlers } from "./appShellHandlers";
import { WorkspaceKindIcon } from "./WorkspaceKindIcon";

const GITHUB_PAT_NEW_URL = "https://github.com/settings/personal-access-tokens/new";

function CloudWorkspaceDialogBody() {
  const { onCloudWorkspaceConnected } = useAppShellHandlers();
  const [repoInput, setRepoInput] = useState("");
  const [branch, setBranch] = useState("");
  const [subpath, setSubpath] = useState("");
  const [token, setToken] = useState("");
  const [readOnly, setReadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const repoRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    repoRef.current?.focus();
  }, []);

  const tryAutofillFromUrl = (raw: string) => {
    if (!/^https?:\/\//i.test(raw.trim())) return;
    try {
      const parsed = parseGitHubRepoInput(raw);
      if (parsed.branch && !branch.trim()) setBranch(parsed.branch);
      if (parsed.subpath && !subpath.trim()) setSubpath(parsed.subpath);
    } catch {
      // 输入中途不打断用户
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");

    let parsed: ReturnType<typeof parseGitHubRepoInput>;
    try {
      parsed = parseGitHubRepoInput(repoInput);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    const finalBranch = branch.trim() || parsed.branch || "";
    const finalSubpath = subpath.trim() || parsed.subpath || "";
    const finalToken = token.trim();
    const effectiveReadOnly = readOnly || !finalToken;

    setBusy(true);
    try {
      const meta = await bridge.connectGitHubWorkspace({
        owner: parsed.owner,
        repo: parsed.repo,
        branch: finalBranch,
        subpath: finalSubpath,
        token: finalToken,
        readOnly: effectiveReadOnly,
      });
      setCloudWorkspaceOpen(false);
      onCloudWorkspaceConnected(meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogContent
      id="cloud-workspace-dialog"
      className="max-w-[460px] rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-6 shadow-[var(--ui-shadow-lg)]"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        repoRef.current?.focus();
      }}
    >
      <DialogHeader className="gap-1.5">
        <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold text-[var(--ui-heading)]">
          <Cloud className="size-4 text-[var(--ui-accent)]" strokeWidth={1.8} aria-hidden="true" />
          <span>连接云端笔记仓库</span>
        </DialogTitle>
        <DialogDescription className="text-[12.5px] leading-relaxed text-[var(--ui-muted)]">
          目前支持 GitHub 仓库（公开仓库可不填 Token，自动以只读模式打开）。
        </DialogDescription>
      </DialogHeader>

      <form className="mt-2 flex flex-col gap-3.5" onSubmit={(e) => void handleSubmit(e)}>
        <div className="flex items-center gap-1.5">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[color-mix(in_srgb,var(--ui-accent)_32%,transparent)] bg-[var(--ui-accent-soft)] px-2.5 text-[12px] font-medium text-[var(--ui-accent)]">
            <WorkspaceKindIcon kind="github" className="size-3.5 text-current" />
            <span>GitHub</span>
          </span>
          <span className="text-[11.5px] text-[var(--ui-muted)]">
            更多云端来源（Gitee / WebDAV）后续可扩展接入
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gh-repo-input" className="text-[12.5px] text-[var(--ui-text)]">
            仓库地址
          </Label>
          <Input
            id="gh-repo-input"
            ref={repoRef}
            type="text"
            autoComplete="off"
            value={repoInput}
            onChange={(e) => {
              setRepoInput(e.target.value);
              if (error) setError("");
            }}
            onBlur={(e) => tryAutofillFromUrl(e.target.value)}
            placeholder="owner/repo 或 https://github.com/owner/repo"
            className="h-9 text-[13px]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gh-branch-input" className="text-[12.5px] text-[var(--ui-text)]">
              分支（可选）
            </Label>
            <Input
              id="gh-branch-input"
              type="text"
              autoComplete="off"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="默认读取仓库主分支"
              className="h-8.5 text-[12.5px]"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="gh-subpath-input" className="text-[12.5px] text-[var(--ui-text)]">
              子目录（可选）
            </Label>
            <Input
              id="gh-subpath-input"
              type="text"
              autoComplete="off"
              value={subpath}
              onChange={(e) => setSubpath(e.target.value)}
              placeholder="如 notes/2026"
              className="h-8.5 text-[12.5px]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="gh-token-input" className="text-[12.5px] text-[var(--ui-text)]">
              GitHub Token（可选）
            </Label>
            <a
              id="gh-token-help-link"
              href={GITHUB_PAT_NEW_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--ui-accent)] hover:underline"
            >
              <span>获取 Token</span>
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </div>
          <Input
            id="gh-token-input"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Fine-grained PAT（公开仓库只读可留空）"
            className="h-8.5 text-[12.5px]"
          />
          <p className="m-0 flex items-start gap-1 text-[11.5px] leading-snug text-[var(--ui-muted)]">
            <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            <span>
              仅保存在当前浏览器本地。创建时选 Only select repositories 勾选笔记仓库，在 Repository
              permissions 中开启 Contents（读写选 Read and write，仅浏览选 Read-only）。
            </span>
          </p>
        </div>

        <label
          htmlFor="gh-readonly-toggle"
          className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] px-3.5 py-2.5"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <strong className="text-[13px] font-normal text-[var(--ui-text)]">只读模式</strong>
            <small className="text-[11.5px] text-[var(--ui-muted)]">
              {token.trim()
                ? "开启后仅浏览和导出，防止误改云端笔记"
                : "未填写 Token 时自动启用只读模式"}
            </small>
          </span>
          <span className="relative inline-flex shrink-0 items-center">
            <input
              id="gh-readonly-toggle"
              type="checkbox"
              checked={readOnly || !token.trim()}
              disabled={!token.trim()}
              onChange={(e) => setReadOnly(e.target.checked)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="h-[22px] w-[38px] rounded-full bg-[color-mix(in_srgb,var(--ui-text)_16%,transparent)] transition-colors peer-checked:bg-[var(--ui-accent)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ui-accent)]/35 peer-disabled:opacity-60"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-0.5 size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform peer-checked:translate-x-4"
            />
          </span>
        </label>

        {error && (
          <p
            id="gh-connect-error"
            role="alert"
            className="m-0 rounded-lg border border-[color-mix(in_srgb,var(--ui-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-3 py-2 text-[12px] leading-snug text-[var(--ui-danger)]"
          >
            {error}
          </p>
        )}

        <DialogFooter className="mt-1 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => setCloudWorkspaceOpen(false)}
          >
            取消
          </Button>
          <Button id="gh-connect-submit" type="submit" size="sm" disabled={busy}>
            {busy ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                <span>正在连接…</span>
              </>
            ) : (
              "连接并打开"
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

export function CloudWorkspaceDialog() {
  const open = useDialogStore((s) => s.cloudWorkspaceOpen);
  if (!open) return null;

  return (
    <Dialog open onOpenChange={(next) => setCloudWorkspaceOpen(next)}>
      <CloudWorkspaceDialogBody />
    </Dialog>
  );
}
