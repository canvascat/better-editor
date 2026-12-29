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
import { useI18n, type MessageKey } from "@/i18n";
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

const PROVIDERS: Array<{
  id: CloudProviderId;
  label: string;
  titleKey: MessageKey;
  subtitleKey: MessageKey;
}> = [
  {
    id: "github",
    label: "GitHub",
    titleKey: "cloud.githubTitle",
    subtitleKey: "cloud.githubSubtitle",
  },
  {
    id: "gitee",
    label: "Gitee",
    titleKey: "cloud.giteeTitle",
    subtitleKey: "cloud.giteeSubtitle",
  },
  {
    id: "webdav",
    label: "WebDAV",
    titleKey: "cloud.webdavTitle",
    subtitleKey: "cloud.webdavSubtitle",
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
  const { t } = useI18n();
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
        {t("cloud.dialogTitle")}
      </DialogTitle>
      <DialogDescription id="cloud-ws-desc" className="sr-only">
        {t("cloud.dialogDesc")}
      </DialogDescription>

      {/* 左侧来源导航栏（与设置中心统一） */}
      <aside className="flex w-[196px] shrink-0 flex-col border-r border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_62%,var(--ui-card))] p-3 select-none max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        <div className="mb-2 px-2.5 pt-1 text-[11.5px] font-medium text-[var(--ui-muted)]">
          {t("cloud.sourceTitle")}
        </div>

        <nav
          role="tablist"
          aria-label={t("cloud.sourceNavAria")}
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
            <span>{t("cloud.localOnlyTitle")}</span>
          </p>
          <p className="m-0 mt-0.5 opacity-85">{t("cloud.localOnlyDesc")}</p>
        </div>
      </aside>

      {/* 右侧表单画布 */}
      <form
        className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ui-sheet)]"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <DialogClose
          className="absolute top-3.5 right-3.5 z-10 inline-flex size-7 items-center justify-center rounded-full border border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] bg-[var(--ui-card)]/90 text-[var(--ui-muted)] shadow-xs transition-colors hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent)]/35"
          aria-label={t("common.close")}
        >
          <X className="size-3.5" aria-hidden="true" />
        </DialogClose>

        <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-5 max-sm:px-4 max-sm:pt-5">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1 pr-8">
              <h2 className="m-0 text-[18px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]">
                {t(activeMeta.titleKey)}
              </h2>
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--ui-muted)]">
                {t(activeMeta.subtitleKey)}
              </p>
            </div>

            {provider === "webdav" ? (
              <>
                <SettingsGroupCard title={t("cloud.davSectionConfig")}>
                  <SettingsRow
                    title={t("cloud.davUrl")}
                    htmlFor="webdav-url-input"
                    description={t("cloud.davUrlDesc")}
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
                    title={t("cloud.davLabel")}
                    htmlFor="webdav-label-input"
                    description={t("cloud.davLabelDesc")}
                  >
                    <Input
                      id="webdav-label-input"
                      type="text"
                      autoComplete="off"
                      value={davLabel}
                      onChange={(e) => setDavLabel(e.target.value)}
                      placeholder={t("cloud.davLabelPlaceholder")}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                </SettingsGroupCard>

                <SettingsGroupCard title={t("cloud.sectionAuth")}>
                  <SettingsRow
                    title={t("cloud.davUser")}
                    htmlFor="webdav-user-input"
                    description={t("cloud.optional")}
                  >
                    <Input
                      id="webdav-user-input"
                      type="text"
                      autoComplete="off"
                      value={davUser}
                      onChange={(e) => setDavUser(e.target.value)}
                      placeholder={t("cloud.davUserPlaceholder")}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title={t("cloud.davPass")}
                    htmlFor="webdav-pass-input"
                    description={t("cloud.davPassDesc")}
                  >
                    <Input
                      id="webdav-pass-input"
                      type="password"
                      autoComplete="off"
                      value={davPass}
                      onChange={(e) => setDavPass(e.target.value)}
                      placeholder={t("cloud.davPassPlaceholder")}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <CloudSwitchRow
                    id="webdav-readonly-toggle"
                    title={t("cloud.readOnlyTitle")}
                    description={t("cloud.readOnlyDesc")}
                    checked={davReadOnly}
                    onChange={setDavReadOnly}
                  />
                </SettingsGroupCard>
              </>
            ) : (
              <>
                <SettingsGroupCard title={t("cloud.gitSectionRepo")}>
                  <SettingsRow
                    title={t("cloud.gitRepo")}
                    htmlFor="gh-repo-input"
                    description={t("cloud.gitRepoDesc")}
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
                        isGitee
                          ? t("cloud.gitRepoPlaceholderGitee")
                          : t("cloud.gitRepoPlaceholderGh")
                      }
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <SettingsRow
                    title={t("cloud.gitBranch")}
                    htmlFor="gh-branch-input"
                    description={t("cloud.gitBranchDesc")}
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
                    title={t("cloud.gitSubpath")}
                    htmlFor="gh-subpath-input"
                    description={t("cloud.gitSubpathDesc")}
                  >
                    <Input
                      id="gh-subpath-input"
                      type="text"
                      autoComplete="off"
                      value={subpath}
                      onChange={(e) => setSubpath(e.target.value)}
                      placeholder={t("cloud.gitSubpathPlaceholder")}
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                </SettingsGroupCard>

                <SettingsGroupCard title={t("cloud.sectionAuth")}>
                  <SettingsRow
                    title={
                      <span className="inline-flex items-center gap-2">
                        <span>
                          {isGitee ? t("cloud.gitTokenLabelGitee") : t("cloud.gitTokenLabelGh")}
                        </span>
                        <a
                          id="gh-token-help-link"
                          href={tokenHelpUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-[var(--ui-accent)] hover:underline"
                        >
                          <span>
                            {isGitee ? t("cloud.gitTokenHelpGitee") : t("cloud.gitTokenHelpGh")}
                          </span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                      </span>
                    }
                    htmlFor="gh-token-input"
                    description={isGitee ? t("cloud.gitTokenDescGitee") : t("cloud.gitTokenDescGh")}
                  >
                    <Input
                      id="gh-token-input"
                      type="password"
                      autoComplete="off"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder={
                        isGitee
                          ? t("cloud.gitTokenPlaceholderGitee")
                          : t("cloud.gitTokenPlaceholderGh")
                      }
                      className={ROW_INPUT_CLASS}
                    />
                  </SettingsRow>
                  <CloudSwitchRow
                    id="gh-readonly-toggle"
                    title={t("cloud.readOnlyTitle")}
                    description={
                      token.trim() ? t("cloud.readOnlyDesc") : t("cloud.readOnlyNoTokenDesc")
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
            {t("cloud.footerHint")}
          </span>
          <div className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setCloudWorkspaceOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button id="gh-connect-submit" type="submit" size="sm" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  <span>{t("cloud.connecting")}</span>
                </>
              ) : (
                t("cloud.connectSubmit")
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
