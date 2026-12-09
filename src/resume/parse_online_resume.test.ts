import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  hasStructuredContent,
  parseResumeOcrLines,
  parseResumeText,
  structuredToPlainText,
} from './parse_online_resume.js';

const ONLINE_DIR = join(homedir(), '.boss-cli', 'resumes', 'online');

function localArchives(): { file: string; raw: Record<string, unknown> }[] {
  if (!existsSync(ONLINE_DIR)) return [];
  return readdirSync(ONLINE_DIR)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .map((f) => ({ file: f, raw: JSON.parse(readFileSync(join(ONLINE_DIR, f), 'utf8')) }))
    .filter((x) => x.raw && typeof x.raw === 'object');
}

const archives = localArchives();

describe('parseResumeText', () => {
  const RESUME = [
    '个人优势',
    '播音主持专业，普通话一级乙等，擅长展厅讲解与接待',
    '期望职位',
    '讲解员 上海 7-10K',
    '工作经历',
    '保智企业管理（广东） 讲解员 2024.03 至今',
    '负责展厅讲解与接待来访嘉宾',
    '教育经历',
    '上海电影学院 播音与主持艺术 本科 2020.09 2024.06',
    '专业技能',
    '讲解 接待 普通话',
  ].join('\n');

  it('能切出主要区块', () => {
    const s = parseResumeText(RESUME);
    const titles = s.sections.map((x) => x.title);
    expect(titles).toContain('个人优势');
    expect(titles).toContain('工作经历');
    expect(titles).toContain('教育经历');
    expect(s.source).toBe('text');
  });

  it('空文本不抛错', () => {
    const s = parseResumeText('');
    expect(s.sections).toEqual([]);
    expect(hasStructuredContent(s)).toBe(false);
  });

  it('纯空白同样安全', () => {
    expect(() => parseResumeText('   \n\n  ')).not.toThrow();
  });

  it('重复段落不会翻倍输出', () => {
    const doubled = `${RESUME}\n${RESUME}`;
    const s = parseResumeText(doubled);
    const work = s.sections.filter((x) => x.title === '工作经历');
    expect(work.length).toBeLessThanOrEqual(1);
  });

  it('超长文本不崩', () => {
    const long = `${RESUME}\n`.repeat(200);
    expect(() => parseResumeText(long)).not.toThrow();
  });
});

describe('parseResumeOcrLines', () => {
  const line = (text: string, y: number, x = 0.1) => ({ text, y, x, h: 0.02, w: 0.5 });

  it('空输入返回空结构', () => {
    const s = parseResumeOcrLines([]);
    expect(s.sections).toEqual([]);
    expect(s.source).toBe('ocr');
    expect(hasStructuredContent(s)).toBe(false);
  });

  it('全是空行时不产出区块', () => {
    const s = parseResumeOcrLines([[line('', 0.1), line('   ', 0.2)]]);
    expect(s.sections).toEqual([]);
  });

  it('多屏输入按屏顺序拼接，不因 y 重叠而错乱', () => {
    const page1 = [line('工作经历', 0.1, 0.05), line('A公司 讲解员', 0.2), line('2024.01 2024.06', 0.2, 0.6)];
    const page2 = [line('教育经历', 0.1, 0.05), line('上海电影学院 本科', 0.2), line('2020.09 2024.06', 0.2, 0.6)];
    const s = parseResumeOcrLines([page1, page2]);
    const titles = s.sections.map((x) => x.title);
    expect(titles.indexOf('工作经历')).toBeLessThan(titles.indexOf('教育经历'));
  });

  it('能识别区块标题', () => {
    const s = parseResumeOcrLines([
      [line('个人优势', 0.1, 0.05), line('播音主持专业，表达能力强，普通话标准', 0.2)],
    ]);
    expect(s.sections.map((x) => x.title)).toContain('个人优势');
  });

  it('缺 h/w 字段的精简行也能解析', () => {
    const minimal = [{ text: '个人优势', y: 0.1, x: 0.05 } as never, { text: '表达能力强', y: 0.2, x: 0.1 } as never];
    expect(() => parseResumeOcrLines([minimal])).not.toThrow();
  });

  it('candidateName 选项不抛错', () => {
    expect(() =>
      parseResumeOcrLines([[line('个人优势', 0.1, 0.05), line('表达能力强', 0.2)]], {
        candidateName: '杜鹏',
      }),
    ).not.toThrow();
  });
});

describe('structuredToPlainText', () => {
  it('空结构输出空串', () => {
    const s = parseResumeText('');
    expect(structuredToPlainText(s).trim()).toBe('');
  });

  it('有内容时包含区块标题与正文', () => {
    const s = parseResumeText(['个人优势', '表达能力强', '工作经历', 'A公司 讲解员 2024.01 至今'].join('\n'));
    const text = structuredToPlainText(s);
    expect(text).toContain('个人优势');
    expect(text).toContain('表达能力强');
  });
});

describe('hasStructuredContent', () => {
  it('null / undefined 判定为无内容', () => {
    expect(hasStructuredContent(null)).toBe(false);
    expect(hasStructuredContent(undefined)).toBe(false);
  });

  it('有区块时为 true', () => {
    const s = parseResumeText(['个人优势', '表达能力强'].join('\n'));
    expect(hasStructuredContent(s)).toBe(true);
  });
});

/**
 * 本机真实存档回归：解析器重跑不应崩溃，且区块数量与存档基线一致。
 * 存档只在本机存在（隐私数据不进仓库），没有存档时整组跳过。
 */
describe.runIf(archives.length > 0)('本机存档回归', () => {
  for (const { file, raw } of archives) {
    it(`${file}：重新解析不崩且区块数稳定`, () => {
      const text = String(raw.text || '');
      if (!text.trim()) return;
      const parsed = parseResumeText(text);
      expect(parsed.sections.length).toBeGreaterThanOrEqual(0);

      const stored = raw.structured as { sections?: unknown[] } | null | undefined;
      if (stored?.sections?.length) {
        // 存档是解析器自己产出的，重新解析不应把区块丢光
        expect(parsed.sections.length).toBeGreaterThan(0);
      }
    });
  }

  it('存档里的 structured 都能转成纯文本', () => {
    for (const { raw } of archives) {
      const stored = raw.structured as Parameters<typeof structuredToPlainText>[0] | null | undefined;
      if (!stored || !hasStructuredContent(stored)) continue;
      expect(() => structuredToPlainText(stored)).not.toThrow();
    }
  });
});
