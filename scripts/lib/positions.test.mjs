import { describe, expect, it } from 'vitest';

import { POSITIONS, posOf, positionList } from './positions.mjs';

describe('POSITIONS', () => {
  it('包含五个岗位且 id 唯一', () => {
    const ids = POSITIONS.map((p) => p.id);
    expect(ids).toEqual(['ai-dev', 'xmt', 'jiangjie', 'ai-course', 'trainer']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('新岗位「培训讲师」在列表里', () => {
    const trainer = POSITIONS.find((p) => p.id === 'trainer');
    expect(trainer?.name).toBe('培训讲师');
    expect(trainer?.short).toBe('培训讲师');
    expect(trainer?.matchFirst).toBe(true);
    expect(trainer?.salary).toBe('6-10K');
  });

  it('新岗位「AI 课程开发专员」在列表里', () => {
    const course = POSITIONS.find((p) => p.id === 'ai-course');
    expect(course?.name).toBe('AI 课程开发专员');
    expect(course?.short).toBe('AI 课程开发');
    expect(course?.matchFirst).toBe(true);
  });

  it('positionList 只输出纯数据，不带正则', () => {
    const list = positionList();
    expect(list).toHaveLength(POSITIONS.length);
    for (const item of list) {
      expect(item).not.toHaveProperty('match');
      expect(item).not.toHaveProperty('matchFirst');
      expect(typeof item.id).toBe('string');
      expect(typeof item.name).toBe('string');
      expect(typeof item.short).toBe('string');
    }
  });

  it('新岗位按简历名补上薪资与城市', () => {
    const course = positionList().find((p) => p.id === 'ai-course');
    expect(course?.salary).toBe('8-10K');
    expect(course?.city).toBe('上海 · 奉贤');
  });
});

describe('posOf', () => {
  it('原有三个岗位的归属不变', () => {
    expect(posOf('ai应用开发工程师')).toBe('ai-dev');
    expect(posOf('AI 应用开发工程师')).toBe('ai-dev');
    expect(posOf('新媒体运营')).toBe('xmt');
    expect(posOf('讲解员')).toBe('jiangjie');
  });

  it('AI 课程开发专员不会被 AI 开发岗的 /ai/ 抢走', () => {
    expect(posOf('AI 课程开发专员')).toBe('ai-course');
    expect(posOf('ai课程开发专员')).toBe('ai-course');
    expect(posOf('AI课程开发')).toBe('ai-course');
  });

  it('课程类岗位名的常见写法都能命中', () => {
    expect(posOf('课程开发专员')).toBe('ai-course');
    expect(posOf('课程设计')).toBe('ai-course');
    expect(posOf('课程研发')).toBe('ai-course');
    expect(posOf('教研专员')).toBe('ai-course');
    expect(posOf('培训课程开发')).toBe('ai-course');
    expect(posOf('AI 课程设计（上海）')).toBe('ai-course');
  });

  it('AI 开发岗名字里带「课程」以外字样时仍归 AI 开发', () => {
    expect(posOf('AI 应用开发工程师（上海 15-18K）')).toBe('ai-dev');
    expect(posOf('全栈工程师')).toBe('ai-dev');
  });

  it('匹配不到时沿用历史兜底归到 AI 开发岗', () => {
    expect(posOf('行政专员')).toBe('ai-dev');
    expect(posOf('')).toBe('ai-dev');
    expect(posOf(undefined)).toBe('ai-dev');
  });

  it('培训讲师岗的常见写法都能命中', () => {
    expect(posOf('培训讲师')).toBe('trainer');
    expect(posOf('培训讲师（上海）')).toBe('trainer');
    expect(posOf('讲师')).toBe('trainer');
    expect(posOf('企业培训师')).toBe('trainer');
    expect(posOf('内训师')).toBe('trainer');
    expect(posOf('培训专员')).toBe('trainer');
  });

  it('带 AI 字样的培训岗仍归培训讲师，不被 AI 开发岗抢走', () => {
    expect(posOf('AI 培训讲师')).toBe('trainer');
    expect(posOf('ai培训师')).toBe('trainer');
  });

  it('培训讲师岗不抢课程开发岗与讲解员', () => {
    expect(posOf('培训课程开发')).toBe('ai-course');
    expect(posOf('AI 课程开发专员')).toBe('ai-course');
    expect(posOf('讲解员')).toBe('jiangjie');
    expect(posOf('展厅讲解')).toBe('jiangjie');
  });

  it('匹配顺序与展示顺序解耦：具体岗位先于 AI 开发岗匹配', () => {
    const order = POSITIONS.filter((p) => p.matchFirst).map((p) => p.id);
    expect(order).toEqual(['ai-course', 'trainer']);
  });
});
