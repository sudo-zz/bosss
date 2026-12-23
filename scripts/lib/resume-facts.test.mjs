import { describe, expect, it } from 'vitest';

import { pickSalaryFromText } from './resume-facts.mjs';

describe('pickSalaryFromText', () => {
  it('抽带 K 的期望薪资', () => {
    expect(pickSalaryFromText('期望薪资：8-13K')).toBe('8-13K');
    expect(pickSalaryFromText('期望月薪 15~18K，期望城市上海')).toBe('15~18K');
    expect(pickSalaryFromText('薪资要求：10K')).toBe('10K');
  });

  it('抽带元/月的薪资区间', () => {
    expect(pickSalaryFromText('期望薪资 6000-8000元/月')).toBe('6000-8000元/月');
    expect(pickSalaryFromText('月薪：8000-10000')).toBe('8000-10000');
  });

  it('年份区间不会被当成薪资', () => {
    expect(pickSalaryFromText('2024-2027 长春大学旅游学院 本科')).toBe('');
    expect(pickSalaryFromText('2023.09-2027.06 河北传媒学院')).toBe('');
    expect(pickSalaryFromText('2024-2025 学年奖学金')).toBe('');
  });

  it('没有上下文词时不抽（避免把项目里的数字当成薪资）', () => {
    expect(pickSalaryFromText('团队 10-20K 营收，2024-2025 年')).toBe('');
  });

  it('空文本不崩', () => {
    expect(pickSalaryFromText('')).toBe('');
    expect(pickSalaryFromText(undefined)).toBe('');
  });
});
