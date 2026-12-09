import { describe, expect, it } from 'vitest';

import { normalizeSource, resolvedFacts, scoreClass, tierBadge } from './format';
import { filterCandidates } from '../store/desk';
import type { Candidate } from '../types';

function make(over: Partial<Candidate> = {}): Candidate {
  return {
    id: over.id ?? 'c1',
    name: over.name ?? '张三',
    job: over.job ?? '讲解员',
    positionId: over.positionId ?? 'jiangjie',
    stage: over.stage ?? 'new',
    inferredStage: '',
    facts: over.facts ?? {},
    ...over,
  } as Candidate;
}

const base = { stage: 'all' as const, quickFilter: 'all' as const, position: 'all', query: '', sort: 'score' as const };

describe('normalizeSource', () => {
  it('识别三类来源与外部来源', () => {
    expect(normalizeSource('recommend')).toBe('recommend');
    expect(normalizeSource('featured')).toBe('featured');
    expect(normalizeSource('message')).toBe('message');
    expect(normalizeSource('external')).toBe('external');
  });

  it('未知来源回落到 message', () => {
    expect(normalizeSource('whatever')).toBe('message');
    expect(normalizeSource(undefined)).toBe('message');
  });
});

describe('scoreClass', () => {
  it('按分段给颜色类名', () => {
    expect(scoreClass(90)).toContain('emerald');
    expect(scoreClass(70)).toContain('indigo');
    expect(scoreClass(60)).toContain('amber');
    expect(scoreClass(40)).toContain('muted');
  });

  it('非数字走 muted', () => {
    expect(scoreClass(undefined)).toContain('muted');
  });
});

describe('tierBadge', () => {
  it('按分数推导档位', () => {
    expect(tierBadge(85)?.label).toBe('S');
    expect(tierBadge(70)?.label).toBe('A');
    expect(tierBadge(60)?.label).toBe('B');
    expect(tierBadge(30)).toBeNull();
  });

  it('显式档位优先', () => {
    expect(tierBadge(30, 'S')?.label).toBe('S');
  });
});

describe('resolvedFacts', () => {
  it('缺字段时返回空对象而不崩', () => {
    expect(() => resolvedFacts(make())).not.toThrow();
  });
});

describe('filterCandidates', () => {
  const list = [
    make({ id: 'a', name: '杜鹏', score: 96, source: 'recommend', stage: 'new', isTop30: true }),
    make({ id: 'b', name: '刘嘉雯', score: 87, source: 'message', stage: 'greeted', askedResumeAt: '2026-11-27' }),
    make({ id: 'c', name: '王宇', score: 80, source: 'external', stage: 'replied', replyInterview: true }),
    make({ id: 'd', name: '李四', score: 40, source: 'recommend', stage: 'new', facts: { city: '北京' } }),
  ];

  it('默认按分数降序返回全部', () => {
    const out = filterCandidates(list, base);
    expect(out).toHaveLength(4);
    expect(out.map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('按来源筛选', () => {
    expect(filterCandidates(list, { ...base, sourceFilter: 'recommend' }).map((c) => c.id)).toEqual(['a', 'd']);
    expect(filterCandidates(list, { ...base, sourceFilter: 'external' }).map((c) => c.id)).toEqual(['c']);
  });

  it('按阶段筛选', () => {
    expect(filterCandidates(list, { ...base, stage: 'greeted' }).map((c) => c.id)).toEqual(['b']);
  });

  it('评分前 30% 快速筛选', () => {
    expect(filterCandidates(list, { ...base, quickFilter: 'top30' }).map((c) => c.id)).toEqual(['a']);
  });

  it('可现场面试快速筛选', () => {
    expect(filterCandidates(list, { ...base, quickFilter: 'can_interview' }).map((c) => c.id)).toEqual(['c']);
  });

  it('未打招呼筛选', () => {
    const out = filterCandidates(list, { ...base, quickFilter: 'not_greeted' });
    expect(out.map((c) => c.id)).not.toContain('b');
  });

  it('关键词搜姓名/岗位/亮点', () => {
    expect(filterCandidates(list, { ...base, query: '杜鹏' }).map((c) => c.id)).toEqual(['a']);
    expect(filterCandidates(list, { ...base, query: '讲解员' })).toHaveLength(4);
  });

  it('关键词大小写不敏感', () => {
    const withEn = [make({ id: 'e', name: 'Alice', summary: 'Agent 开发' })];
    expect(filterCandidates(withEn, { ...base, query: 'agent' }).map((c) => c.id)).toEqual(['e']);
    expect(filterCandidates(withEn, { ...base, query: 'AGENT' }).map((c) => c.id)).toEqual(['e']);
  });

  it('空关键词不过滤', () => {
    expect(filterCandidates(list, { ...base, query: '   ' })).toHaveLength(4);
  });

  it('无匹配时返回空数组', () => {
    expect(filterCandidates(list, { ...base, query: '不存在的名字' })).toEqual([]);
  });

  it('按岗位筛选', () => {
    const other = [make({ id: 'x', positionId: 'other' }), make({ id: 'y', positionId: 'jiangjie' })];
    expect(filterCandidates(other, { ...base, position: 'other' }).map((c) => c.id)).toEqual(['x']);
  });

  it('分数缺失的候选人不会让排序崩掉', () => {
    const mixed = [make({ id: 'n', score: undefined }), make({ id: 's', score: 50 })];
    expect(() => filterCandidates(mixed, base)).not.toThrow();
  });
});
