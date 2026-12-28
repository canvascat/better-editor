import { abortError } from "./epubImageAssets";
import {
  finalizeEpubContent,
  prepareEpubDocument,
  resolveEpubMedia,
  type EpubContentInput,
  type EpubContentStats,
} from "./epubContent";
import { buildEpubPackage, EPUB_ERRORS, EPUB_LIMITS } from "./epubPackage";

export async function exportEpubBytes(
  input: EpubContentInput,
  options: { signal?: AbortSignal; now?: Date; uuid?: string } = {},
) {
  if (options.signal?.aborted) throw abortError();
  if (input.markdown.length > EPUB_LIMITS.maxXmlCssBytes) throw new Error(EPUB_ERRORS.tooLarge);
  const prepared = prepareEpubDocument(input);
  const stats: EpubContentStats = {
    missingImageCount: 0,
    diagramFallbackCount: 0,
    mathFallbackCount: prepared.mathFallbackCount,
  };
  const images = await resolveEpubMedia(prepared, { signal: options.signal, stats });
  if (options.signal?.aborted) throw abortError();
  const content = finalizeEpubContent(prepared, images);
  return { bytes: buildEpubPackage(content, options), stats };
}
