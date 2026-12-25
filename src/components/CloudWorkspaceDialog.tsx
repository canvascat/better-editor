import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ExternalLink, Loader2, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { bridge } from "@/services/bridge";
import { parseGiteeRepoInput } from "@/services/giteeFs";
import { parseGitHubRepoInput } from "@/services/githubFs";
import { setCloudWorkspaceOpen, useDialogStore } from "@/store";
import { useAppShellHandlers } from "./appShellHandlers";
import { SettingsGroupCard, SettingsRow } from "./SettingsPrimitives";
import { WorkspaceKindIcon } from "./WorkspaceKindIcon";

type CloudProviderId = "github" | "gitee" | "webdav";

const GITHUB_PAT_NEW_URL = "https://github.com/settings/personal-access-tokens/new";
const GITEE_PAT_NEW_URL = "https://gitee.com/profile/personal_access_tokens/new";

const PROVIDERS: Array<{ id: CloudProviderId; label: string; title: string; subtitle: string }> = [
  {
    id: "github",
    label: "GitHub",
    title: "连接 GitHub 仓库",
    subtitle: "支持 Fine-grained PAT 读写，公开仓库留空自动以只读模式打开。",
  },
  {
    id: "gitee",
    label: "Gitee",
    title: "连接 Gitee 仓库",
    subtitle: "支持私人令牌读写，公开仓库留空自动以只读模式打开。",
  },
  {
    id: "webdav",
    label: "WebDAV",
    title: "连接 WebDAV 服务",
    subtitle:
      "支持已开启跨域（CORS）的自建 WebDAV（如 AList、Nextcloud、DuFS、NAS 反代）；坚果云等公有网盘需经反代转发，或同步到本地后打开本地文件夹。",
  },
];

const ROW_INPUT_CLASS = "h-8 w-[240px] max-sm:w-full text-[12.5px]";

function CloudSwitchRow({
  id,
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex min-h-[52px] cursor-pointer items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-[color-mix(in_srgb,var(--ui-text)_2.5%,transparent)]",
        disabled && "cursor-not-allowed opacity-70",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="text-[13.5px] font-normal text-[var(--ui-text)]">{title}</strong>
        <small className="text-[12px] leading-relaxed text-[var(--ui-muted)]">{description}</small>
      </span>
      <span className="relative inline-flex shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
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
  );
}

