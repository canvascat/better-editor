import { afterEach, expect, it } from 'vite-plus/test';
import {
  fileUrlToPath,
  resolveImageDisplaySrc,
  resolveImageDisplaySrcAsync,
  resolveLocalFilePath,
} from '../bridge';
import { _resetWebFsForTests } from '../webFs';

const share = '\\\\server\\share';

afterEach(() => {
  _resetWebFsForTests();
});

it.each([
  ['file://server/share/p.png', share + '\\p.png'],
  ['file:///Z:/a.png', 'Z:\\a.png'],
  ['file:///a/b.png', '/a/b.png'],
  ['file:///C:/bad%.png', ''],
  ['file:///a%20b%23.png?q#s', '/a b#.png'],
])('转换文件地址 %s', (src, expected) => {
  expect(fileUrlToPath(src)).toBe(expected);
  expect(resolveLocalFilePath(src, null)).toBe(expected || null);
  expect(resolveImageDisplaySrc(src, null)).toBe('');
});

it.each([
  ['/MyNotes/foo.md', './p.png', '/MyNotes/p.png'],
  ['/MyNotes/sub/foo.md', '../p.png', '/MyNotes/p.png'],
  ['/MyNotes/foo.md', '%E4%B8%AD%E6%96%87%20+.png?v=2', '/MyNotes/中文 +.png'],
  ['Z:\\foo.md', './p.png', 'Z:\\p.png'],
  [share + '\\dir\\foo.md', '../p.png', share + '\\p.png'],
])('未绑定工作区时仍能规范化相对路径 %s -> %s', (doc, src, expected) => {
  expect(resolveLocalFilePath(src, doc)).toBe(expected);
});

it.each(['http://a/p.png', 'https://a/p.png', 'data:image/png;base64,AA', 'blob:https://example.com/123'])(
  '外部或内联地址 %s 原样返回且不当作本地文件读取',
  async (src) => {
    expect(resolveImageDisplaySrc(src, '/MyNotes/foo.md')).toBe(src);
    expect(await resolveImageDisplaySrcAsync(src, '/MyNotes/foo.md')).toBe(src);
    expect(resolveLocalFilePath(src, '/MyNotes/foo.md')).toBeNull();
  }
);
