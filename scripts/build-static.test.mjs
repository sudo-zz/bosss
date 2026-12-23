import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const DATA_JS = join(ROOT, 'desk', 'dist', 'data.js');

function readBundle() {
  const text = readFileSync(DATA_JS, 'utf8');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
}

describe('build-static 数据包', () => {
  let bundle;

  beforeAll(() => {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-static.mjs'), '--data-only'], {
      cwd: ROOT,
      stdio: 'pipe',
    });
    bundle = readBundle();
  }, 120_000);

  it('产物存在且是合法 JSON', () => {
    expect(existsSync(DATA_JS)).toBe(true);
    expect(bundle).toBeTypeOf('object');
  });

  it('原有字段一个不少（回归保护）', () => {
    for (const key of ['builtAt', 'pipeline', 'evalData', 'quota', 'onlineResumes', 'pdfIndex']) {
      expect(bundle).toHaveProperty(key);
    }
  });

  it('新增 talent 字段是数组', () => {
    expect(Array.isArray(bundle.talent)).toBe(true);
  });

  it('候选人结构完整', () => {
    const candidates = bundle.pipeline.candidates;
    expect(Array.isArray(candidates)).toBe(true);
    expect(candidates.length).toBeGreaterThan(0);
    const first = candidates[0];
    expect(first).toHaveProperty('id');
    expect(first).toHaveProperty('name');
    expect(first).toHaveProperty('job');
    expect(first).toHaveProperty('stage');
  });

  it('pipeline 元信息与统计齐全', () => {
    expect(bundle.pipeline.meta).toHaveProperty('stageMeta');
    expect(Array.isArray(bundle.pipeline.meta.positions)).toBe(true);
    expect(bundle.pipeline.stats).toHaveProperty('total');
    expect(bundle.pipeline.stats.total).toBe(bundle.pipeline.candidates.length);
  });

  it('评估数据是数组', () => {
    expect(Array.isArray(bundle.evalData.candidates)).toBe(true);
  });

  it('在线简历与 PDF 索引是对象/数组', () => {
    expect(bundle.onlineResumes).toBeTypeOf('object');
    expect(Array.isArray(bundle.pdfIndex)).toBe(true);
  });

  it('PDF 索引用相对路径（file:// 可用）', () => {
    for (const item of bundle.pdfIndex.slice(0, 5)) {
      expect(item.url.startsWith('./media/')).toBe(true);
    }
  });

  it('人才档案结构合法（若有）', () => {
    for (const profile of bundle.talent) {
      expect(typeof profile.name).toBe('string');
      expect(profile.name.length).toBeGreaterThan(0);
      expect(Array.isArray(profile.meetings)).toBe(true);
      if (profile.assessment) {
        expect(Array.isArray(profile.assessment.dimensions)).toBe(true);
        const sum = profile.assessment.dimensions.reduce((s, d) => s + d.score, 0);
        // 维度之和必须等于总分（数据自洽）
        expect(profile.assessment.total).toBe(sum);
      }
      if (profile.questions) {
        expect(Array.isArray(profile.questions.items)).toBe(true);
      }
    }
  });

  it('空档案不会被打进数据包', () => {
    for (const profile of bundle.talent) {
      const empty = !profile.assessment && !profile.questions && !profile.meetings.length;
      expect(empty).toBe(false);
    }
  });

  it('builtAt 是合法 ISO 时间', () => {
    expect(Number.isNaN(Date.parse(bundle.builtAt))).toBe(false);
  });

  it('index.html 的 data.js 引用带版本戳（防止浏览器吃旧数据包）', () => {
    const html = readFileSync(join(ROOT, 'desk', 'dist', 'index.html'), 'utf8');
    expect(html).toMatch(/<script src="\.\/data\.js\?v=[a-z0-9]+"><\/script>/);
  });
});
