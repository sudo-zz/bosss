import { describe, expect, it } from 'vitest';

import {
  TalentValidationError,
  bandFor,
  buildAssessment,
  buildMeeting,
  buildQuestionSet,
  emptyProfile,
  isEmptyProfile,
  mergeProfile,
  maxTotal,
  normalizeDimension,
  normalizeQuestion,
  summarizeProfile,
  sumScores,
} from './core.js';
import { GENERIC, INTERVIEW_DIMENSIONS, labelForDimension, presetForJob } from './presets.js';

const JIANGJIE = presetForJob('讲解员');

describe('presetForJob', () => {
  it('按岗位名精确命中', () => {
    expect(presetForJob('讲解员').map((d) => d.key)).toContain('guide');
    expect(presetForJob('新媒体运营').map((d) => d.key)).toContain('platform');
    expect(presetForJob('AI 应用开发工程师').map((d) => d.key)).toContain('agent');
  });

  it('模糊匹配带后缀的岗位名', () => {
    expect(presetForJob('讲解员（行业）').map((d) => d.key)).toContain('guide');
    expect(presetForJob('展厅讲解').map((d) => d.key)).toContain('guide');
  });

  it('未知岗位回落到通用维度，且各维度满分合计 100', () => {
    expect(presetForJob('行政专员')).toBe(GENERIC);
    expect(GENERIC.reduce((s, d) => s + d.max, 0)).toBe(100);
    expect(presetForJob('')).toBe(GENERIC);
  });

  it('每个岗位预设的满分合计都是 100', () => {
    for (const job of ['讲解员', '新媒体运营', 'AI 应用开发工程师', 'AI 课程开发专员', '培训讲师']) {
      expect(presetForJob(job).reduce((s, d) => s + d.max, 0)).toBe(100);
    }
    expect(INTERVIEW_DIMENSIONS.reduce((s, d) => s + d.max, 0)).toBe(100);
  });

  it('AI 课程开发专员不会被误判成 AI 开发岗', () => {
    for (const job of ['AI 课程开发专员', 'ai课程开发', '课程设计', '教研专员', '培训课程开发']) {
      const keys = presetForJob(job).map((d) => d.key)
      expect(keys).toContain('course')
      expect(keys).not.toContain('agent')
    }
  });

  it('培训讲师不会被误判成 AI 开发岗或课程开发岗', () => {
    for (const job of ['培训讲师', '讲师', '企业培训师', '内训师', 'AI 培训讲师']) {
      const keys = presetForJob(job).map((d) => d.key)
      expect(keys).toContain('trainDeliver')
      expect(keys).not.toContain('agent')
      expect(keys).not.toContain('course')
    }
    // 课程开发岗不能被培训讲师抢走
    expect(presetForJob('培训课程开发').map((d) => d.key)).toContain('course')
    expect(presetForJob('讲解员').map((d) => d.key)).toContain('guide')
  });
});

describe('bandFor', () => {
  it('按百分比划分档位', () => {
    expect(bandFor(95)).toBe('S');
    expect(bandFor(90)).toBe('S');
    expect(bandFor(89)).toBe('A');
    expect(bandFor(80)).toBe('A');
    expect(bandFor(70)).toBe('B');
    expect(bandFor(60)).toBe('C');
    expect(bandFor(59)).toBe('D');
    expect(bandFor(0)).toBe('D');
  });

  it('满分不是 100 时按比例折算', () => {
    expect(bandFor(18, 20)).toBe('S');
    expect(bandFor(12, 20)).toBe('C');
    expect(bandFor(10, 20)).toBe('D');
  });

  it('满分为 0 时不抛错，落到 D', () => {
    expect(bandFor(5, 0)).toBe('D');
  });
});

