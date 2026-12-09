/**
 * 图片版式 PDF 的兜底识别：PDFKit 抽不出正文时，渲染成图片再走本地 Vision OCR。
 *
 * 判定标准：去掉长串水印 ID 后，有效中文字符太少（< 200）就认为正文在图片里。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..', '..');
const BIN_DIR = join(homedir(), '.boss-cli', 'bin');
const BIN_PATH = join(BIN_DIR, 'pdf-to-images');
const SOURCE_PATH = join(REPO, 'scripts', 'pdf-to-images.swift');

/**
 * 有效中文太少 → 正文大概率在图片里。
 *
 * 阈值取 80：既能拦住「只有水印 ID」的图片版 PDF，又不会误伤简短但正常的文本简历
 * （误判会白跑一遍 OCR，而 OCR 的错字率高于 PDF 文本层）。
 */
export function isLowQualityText(text) {
  const cleaned = String(text || '')
    // 去掉 BOSS 水印 ID、邮箱、长串 token
    .replace(/[A-Za-z0-9_\-~]{18,}/g, ' ')
    .replace(/\S+@\S+\.\S+/g, ' ');
  const cjk = (cleaned.match(/[\u4e00-\u9fa5]/g) || []).length;
  return cjk < 80;
}

function ensureRenderer() {
  if (process.platform !== 'darwin') {
    throw new Error('图片版式 PDF 的 OCR 仅支持 macOS');
  }
  const stale =
    !existsSync(BIN_PATH) ||
    (existsSync(SOURCE_PATH) && statSync(SOURCE_PATH).mtimeMs > statSync(BIN_PATH).mtimeMs);
  if (stale) {
    mkdirSync(BIN_DIR, { recursive: true });
    execFileSync('swiftc', ['-O', SOURCE_PATH, '-o', BIN_PATH], { timeout: 180_000 });
  }
  return BIN_PATH;
}

/**
 * 渲染 PDF 并做 OCR。
 * @param file PDF 路径
 * @param ocrImages 注入 src/ocr/vision.js 的 ocrImages
 * @returns { pageCount, pages, text }
 */
export async function ocrPdf(file, ocrImages) {
  const bin = ensureRenderer();
  const dir = mkdtempSync(join(tmpdir(), 'pdf-ocr-'));
  try {
    const out = execFileSync(bin, [file, dir, '2'], {
      encoding: 'utf8',
      timeout: 180_000,
      maxBuffer: 32 * 1024 * 1024,
    });
    const parsed = JSON.parse(out);
    const files = Array.isArray(parsed.files) ? parsed.files : [];
    if (!files.length) throw new Error('PDF 渲染不出页面');

    const pages = await ocrImages(files);
    const text = pages
      .map((p) =>
        [...(p.lines || [])]
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map((l) => String(l.text || '').trim())
          .filter(Boolean)
          .join('\n'),
      )
      .filter(Boolean)
      .join('\n');

    return { pageCount: parsed.pageCount || files.length, pages, text };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