function CloudWorkspaceDialogBody() {
  const { onCloudWorkspaceConnected } = useAppShellHandlers();
  const [provider, setProvider] = useState<CloudProviderId>("github");

  // Git 仓库字段（GitHub / Gitee 共用）
  const [repoInput, setRepoInput] = useState("");
  const [branch, setBranch] = useState("");
  const [subpath, setSubpath] = useState("");
  const [token, setToken] = useState("");
  const [gitReadOnly, setGitReadOnly] = useState(false);

  // WebDAV 字段
  const [davUrl, setDavUrl] = useState("");
  const [davUser, setDavUser] = useState("");
  const [davPass, setDavPass] = useState("");
  const [davLabel, setDavLabel] = useState("");
  const [davReadOnly, setDavReadOnly] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const repoRef = useRef<HTMLInputElement | null>(null);
  const davUrlRef = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    repoRef.current?.focus();
  }, []);

  const activeMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];

  const switchProvider = (next: CloudProviderId) => {
    setProvider(next);
    setError("");
    requestAnimationFrame(() => {
      if (next === "webdav") davUrlRef.current?.focus();
      else repoRef.current?.focus();
    });
  };

  const tryAutofillFromUrl = (raw: string) => {
    if (provider === "webdav" || !/^https?:\/\//i.test(raw.trim())) return;
    try {
      const parsed = provider === "gitee" ? parseGiteeRepoInput(raw) : parseGitHubRepoInput(raw);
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

    setBusy(true);
    try {
      if (provider === "webdav") {
        const meta = await bridge.connectWebDavWorkspace({
          url: davUrl,
          username: davUser,
          password: davPass,
          readOnly: davReadOnly,
          label: davLabel.trim() || undefined,
        });
        setCloudWorkspaceOpen(false);
        onCloudWorkspaceConnected(meta);
        return;
      }

      const parsed =
        provider === "gitee" ? parseGiteeRepoInput(repoInput) : parseGitHubRepoInput(repoInput);
      const finalBranch = branch.trim() || parsed.branch || "";
      const finalSubpath = subpath.trim() || parsed.subpath || "";
      const finalToken = token.trim();
      const effectiveReadOnly = gitReadOnly || !finalToken;
      const config = {
        owner: parsed.owner,
        repo: parsed.repo,
        branch: finalBranch,
        subpath: finalSubpath,
        token: finalToken,
        readOnly: effectiveReadOnly,
      };
      const meta =
        provider === "gitee"
          ? await bridge.connectGiteeWorkspace(config)
          : await bridge.connectGitHubWorkspace(config);
      setCloudWorkspaceOpen(false);
      onCloudWorkspaceConnected(meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const isGitee = provider === "gitee";
  const tokenHelpUrl = isGitee ? GITEE_PAT_NEW_URL : GITHUB_PAT_NEW_URL;

  return (
    <DialogContent
      id="cloud-workspace-dialog"
      hideClose
      aria-labelledby="cloud-ws-title"
      aria-describedby="cloud-ws-desc"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        repoRef.current?.focus();
      }}
      className="flex h-[min(84vh,560px)] w-[min(740px,94vw)] max-w-[740px] flex-row gap-0 overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-0 shadow-[var(--ui-shadow-lg)] max-sm:h-[min(88vh,640px)] max-sm:flex-col"
    >
      <DialogTitle id="cloud-ws-title" className="sr-only">
        连接云端笔记仓库
      </DialogTitle>
      <DialogDescription id="cloud-ws-desc" className="sr-only">
        支持 GitHub、Gitee 仓库与标准 WebDAV 服务，凭据仅保存在当前浏览器本地。
      </DialogDescription>

      {/* 左侧来源导航栏（与设置中心统一） */}
      <aside className="flex w-[196px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        <div className="mb-2 px-2.5 pt-1 text-[11.5px] font-medium text-[var(--ui-muted)]">
          云端来源
        </div>

        <nav
          role="tablist"
          aria-label="选择云端来源"
          aria-orientation="vertical"
          className="flex flex-1 flex-col gap-0.5 max-sm:flex-row max-sm:overflow-x-auto"
        >
          {PROVIDERS.map((item) => {
            const active = provider === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-cloud-provider={item.id}
                onClick={() => switchProvider(item.id)}
                className={cn(
                  "flex h-8.5 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35 max-sm:w-auto",
                  active
                    ? "bg-[color-mix(in_srgb,var(--ui-text)_8%,transparent)] font-medium text-[var(--ui-heading)]"
                    : "font-normal text-[var(--ui-text2)] hover:bg-[color-mix(in_srgb,var(--ui-text)_4%,transparent)] hover:text-[var(--ui-text)]",
                )}
              >
                <WorkspaceKindIcon
                  kind={item.id}
                  className={cn("size-[15px]", active ? "text-[var(--ui-heading)]" : "opacity-80")}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto px-2 pt-3 text-[11px] leading-relaxed text-[var(--ui-muted)] max-sm:hidden">
          <p className="m-0 flex items-center gap-1 font-medium text-[var(--ui-text2)]">
            <Lock className="size-3 shrink-0" aria-hidden="true" />
            <span>仅存本地浏览器</span>
          </p>
          <p className="m-0 mt-0.5 opacity-85">
            凭据保存在本机 IndexedDB，不经过任何第三方服务器。
          </p>
        </div>
      </aside>

      {/* 右侧表单画布 */}
      <form
        className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label="关闭"
        >
          <X className="size-3.5" aria-hidden="true" />
        </DialogClose>

        <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-5 max-sm:px-4 max-sm:pt-5">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1 pr-8">
              <h2 className="m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]">
                {activeMeta.title}
              </h2>
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--ui-muted)]">
                {activeMeta.subtitle}
              </p>
            </div>

            {provider === "webdav" ? (
              <>
                <SettingsGroupCard title="服务配置">
                  <SettingsRow
                    title="服务地址"
                    htmlFor="webdav-url-input"
                    description="服务端需允许当前站点跨域访问（CORS）"
                  >
                    <Input
                      id="webdav-url-input"
                      ref={davUrlRef}
                      type="url"
                      autoComplete="off"
                      value={davUrl}
                      onChange={(e) => {
                        setDavUrl(e.target.value);
                        if (error) setError("");
                      }}
                      placeholder="https://dav.example.com/notes/"
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title="备注名称"
                    htmlFor="webdav-label-input"
                    description="可选，默认显示域名与目录路径"
                  >
                    <Input
                      id="webdav-label-input"
                      type="text"
                      autoComplete="off"
                      value={davLabel}
                      onChange={(e) => setDavLabel(e.target.value)}
                      placeholder="如 我的云端笔记"
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                </SettingsGroupCard>

                <SettingsGroupCard title="访问凭据与权限">
                  <SettingsRow title="用户名" htmlFor="webdav-user-input" description="可选">
                    <Input
                      id="webdav-user-input"
                      type="text"
                      autoComplete="off"
                      value={davUser}
                      onChange={(e) => setDavUser(e.target.value)}
                      placeholder="账号或邮箱"
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title="密码 / 应用密码"
                    htmlFor="webdav-pass-input"
                    description="建议使用应用专用密码"
                  >
                    <Input
                      id="webdav-pass-input"
                      type="password"
                      autoComplete="off"
                      value={davPass}
                      onChange={(e) => setDavPass(e.target.value)}
                      placeholder="输入访问密码"
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <CloudSwitchRow
                    id="webdav-readonly-toggle"
                    title="只读模式"
                    description="开启后仅浏览和导出，防止误改云端笔记"
                    checked={davReadOnly}
                    onChange={setDavReadOnly}
                  />
                </SettingsGroupCard>
              </>
            ) : (
              <>
                <SettingsGroupCard title="仓库位置">
                  <SettingsRow
                    title="仓库地址"
                    htmlFor="gh-repo-input"
                    description="支持 owner/repo 或完整链接"
                  >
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
                      placeholder={
                        isGitee ? "owner/repo 或 gitee.com/..." : "owner/repo 或 github.com/..."
                      }
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title="分支"
                    htmlFor="gh-branch-input"
                    description="可选，默认读取仓库主分支"
                  >
                    <Input
                      id="gh-branch-input"
                      type="text"
                      autoComplete="off"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder={isGitee ? "master" : "main"}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title="子目录"
                    htmlFor="gh-subpath-input"
                    description="可选，仅挂载仓库内某个目录"
                  >
                    <Input
                      id="gh-subpath-input"
                      type="text"
                      autoComplete="off"
                      value={subpath}
                      onChange={(e) => setSubpath(e.target.value)}
                      placeholder="如 notes/2026"
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                </SettingsGroupCard>

                <SettingsGroupCard title="访问凭据与权限">
                  <SettingsRow
                    title={
                      <span className="inline-flex items-center gap-2">
                        <span>{isGitee ? "Gitee 私人令牌" : "GitHub Token"}</span>
                        <a
                          id="gh-token-help-link"
                          href={tokenHelpUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--ui-accent)] hover:underline"
                        >
                          <span>{isGitee ? "获取令牌" : "获取 Token"}</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      </span>
                    }
                    htmlFor="gh-token-input"
                    description={
                      isGitee
                        ? "勾选 projects 权限可读写，留空仅只读公开库"
                        : "仅勾选单个仓库 Contents 权限，留空仅只读公开库"
                    }
                  >
                    <Input
                      id="gh-token-input"
                      type="password"
                      autoComplete="off"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder={isGitee ? "私人令牌（可选）" : "Fine-grained PAT（可选）"}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <CloudSwitchRow
                    id="gh-readonly-toggle"
                    title="只读模式"
                    description={
                      token.trim()
                        ? "开启后仅浏览和导出，防止误改云端笔记"
                        : "未填写令牌时自动启用只读模式"
                    }
                    checked={gitReadOnly || !token.trim()}
                    disabled={!token.trim()}
                    onChange={setGitReadOnly}
                  />
                </SettingsGroupCard>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="shrink-0 px-7 pb-3 max-sm:px-4">
            <p
              id="gh-connect-error"
              role="alert"
              className="m-0 rounded-xl border border-[color-mix(in_srgb,var(--ui-danger)_35%,transparent)] bg-[color-mix(in_srgb,var(--ui-danger)_8%,transparent)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--ui-danger)]"
            >
              {error}
            </p>
          </div>
        )}

        {/* 底部固定操作栏 */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[color-mix(in_srgb,var(--ui-border)_72%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_35%,var(--ui-sheet))] px-7 py-3.5 max-sm:px-4">
          <span className="text-[11.5px] text-[var(--ui-muted)] max-sm:hidden">
            默认按 Ctrl+S 手动提交，可在设置中开启自动保存
          </span>
          <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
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
          </div>
        </footer>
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