describe('normalizeDimension', () => {
  it('分数超出满分时截断到满分', () => {
    const dim = normalizeDimension({ key: 'guide', score: 99, max: 30 });
    expect(dim.score).toBe(30);
  });

  it('负分截断到 0', () => {
    expect(normalizeDimension({ key: 'guide', score: -5, max: 30 }).score).toBe(0);
  });

  it('小数四舍五入', () => {
    expect(normalizeDimension({ key: 'guide', score: 20.6, max: 30 }).score).toBe(21);
  });

  it('字符串数字可接受', () => {
    expect(normalizeDimension({ key: 'guide', score: '18', max: '30' }).score).toBe(18);
  });

  it('非数字抛校验错误并指明字段', () => {
    expect(() => normalizeDimension({ key: 'guide', score: 'abc', max: 30 }, undefined, 2)).toThrow(
      TalentValidationError,
    );
    try {
      normalizeDimension({ key: 'guide', score: 'abc', max: 30 }, undefined, 2);
    } catch (error) {
      expect((error as TalentValidationError).field).toBe('dimensions[2].score');
    }
  });

  it('缺省 max 时用预设，缺省 score 记 0', () => {
    const dim = normalizeDimension({ key: 'guide' }, { key: 'guide', label: '讲解经验', max: 30 });
    expect(dim.max).toBe(30);
    expect(dim.score).toBe(0);
    expect(dim.label).toBe('讲解经验');
  });

  it('max 必须大于 0', () => {
    expect(() => normalizeDimension({ key: 'x', max: 0, score: 1 })).toThrow(TalentValidationError);
  });

  it('既没给 max 又匹配不到预设时报错，而不是静默按 10 分算', () => {
    expect(() => normalizeDimension({ key: 'unknown-dim', score: 5 })).toThrow(TalentValidationError);
    try {
      normalizeDimension({ key: 'unknown-dim', score: 5 }, undefined, 3);
    } catch (error) {
      expect((error as TalentValidationError).message).toContain('缺少满分');
    }
  });

  it('未知 key 的 label 回落到维度词典', () => {
    expect(normalizeDimension({ key: 'express', score: 1, max: 5 }).label).toBe('表达形象');
    expect(normalizeDimension({ key: 'whatever', score: 1, max: 5 }).label).toBe('whatever');
  });
});

describe('sumScores / maxTotal', () => {
  it('空数组为 0', () => {
    expect(sumScores([])).toBe(0);
    expect(maxTotal([])).toBe(0);
  });

  it('正确累加', () => {
    const dims = [
      { key: 'a', label: 'A', max: 30, score: 26 },
      { key: 'b', label: 'B', max: 20, score: 15 },
    ];
    expect(sumScores(dims)).toBe(41);
    expect(maxTotal(dims)).toBe(50);
  });
});

describe('buildAssessment', () => {
  const full = JIANGJIE.map((d) => ({ key: d.key, score: d.max - 2 }));

  it('维度齐全时按预设顺序输出并算总分', () => {
    const a = buildAssessment({ dimensions: full }, { specs: JIANGJIE, now: '2026-12-09T00:00:00Z' });
    expect(a.dimensions.map((d) => d.key)).toEqual(JIANGJIE.map((d) => d.key));
    expect(a.total).toBe(sumScores(a.dimensions));
    expect(a.band).toBe(bandFor(a.total, 100));
    expect(a.assessedAt).toBe('2026-12-09T00:00:00Z');
  });

  it('缺维度时补 0，保证横向可比（不会悄悄少分）', () => {
    const a = buildAssessment({ dimensions: [{ key: 'guide', score: 30 }] }, { specs: JIANGJIE });
    expect(a.dimensions).toHaveLength(JIANGJIE.length);
    expect(a.total).toBe(30);
    expect(a.dimensions.find((d) => d.key === 'express')?.score).toBe(0);
  });

  it('预设之外的额外维度保留在末尾', () => {
    const a = buildAssessment(
      { dimensions: [{ key: 'extra', score: 3, max: 5 }, ...full] },
      { specs: JIANGJIE },
    );
    expect(a.dimensions.at(-1)?.key).toBe('extra');
    expect(a.dimensions).toHaveLength(JIANGJIE.length + 1);
  });

  it('维度顺序不影响总分', () => {
    const reversed = [...full].reverse();
    const a = buildAssessment({ dimensions: reversed }, { specs: JIANGJIE });
    expect(a.total).toBe(sumScores(a.dimensions));
  });

  it('空维度数组被拒绝', () => {
    expect(() => buildAssessment({ dimensions: [] })).toThrow(TalentValidationError);
    // @ts-expect-error 故意传非法类型
    expect(() => buildAssessment({ dimensions: null })).toThrow(TalentValidationError);
  });

  it('未知 recommendation 被拒绝', () => {
    expect(() =>
      buildAssessment({ dimensions: full, recommendation: 'maybe' }, { specs: JIANGJIE }),
    ).toThrow(TalentValidationError);
  });

  it('合法 recommendation 通过', () => {
    const a = buildAssessment({ dimensions: full, recommendation: 'strong_yes' }, { specs: JIANGJIE });
    expect(a.recommendation).toBe('strong_yes');
  });

  it('字符串列表去空白、去空项并截断', () => {
    const a = buildAssessment(
      {
        dimensions: full,
        strengths: ['  讲解经验扎实  ', '', '   ', '播音专业'],
        risks: new Array(20).fill('风险'),
      },
      { specs: JIANGJIE },
    );
    expect(a.strengths).toEqual(['讲解经验扎实', '播音专业']);
    expect(a.risks).toHaveLength(12);
  });

  it('strengths 传非数组时报错', () => {
    expect(() =>
      // @ts-expect-error 故意传非法类型
      buildAssessment({ dimensions: full, strengths: 'x' }, { specs: JIANGJIE }),
    ).toThrow(TalentValidationError);
  });

  it('同 key 重复时后者覆盖前者', () => {
    const a = buildAssessment(
      { dimensions: [{ key: 'guide', score: 10 }, { key: 'guide', score: 20 }] },
      { specs: JIANGJIE },
    );
    expect(a.dimensions.filter((d) => d.key === 'guide')).toHaveLength(1);
    expect(a.dimensions.find((d) => d.key === 'guide')?.score).toBe(20);
  });
});

