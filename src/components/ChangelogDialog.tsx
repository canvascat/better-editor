import { Fragment, useMemo, type ReactNode } from "react";
import { ExternalLink, ScrollText, X } from "lucide-react";
import { APP_VERSION } from "@/appInfo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import { bridge } from "@/services/bridge";
import { setChangelogDialogOpen, useDialogStore } from "@/store";
import { getChangelogMarkdown, isCurrentVersion, parseChangelog } from "@/ui/changelog";
import { openProjectReleases } from "@/ui/projectShare";

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--ui-heading)]">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--ui-hover)] px-1 py-0.5 font-mono text-[12px] text-[var(--ui-text2)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const label = linkMatch[1];
      const href = linkMatch[2].trim();
      if (isSafeExternalUrl(href)) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              void bridge.openExternal(href);
            }}
            className="text-[var(--ui-accent)] underline underline-offset-2 hover:opacity-80"
          >
            {label}
          </a>
        );
      }
      return <Fragment key={idx}>{label}</Fragment>;
    }

    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function ChangelogDialog() {
  const open = useDialogStore((s) => s.changelogOpen);
  const { t } = useI18n();
  const releases = useMemo(() => parseChangelog(getChangelogMarkdown()), []);
  const formattedAppVersion = APP_VERSION.startsWith("v") ? APP_VERSION : `v${APP_VERSION}`;

  return (
    <Dialog open={open} onOpenChange={setChangelogDialogOpen}>
      <DialogContent
        id="changelog-dialog"
        hideClose
        overlayClassName="z-[60]"
        aria-labelledby="changelog-title"
        aria-describedby={undefined}
        className="z-[60] flex h-[min(85vh,700px)] w-[min(760px,94vw)] max-w-[760px] flex-col gap-0 overflow-hidden rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-sheet)] p-0 shadow-[var(--ui-shadow-lg)]"
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[color-mix(in_srgb,var(--ui-panel)_55%,var(--ui-card))] px-6 py-4 max-sm:flex-col max-sm:items-start max-sm:gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_80%,transparent)] bg-[var(--ui-card)] text-[var(--ui-accent)]">
              <ScrollText className="size-4" aria-hidden="true" />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle
                  id="changelog-title"
                  className="m-0 text-[16px] leading-tight font-semibold tracking-tight text-[var(--ui-heading)]"
                >
                  {t("changelog.title")}
                </DialogTitle>
                <span className="rounded-md bg-[var(--ui-hover)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--ui-muted)]">
                  {formattedAppVersion}
                </span>
              </div>
              <p className="m-0 text-[12px] text-[var(--ui-muted)]">{t("changelog.subtitle")}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-center max-sm:self-end">
            <Button
              id="btn-changelog-releases"
              variant="outline"
              size="sm"
              onClick={() => void openProjectReleases()}
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              <span>{t("changelog.githubReleases")}</span>
            </Button>
            <DialogClose
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 rounded-lg text-[var(--ui-muted)] hover:bg-[var(--ui-hover)] hover:text-[var(--ui-text)]"
                  aria-label={t("changelog.close")}
                />
              }
            >
              <X className="size-4" aria-hidden="true" />
            </DialogClose>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {releases.length === 0 ? (
            <div className="flex h-full items-center justify-center py-12 text-[13px] text-[var(--ui-muted)]">
              {t("changelog.empty")}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {releases.map((release) => {
                const isCurrent = isCurrentVersion(release.version, APP_VERSION);
                return (
                  <article
                    key={`${release.version}-${release.date}`}
                    className="flex flex-col gap-3 rounded-xl border border-[color-mix(in_srgb,var(--ui-border)_82%,transparent)] bg-[var(--ui-card)] p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-[var(--ui-hover)] px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--ui-heading)]">
                          {release.version}
                        </span>
                        {isCurrent && (
                          <span className="inline-flex items-center rounded-md bg-[color-mix(in_srgb,var(--ui-accent)_14%,transparent)] px-2 py-0.5 text-[11px] font-medium text-[var(--ui-accent)]">
                            {t("changelog.currentBadge")}
                          </span>
                        )}
                      </div>
                      {release.date && (
                        <time
                          dateTime={release.date}
                          className="text-[12px] tabular-nums text-[var(--ui-muted)]"
                        >
                          {release.date}
                        </time>
                      )}
                    </div>

                    {release.summary && (
                      <h3 className="m-0 text-[15.5px] leading-[1.4] font-semibold text-[var(--ui-heading)]">
                        {release.summary}
                      </h3>
                    )}

                    {release.intro.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        {release.intro.map((paragraph, idx) => (
                          <p
                            key={idx}
                            className="m-0 text-[13px] leading-[1.65] text-[var(--ui-text2)]"
                          >
                            {renderInlineMarkdown(paragraph)}
                          </p>
                        ))}
                      </div>
                    )}

                    {release.sections.length > 0 && (
                      <div className="flex flex-col gap-3 pt-1">
                        {release.sections.map((section, sIdx) => (
                          <section
                            key={`${section.title}-${sIdx}`}
                            className="flex flex-col gap-1.5"
                          >
                            {section.title && (
                              <h4 className="m-0 text-[12px] font-semibold tracking-wide text-[var(--ui-muted)]">
                                {section.title}
                              </h4>
                            )}
                            {section.paragraphs.map((paragraph, pIdx) => (
                              <p
                                key={pIdx}
                                className="m-0 text-[13px] leading-[1.65] text-[var(--ui-text2)]"
                              >
                                {renderInlineMarkdown(paragraph)}
                              </p>
                            ))}
                            {section.items.length > 0 && (
                              <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-[1.65] text-[var(--ui-text)]">
                                {section.items.map((item, iIdx) => (
                                  <li key={iIdx}>{renderInlineMarkdown(item)}</li>
                                ))}
                              </ul>
                            )}
                          </section>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
