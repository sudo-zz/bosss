import { describe, expect, it } from 'vitest';

import { isAnonymousName, nameFromFile, surnameOf } from './name-from-file.mjs';

describe('nameFromFile', () => {
  it('解析带【岗位_城市 薪资】前缀的 BOSS 附件简历名', () => {
    expect(nameFromFile('【ai应用开发工程师_上海 10-14K】包钰涵 5年.pdf')).toBe('包钰涵');
    expect(nameFromFile('【ai应用开发工程师_上海 15-18K】尉皓嘉 4年.pdf')).toBe('尉皓嘉');
  });

  it('去掉尾部年限与应届描述', () => {
    expect(nameFromFile('朱振阳 26年应届生.pdf')).toBe('朱振阳');
    expect(nameFromFile('顾嘉楠 1年以内.pdf')).toBe('顾嘉楠');
    expect(nameFromFile('王率康 25年应届生.pdf')).toBe('王率康');
    expect(nameFromFile('边朝阳 1年.pdf')).toBe('边朝阳');
  });

  it('去掉重复下载的 (1) (2) 后缀', () => {
    expect(nameFromFile('【ai应用开发工程师_上海 10-14K】朱振阳 26年应届生 (1).pdf')).toBe('朱振阳');
    expect(nameFromFile('【ai应用开发工程师_上海 10-14K】张松松 4年 (2).pdf')).toBe('张松松');
  });

  it('兼容 51job 命名', () => {
    expect(nameFromFile('51job_郑文洁_新媒体运营专员ai方向(174278155).pdf')).toBe('郑文洁');
    expect(nameFromFile('51job_王俐琳_新媒体运营.pdf')).toBe('王俐琳');
  });

  it('兼容「姓名_岗位」命名', () => {
    expect(nameFromFile('王俐琳_新媒体运营.pdf')).toBe('王俐琳');
    expect(nameFromFile('丁蒋茹萍.pdf')).toBe('丁蒋茹萍');
  });

  it('不会把岗位名/城市当姓名', () => {
    expect(nameFromFile('讲解员.pdf')).toBe('');
    expect(nameFromFile('上海_运营.pdf')).toBe('');
    expect(nameFromFile('【讲解员_上海 7-10K】.pdf')).toBe('');
  });

  it('两字姓名可识别', () => {
    expect(nameFromFile('刘昊 3年.pdf')).toBe('刘昊');
    expect(nameFromFile('武泽 5年.pdf')).toBe('武泽');
    expect(nameFromFile('苗昊 5年.pdf')).toBe('苗昊');
  });

  it('无中文时返回空串而不是乱码', () => {
    expect(nameFromFile('resume_2026.pdf')).toBe('');
    expect(nameFromFile('12345.pdf')).toBe('');
  });

  it('无扩展名也能解析', () => {
    expect(nameFromFile('包钰涵 5年')).toBe('包钰涵');
  });

  it('带路径时只取文件名', () => {
    expect(nameFromFile('/Users/hs/Downloads/【ai应用开发工程师_上海 10-14K】包钰涵 5年.pdf')).toBe('包钰涵');
  });

  it('年份不会被当成姓名', () => {
    expect(nameFromFile('2026_简历.pdf')).toBe('');
  });
});

describe('isAnonymousName', () => {
  it('识别 BOSS 上隐藏真名的匿名形式', () => {
    expect(isAnonymousName('王先生')).toBe(true);
    expect(isAnonymousName('李女士')).toBe(true);
    expect(isAnonymousName('欧阳先生')).toBe(true);
    expect(isAnonymousName('张同学')).toBe(true);
  });

  it('真名不算匿名', () => {
    expect(isAnonymousName('王泓智')).toBe(false);
    expect(isAnonymousName('林子洲')).toBe(false);
    expect(isAnonymousName('刘彬')).toBe(false);
  });

  it('空值与非法输入返回 false', () => {
    expect(isAnonymousName('')).toBe(false);
    expect(isAnonymousName(undefined)).toBe(false);
    expect(isAnonymousName(null)).toBe(false);
    expect(isAnonymousName('先生')).toBe(false);
  });

  it('名字里带「先生」但不是后缀的不算匿名', () => {
    expect(isAnonymousName('先生明')).toBe(false);
  });
});

describe('surnameOf', () => {
  it('取出匿名名里的姓氏', () => {
    expect(surnameOf('王先生')).toBe('王');
    expect(surnameOf('欧阳先生')).toBe('欧阳');
  });

  it('真名返回空串', () => {
    expect(surnameOf('王泓智')).toBe('');
    expect(surnameOf('')).toBe('');
  });
});
