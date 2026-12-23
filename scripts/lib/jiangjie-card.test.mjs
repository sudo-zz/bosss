import { describe, expect, it } from 'vitest';

import { buildJiangjieCard, compactWork, splitSections, stageForScore, summarizeCard } from './jiangjie-card.mjs';
import { scoreJiangjie } from './score-presets.mjs';

const RESUME = `薛橙 女 | 25岁 | 籍贯：西安
求职信息
工作时长：3年
求职意向：行政前台
期望薪资：8-13K
期望城市：上海
教育背景
西安明德理工学院 本科 播音与主持艺术
个人优势
播音与主持艺术专业，普通话二级甲等，有展厅讲解与接待经验。
工作经历
2024.06-2026.02 某文化传播有限公司 讲解员
负责展厅讲解、团队接待与活动主持，累计接待 300+ 批次。
校园经历
2022.09-2023.06 校广播站 播音员
负责校园广播与活动主持。`;

describe('splitSections', () => {
  it('按区块标题切分，标题后同行内容归入该区块', () => {
    const sections = splitSections(RESUME);
    const titles = sections.map((s) => s.title);
    expect(titles).toContain('工作经历');
    expect(titles).toContain('个人优势');
    const work = sections.find((s) => s.title === '工作经历');
    expect(work?.body).toContain('讲解员');
  });

  it('没有标题时整体作为无标题区块', () => {
    const sections = splitSections('张三\n做过讲解与接待');
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBe('');
  });

  it('空文本不崩', () => {
    expect(splitSections('')).toEqual([]);
  });
});

describe('buildJiangjieCard', () => {
  it('从正文与文件名拼出硬条件', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '【讲解员_上海 7-10K】桃桃芝士 2年.pdf' });
    expect(card.baseInfo).toContain('25岁');
    expect(card.baseInfo).toContain('2年');
    expect(card.baseInfo).toContain('本科');
    expect(card.salary).toBe('8-13K');
    expect(card.expect).toBe('行政前台');
  });

  it('经历与优势分区抽取，讲解经历落在 experience', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '桃桃芝士 2年.pdf' });
    expect(card.experience).toContain('展厅讲解');
    expect(card.advantage).toContain('普通话二级甲等');
    expect(card.experience).not.toContain('普通话二级甲等');
  });

  it('应届生按应届处理', () => {
    const card = buildJiangjieCard({
      text: '张佳依 女 | 21岁\n求职意向：讲解员\n教育背景 河北传媒学院 表演 本科',
      file: '【讲解员_上海 7-10K】张佳依 27年应届生.pdf',
    });
    expect(card.baseInfo).toContain('应届生');
  });

  it('文件名没有年限时退回正文「工作时长」', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '薛橙.pdf' });
    expect(card.baseInfo).toContain('3年');
  });

  it('识别不到任何区块时退回全文', () => {
    const card = buildJiangjieCard({ text: '做过展厅讲解与接待', file: '某人.pdf' });
    expect(card.experience).toContain('展厅讲解');
  });

  it('外部简历不记「不可打招呼」的假风险', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '桃桃芝士 2年.pdf' });
    expect(card.canGreet).toBe(true);
    const scored = scoreJiangjie(card);
    expect(scored.risks.join('')).not.toContain('打招呼');
  });

  it('打分管线跑通且维度之和等于总分', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '桃桃芝士 2年.pdf' });
    const scored = scoreJiangjie(card);
    const sum = Object.values(scored.dimensions).reduce((a, b) => a + b, 0);
    expect(scored.score).toBe(sum);
    expect(scored.score).toBeGreaterThan(0);
  });
});

describe('stageForScore', () => {
  it('与其它岗位规则评分同一套分数线', () => {
    expect(stageForScore(80)).toBe('shortlisted');
    expect(stageForScore(66)).toBe('shortlisted');
    expect(stageForScore(60)).toBe('screened');
    expect(stageForScore(48)).toBe('screened');
    expect(stageForScore(47)).toBe('new');
  });
});

describe('compactWork / summarizeCard', () => {
  it('取带日期行的「公司 岗位」，压成一行', () => {
    const exp = '2024.06-2026.02 某文化传播有限公司 讲解员\n负责展厅讲解与接待。\n2022.09-2023.06 校广播站 播音员';
    expect(compactWork(exp)).toBe('某文化传播有限公司 讲解员');
  });

  it('日期单独成行时取下一行', () => {
    const exp = '2025.9-2026.6\n上海南栖剧院管理有限公司 艺术教育实习生';
    expect(compactWork(exp)).toBe('上海南栖剧院管理有限公司 艺术教育实习生');
  });

  it('没有日期或不像机构时宁可返回空串', () => {
    expect(compactWork('负责展厅讲解、团队接待与活动主持，累计接待三百余批次来访团队')).toBe('');
    expect(compactWork('2024.06-2026.02 学历：本科')).toBe('');
    expect(compactWork('2024.06-2026.02 24')).toBe('');
  });

  it('摘要是一行且不超过 90 字', () => {
    const card = buildJiangjieCard({ text: RESUME, file: '桃桃芝士 2年.pdf' });
    const scored = scoreJiangjie(card);
    const summary = summarizeCard(card, scored);
    expect(summary).not.toContain('\n');
    expect(summary.length).toBeLessThanOrEqual(90);
    expect(summary).toContain('25岁');
    expect(summary).toContain('本科');
    expect(summary).toContain('2年经验');
  });

  it('应届生摘要写「应届」', () => {
    const card = buildJiangjieCard({
      text: '张佳依 女 | 21岁\n教育背景 河北传媒学院 表演 本科',
      file: '张佳依 27年应届生.pdf',
    });
    expect(summarizeCard(card, { highlights: [] })).toContain('应届');
  });
});
