import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  bridge,
  normalizeImageHostSettings,
  type ImageHostKind,
  type ImageHostSettings,
} from "@/services/bridge";
import { handleImageHostSave } from "@/ui/settingsDialog";

interface ImageHostSettingsPanelProps {
  value?: ImageHostSettings;
  openSeq: number;
}

export function ImageHostSettingsPanel({ value, openSeq }: ImageHostSettingsPanelProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<ImageHostSettings>(() => normalizeImageHostSettings(value));
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setDraft(normalizeImageHostSettings(value));
    setTestStatus(null);
  }, [openSeq, value]);

  const setKind = (kind: ImageHostKind) => {
    setDraft((prev) => ({ ...prev, kind }));
    setTestStatus(null);
  };

  const patchGitHub = (patch: Partial<ImageHostSettings["github"]>) => {
    setDraft((prev) => ({ ...prev, github: { ...prev.github, ...patch } }));
    setTestStatus(null);
  };

  const patchS3 = (patch: Partial<ImageHostSettings["s3"]>) => {
    setDraft((prev) => ({ ...prev, s3: { ...prev.s3, ...patch } }));
    setTestStatus(null);
  };

  const handleSave = () => {
    const normalized = normalizeImageHostSettings(draft);
    setDraft(normalized);
    handleImageHostSave(normalized);
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setTestStatus(null);
    try {
      const normalized = normalizeImageHostSettings(draft);
      const res = await bridge.testImageHostConnection(normalized);
      setTestStatus({ ok: res.ok, message: res.message });
    } catch (err) {
      setTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-[var(--ui-text)]">
          {t("settings.imageHost.service")}
        </span>
        <ToggleGroup aria-label={t("settings.imageHost.typeAria")} className="w-fit">
          <ToggleGroupItem
            data-image-host-kind="github"
            active={draft.kind === "github"}
            onClick={() => setKind("github")}
          >
            GitHub
          </ToggleGroupItem>
          <ToggleGroupItem
            data-image-host-kind="s3"
            active={draft.kind === "s3"}
            onClick={() => setKind("s3")}
          >
            {t("settings.imageHost.s3")}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {draft.kind === "github" ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-gh-repo" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.ghRepo")}
            </Label>
            <Input
              id="img-host-gh-repo"
              type="text"
              value={draft.github.repo}
              onChange={(e) => patchGitHub({ repo: e.target.value })}
              placeholder="owner/repo"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-gh-branch" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.ghBranch")}
            </Label>
            <Input
              id="img-host-gh-branch"
              type="text"
              value={draft.github.branch}
              onChange={(e) => patchGitHub({ branch: e.target.value })}
              placeholder="main"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-gh-prefix" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.ghPrefix")}
            </Label>
            <Input
              id="img-host-gh-prefix"
              type="text"
              value={draft.github.pathPrefix}
              onChange={(e) => patchGitHub({ pathPrefix: e.target.value })}
              placeholder="images"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-gh-token" className="text-[12px] text-[var(--ui-text2)]">
              Personal Access Token
            </Label>
            <Input
              id="img-host-gh-token"
              type="password"
              value={draft.github.token}
              onChange={(e) => patchGitHub({ token: e.target.value })}
              placeholder="ghp_... / github_pat_..."
              autoComplete="off"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <Label htmlFor="img-host-gh-url" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.ghUrl")}
            </Label>
            <Input
              id="img-host-gh-url"
              type="text"
              value={draft.github.customUrlTemplate}
              onChange={(e) => patchGitHub({ customUrlTemplate: e.target.value })}
              placeholder={t("settings.imageHost.ghUrlPlaceholder")}
              className="h-8"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1 sm:col-span-2">
            <Label htmlFor="img-host-s3-endpoint" className="text-[12px] text-[var(--ui-text2)]">
              Endpoint
            </Label>
            <Input
              id="img-host-s3-endpoint"
              type="text"
              value={draft.s3.endpoint}
              onChange={(e) => patchS3({ endpoint: e.target.value })}
              placeholder="https://<account>.r2.cloudflarestorage.com"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-bucket" className="text-[12px] text-[var(--ui-text2)]">
              Bucket
            </Label>
            <Input
              id="img-host-s3-bucket"
              type="text"
              value={draft.s3.bucket}
              onChange={(e) => patchS3({ bucket: e.target.value })}
              placeholder="my-images"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-region" className="text-[12px] text-[var(--ui-text2)]">
              Region
            </Label>
            <Input
              id="img-host-s3-region"
              type="text"
              value={draft.s3.region}
              onChange={(e) => patchS3({ region: e.target.value })}
              placeholder="auto"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-ak" className="text-[12px] text-[var(--ui-text2)]">
              Access Key ID
            </Label>
            <Input
              id="img-host-s3-ak"
              type="text"
              value={draft.s3.accessKeyId}
              onChange={(e) => patchS3({ accessKeyId: e.target.value })}
              autoComplete="off"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-sk" className="text-[12px] text-[var(--ui-text2)]">
              Secret Access Key
            </Label>
            <Input
              id="img-host-s3-sk"
              type="password"
              value={draft.s3.secretAccessKey}
              onChange={(e) => patchS3({ secretAccessKey: e.target.value })}
              autoComplete="off"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-public" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.s3Public")}
            </Label>
            <Input
              id="img-host-s3-public"
              type="text"
              value={draft.s3.publicBaseUrl}
              onChange={(e) => patchS3({ publicBaseUrl: e.target.value })}
              placeholder="https://img.example.com"
              className="h-8"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="img-host-s3-prefix" className="text-[12px] text-[var(--ui-text2)]">
              {t("settings.imageHost.ghPrefix")}
            </Label>
            <Input
              id="img-host-s3-prefix"
              type="text"
              value={draft.s3.pathPrefix}
              onChange={(e) => patchS3({ pathPrefix: e.target.value })}
              placeholder="images"
              className="h-8"
            />
          </div>
          <div className="flex items-center justify-between gap-3 pt-1 sm:col-span-2">
            <Label
              htmlFor="img-host-s3-path-style"
              className="text-[12.5px] font-normal text-[var(--ui-text2)]"
            >
              {t("settings.imageHost.s3PathStyle")}
            </Label>
            <Switch
              id="img-host-s3-path-style"
              checked={draft.s3.forcePathStyle}
              onCheckedChange={(checked) => patchS3({ forcePathStyle: checked })}
            />
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-[color-mix(in_srgb,var(--ui-border)_75%,transparent)] pt-2.5">
        <Label
          htmlFor="img-host-fallback-local"
          className="text-[12.5px] font-normal text-[var(--ui-text2)]"
        >
          {t("settings.imageHost.fallbackLocal")}
        </Label>
        <Switch
          id="img-host-fallback-local"
          checked={draft.fallbackToLocal}
          onCheckedChange={(checked) => setDraft((prev) => ({ ...prev, fallbackToLocal: checked }))}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button id="btn-image-host-save" type="button" size="sm" onClick={handleSave}>
          {t("common.saveConfig")}
        </Button>
        <Button
          id="btn-image-host-test"
          type="button"
          variant="outline"
          size="sm"
          disabled={testing}
          onClick={() => void handleTest()}
        >
          {testing && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          {testing ? t("settings.imageHost.testing") : t("settings.imageHost.test")}
        </Button>
        {testStatus && (
          <span
            id="image-host-test-status"
            role="status"
            className={cn(
              "text-[12px]",
              testStatus.ok ? "text-[var(--ui-accent)]" : "text-[var(--ui-danger)]",
            )}
          >
            {testStatus.message}
          </span>
        )}
      </div>

      <p className="m-0 text-[11.5px] leading-relaxed text-[var(--ui-muted)]">
        {t("settings.imageHost.securityTipBefore")}
        <code>PUT</code>
        {t("settings.imageHost.securityTipMid1")}
        <code>Authorization</code>
        {t("settings.imageHost.securityTipMid2")}
        <code>x-amz-*</code>
        {t("settings.imageHost.securityTipAfter")}
      </p>
    </div>
  );
}
