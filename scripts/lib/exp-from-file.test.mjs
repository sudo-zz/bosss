import { describe, expect, it } from 'vitest';

import { expFromFileName } from './exp-from-file.mjs';

describe('expFromFileName', () => {
  it('解析「N年」', () => {
    expect(expFromFileName('【ai课程开发专员_上海 8-10K】俞yux 3年.pdf')).toEqual({
      years: 3,
      label: '3年',
    });
    expect(expFromFileName('张三 5年.pdf')).toEqual({ years: 5, label: '5年' });
  });

  it('「N年以内」按不足一年算，标签保留原文', () => {
    expect(expFromFileName('【ai课程开发专员_上海 8-10K】雷梦芳 1年以内.pdf')).toEqual({
      years: 0,
      label: '1年以内',
    });
    expect(expFromFileName('叶梓怡 1年以内.pdf')).toEqual({ years: 0, label: '1年以内' });
  });

  it('应届生按 0 年算，不把毕业年份当工龄', () => {
    expect(expFromFileName('【ai课程开发专员_上海 8-10K】徐淼 26年应届生.pdf')).toEqual({
      years: 0,
      label: '应届生',
    });
    expect(expFromFileName('沈林新 27年应届生.pdf')).toEqual({ years: 0, label: '应届生' });
    expect(expFromFileName('王五 应届生.pdf')).toEqual({ years: 0, label: '应届生' });
  });

  it('四位年份不会被截成两位', () => {
    expect(expFromFileName('张三 2026年毕业.pdf')).toBeNull();
  });

  it('文件名里没有年限时返回 null', () => {
    expect(expFromFileName('51job_郑文洁_新媒体运营专员(174278155).pdf')).toBeNull();
    expect(expFromFileName('')).toBeNull();
    expect(expFromFileName(undefined)).toBeNull();
  });

  it('薪资区间里的数字不参与匹配', () => {
    expect(expFromFileName('【ai课程开发专员_上海 8-10K】牛苗 2年.pdf')).toEqual({
      years: 2,
      label: '2年',
    });
  });
});
