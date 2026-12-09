import { describe, expect, it } from 'vitest';

import { PRESETS, scoreJiangjie } from './score-presets.mjs';

const MAX = { guide: 30, express: 25, service: 15, major: 10, stability: 10, base: 10 };

const strong = {
  name: '王一',
  baseInfo: '23岁 / 2年 / 本科 / 离职-随时到岗',
  expect: '上海 讲解员',
  salary: '7-10K',
  experience: '2024.03 至今；保智企业管理（广东） 讲解员',
  advantage: '播音与主持艺术专业，普通话一级乙等，负责展厅讲解与接待来访嘉宾',
  highlights: ['播音主持专业', '展厅讲解'],
  canGreet: true,
  hasHistoryChat: false,
};

const weak = {
  name: '李二',
  baseInfo: '40岁 / 12年 / 高中 / 在职-暂不考虑',
  expect: '郑州 销售经理',
  salary: '20-30K',
  experience: '2010.01 至今；某某商贸 销售经理',
  advantage: '做过销售',
  highlights: [],
  canGreet: false,
  hasHistoryChat: false,
};

describe('PRESETS', () => {
  it('暴露讲解员预设', () => {
    expect(typeof PRESETS.jiangjie).toBe('function');
    expect(PRESETS.jiangjie).toBe(scoreJiangjie);
  });
});

describe('scoreJiangjie', () => {
  it('维度齐全且不超满分', () => {
    const r = scoreJiangjie(strong);
    expect(Object.keys(r.dimensions).sort()).toEqual(Object.keys(MAX).sort());
    for (const [key, max] of Object.entries(MAX)) {
      expect(r.dimensions[key]).toBeGreaterThanOrEqual(0);
      expect(r.dimensions[key]).toBeLessThanOrEqual(max);
    }
  });

  it('总分等于各维度之和，且落在 0-100', () => {
    for (const c of [strong, weak]) {
      const r = scoreJiangjie(c);
      const sum = Object.values(r.dimensions).reduce((a, b) => a + b, 0);
      expect(r.score).toBe(sum);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
    }
  });

  it('对口候选人分数明显高于不对口候选人', () => {
    expect(scoreJiangjie(strong).score).toBeGreaterThan(scoreJiangjie(weak).score + 20);
  });

  it('提取基础事实', () => {
    const r = scoreJiangjie(strong);
    expect(r.facts.age).toBe('23岁');
    expect(r.facts.edu).toBe('本科');
    expect(r.facts.exp).toBe('2年');
    expect(r.facts.city).toBe('上海');
    expect(r.facts.latestWork).toContain('讲解员');
  });

  it('不对口时给出风险提示', () => {
    const r = scoreJiangjie(weak);
    expect(r.risks.length).toBeGreaterThan(0);
    expect(r.risks.join('')).toMatch(/求职意向|学历|薪资|经验/);
  });

  it('风险列表最多 3 条', () => {
    expect(scoreJiangjie(weak).risks.length).toBeLessThanOrEqual(3);
  });

  it('空对象不崩，且分数仍在合法区间', () => {
    const r = scoreJiangjie({});
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    expect(typeof r.summary).toBe('string');
    expect(typeof r.reason).toBe('string');
  });

  it('字段缺失/为 null 时不崩', () => {
    expect(() =>
      scoreJiangjie({ name: 'x', baseInfo: null, expect: null, salary: null, experience: null, advantage: null }),
    ).not.toThrow();
  });

  it('应届生被识别为应届', () => {
    const r = scoreJiangjie({ ...strong, baseInfo: '21岁 / 27年应届生 / 本科' });
    expect(r.facts.exp).toBe('应届');
    expect(r.summary).toContain('应届');
  });

  it('不可打招呼会被记为风险', () => {
    const r = scoreJiangjie({ ...strong, canGreet: false, hasHistoryChat: false });
    expect(r.risks.join('')).toContain('不可直接打招呼');
  });

  it('同一输入结果稳定（可复现）', () => {
    expect(scoreJiangjie(strong)).toEqual(scoreJiangjie(strong));
  });
});