describe('normalizeQuestion / buildQuestionSet', () => {
  it('题目为空被拒绝', () => {
    expect(() => normalizeQuestion({}, 0)).toThrow(TalentValidationError);
    expect(() => buildQuestionSet({ items: [] })).toThrow(TalentValidationError);
  });

  it('缺 dimension 时回落到 ability 并补中文标签', () => {
    const q = normalizeQuestion({ question: '自我介绍' });
    expect(q.dimension).toBe('ability');
    expect(q.dimensionLabel).toBe('专业能力');
  });

  it('未知难度被拒绝', () => {
    expect(() => normalizeQuestion({ question: 'x', difficulty: 'extreme' })).toThrow(
      TalentValidationError,
    );
  });

  it('id 自动编号，重复时补序号', () => {
    const set = buildQuestionSet({
      items: [{ question: 'a' }, { question: 'b' }, { id: 'q1', question: 'c' }],
    });
    expect(set.items.map((i) => i.id)).toEqual(['q1', 'q2', 'q1-2']);
  });

  it('goodAnswer / followUps 截断到上限', () => {
    const q = normalizeQuestion({
      question: 'x',
      goodAnswer: new Array(20).fill('要点'),
      followUps: new Array(20).fill('追问'),
    });
    expect(q.goodAnswer).toHaveLength(8);
    expect(q.followUps).toHaveLength(5);
  });

  it('建议时长只接受正数', () => {
    expect(buildQuestionSet({ items: [{ question: 'x' }], suggestedMinutes: 45 }).suggestedMinutes).toBe(45);
    expect(buildQuestionSet({ items: [{ question: 'x' }], suggestedMinutes: 0 }).suggestedMinutes).toBeUndefined();
    expect(buildQuestionSet({ items: [{ question: 'x' }] }).suggestedMinutes).toBeUndefined();
  });
});

describe('buildMeeting', () => {
  const dims = INTERVIEW_DIMENSIONS.map((d) => ({ key: d.key, score: d.max - 3 }));

  it('标题与时间必填', () => {
    expect(() => buildMeeting({ date: '2026-11-23', dimensions: dims })).toThrow(TalentValidationError);
    expect(() => buildMeeting({ title: '面试', dimensions: dims })).toThrow(TalentValidationError);
  });

  it('维度必填', () => {
    expect(() => buildMeeting({ title: '面试', date: '2026-11-23', dimensions: [] })).toThrow(
      TalentValidationError,
    );
  });

  it('默认平台为腾讯会议，并按日期生成 id', () => {
    const m = buildMeeting(
      { title: '面试', date: '2026-11-23T18:07:00+08:00', dimensions: dims },
      { specs: INTERVIEW_DIMENSIONS },
    );
    expect(m.platform).toBe('腾讯会议');
    expect(m.id).toBe('m-20261123');
    expect(m.score).toBe(sumScores(m.dimensions));
    expect(m.band).toBe(bandFor(m.score, 100));
  });

  it('显式 id 优先', () => {
    const m = buildMeeting(
      { id: 'custom', title: '面试', date: '2026-11-23', dimensions: dims },
      { specs: INTERVIEW_DIMENSIONS },
    );
    expect(m.id).toBe('custom');
  });

  it('日期全是符号时 id 落到 unknown，不抛错', () => {
    const m = buildMeeting(
      { title: '面试', date: '待补充', dimensions: dims },
      { specs: INTERVIEW_DIMENSIONS },
    );
    expect(m.id).toBe('m-unknown');
  });
});

describe('mergeProfile', () => {
  const assessment = buildAssessment({ dimensions: [{ key: 'guide', score: 20 }] }, { specs: JIANGJIE });
  const meeting = buildMeeting(
    {
      title: '一面',
      date: '2026-11-23',
      dimensions: INTERVIEW_DIMENSIONS.map((d) => ({ key: d.key, score: 2 })),
    },
    { specs: INTERVIEW_DIMENSIONS },
  );

  it('档案不存在时新建', () => {
    const p = mergeProfile(null, '张三', { job: '讲解员' });
    expect(p.name).toBe('张三');
    expect(p.job).toBe('讲解员');
    expect(p.meetings).toEqual([]);
    expect(isEmptyProfile(p)).toBe(true);
  });

  it('只覆盖给出的段落，其余保留', () => {
    const p1 = mergeProfile(null, '张三', { assessment });
    const p2 = mergeProfile(p1, '张三', { job: '讲解员' });
    expect(p2.assessment).toBe(assessment);
    expect(p2.job).toBe('讲解员');
  });

  it('同 id 会议覆盖，异 id 追加', () => {
    const p1 = mergeProfile(null, '张三', { meeting });
    const newer = { ...meeting, score: 99, conclusion: '更新结论' };
    const p2 = mergeProfile(p1, '张三', { meeting: newer });
    expect(p2.meetings).toHaveLength(1);
    expect(p2.meetings[0].score).toBe(99);

    const other = { ...meeting, id: 'm-20261201', date: '2026-12-01' };
    const p3 = mergeProfile(p2, '张三', { meeting: other });
    expect(p3.meetings).toHaveLength(2);
  });

  it('会议按日期倒序', () => {
    const old = { ...meeting, id: 'old', date: '2026-10-01' };
    const p = mergeProfile(mergeProfile(null, '张三', { meeting }), '张三', { meeting: old });
    // 倒序：最新一场排在最前
    expect(p.meetings[0].date).toBe('2026-11-23');
    expect(p.meetings[1].date).toBe('2026-10-01');
  });

  it('空档案判定', () => {
    expect(isEmptyProfile(null)).toBe(true);
    expect(isEmptyProfile(emptyProfile('张三'))).toBe(true);
    expect(isEmptyProfile(mergeProfile(null, '张三', { assessment }))).toBe(false);
  });
});

describe('summarizeProfile', () => {
  it('无内容时计数为 0', () => {
    const s = summarizeProfile(emptyProfile('张三'));
    expect(s.hasAssessment).toBe(false);
    expect(s.questionCount).toBe(0);
    expect(s.meetingCount).toBe(0);
    expect(s.assessmentTotal).toBeUndefined();
  });

  it('取最新一场会议（列表已按日期倒序）', () => {
    const mk = (id: string, date: string, score: number) =>
      buildMeeting({
        id,
        title: '面试',
        date,
        dimensions: [{ key: 'depth', score, max: 30 }],
      });
    let p = mergeProfile(null, '张三', { meeting: mk('a', '2026-10-01', 10) });
    p = mergeProfile(p, '张三', { meeting: mk('b', '2026-12-01', 20) });
    const s = summarizeProfile(p);
    expect(s.meetingCount).toBe(2);
    expect(s.latestMeetingDate).toBe('2026-12-01');
    expect(s.latestMeetingScore).toBe(20);
  });
});

describe('labelForDimension', () => {
  it('已知 key 返回中文标签，未知 key 原样返回', () => {
    expect(labelForDimension('guide')).toBe('讲解经验');
    expect(labelForDimension('depth')).toBe('专业深度');
    expect(labelForDimension('unknown-key')).toBe('unknown-key');
  });
});
