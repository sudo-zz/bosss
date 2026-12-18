import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  collapseSpacedText,
  compileSignals,
  evalExpr,
  extractEducation,
  extractHardFacts,
  matchSignals,
  resolveTier,
  scoreBase,
  scoreDimensions,
  scoreWithRubric,
  spacedRatio,
} from './rubric-scorer.mjs';

const ROOT = join(import.meta.dirname, '..', '..');
const rubric = JSON.parse(readFileSync(join(ROOT, 'dashboard', 'rubric.json'), 'utf8'));
const loadRubric = () => rubric;

describe('evalExpr', () => {
  it('单变量', () => {
    expect(evalExpr('python', { python: true })).toBe(true);
    expect(evalExpr('python', { python: false })).toBe(false);
    expect(evalExpr('python', {})).toBe(false);
  });

  it('与或非', () => {
    expect(evalExpr('python && java', { python: true, java: true })).toBe(true);
    expect(evalExpr('python && java', { python: true, java: false })).toBe(false);
    expect(evalExpr('python || java', { python: false, java: true })).toBe(true);
    expect(evalExpr('!python', { python: false })).toBe(true);
  });

  it('括号优先级', () => {
    expect(evalExpr('python && (frontend || goNode)', { python: true, goNode: true })).toBe(true);
    expect(evalExpr('python && (frontend || goNode)', { python: false, goNode: true })).toBe(false);
  });

  it('三重条件', () => {
    expect(evalExpr('lowCode && !langgraph && !mcp', { lowCode: true })).toBe(true);
    expect(evalExpr('lowCode && !langgraph && !mcp', { lowCode: true, mcp: true })).toBe(false);
  });

  it('空表达式与非法输入返回 false，不抛错', () => {
    expect(evalExpr('', {})).toBe(false);
    expect(evalExpr(undefined, {})).toBe(false);
    expect(evalExpr('(((', {})).toBe(false);
  });
});

describe('compileSignals / matchSignals', () => {
  const compiled = compileSignals(rubric);

  it('全部信号都编译成正则', () => {
    for (const key of Object.keys(rubric.signals)) {
      expect(compiled[key]).toBeInstanceOf(RegExp);
    }
  });

  it('大小写不敏感匹配', () => {
    const hits = matchSignals('熟悉 LangGraph 与 FastAPI', compiled);
    expect(hits.langgraph).toBe(true);
    expect(hits.python).toBe(true);
    expect(hits.java).toBe(false);
  });

  it('词边界生效（go 不误伤 google）', () => {
    expect(matchSignals('google 搜索', compiled).goNode).toBe(false);
    expect(matchSignals('Golang 后端', compiled).goNode).toBe(true);
  });
});

describe('scoreDimensions', () => {
  const compiled = compileSignals(rubric);

  it('互斥组只取第一个命中', () => {
    const hits = matchSignals('LangGraph 状态机 Agent 智能体 工作流', compiled);
    const { dimensions } = scoreDimensions(rubric, hits);
    // langgraph(14) 优先于 basicAgent(8)，且不低于基础分
    expect(dimensions.agent).toBeGreaterThanOrEqual(14);
  });

  it('累加项叠加但不超过维度满分', () => {
    const rich = 'LangGraph MCP RAG 向量 混合检索 MinerU 多模态 Python Java React PostgreSQL Redis Docker';
    const hits = matchSignals(rich, compiled);
    const { dimensions } = scoreDimensions(rubric, hits);
    expect(dimensions.agent).toBeLessThanOrEqual(35);
    expect(dimensions.stack).toBeLessThanOrEqual(25);
    expect(dimensions.aiTools).toBeLessThanOrEqual(15);
    expect(dimensions.biz).toBeLessThanOrEqual(15);
  });

  it('空白简历各维度为 0', () => {
    const { dimensions } = scoreDimensions(rubric, matchSignals('', compiled));
    for (const v of Object.values(dimensions)) expect(v).toBe(0);
  });

  it('低代码封顶生效并记风险', () => {
    const hits = matchSignals('用 Dify 和 Coze 搭工作流', compiled);
    const { dimensions, risks } = scoreDimensions(rubric, hits);
    expect(dimensions.agent).toBeLessThanOrEqual(12);
    expect(risks.join('')).toContain('低代码');
  });
});

describe('extractHardFacts', () => {
  it('从文本提取学历/年限/城市/薪资', () => {
    const hard = extractHardFacts('本科，3年工作经验，现居上海，期望 15-18K');
    expect(hard.edu).toBe('本科');
    expect(hard.years).toBe(3);
    expect(hard.city).toBe('上海');
    expect(hard.salaryLow).toBe(15);
  });

  it('文本里有明确表述时以文本为准，缺失才回落 facts', () => {
    const fromText = extractHardFacts('本科 3年', { edu: '硕士', city: '杭州' });
    expect(fromText.edu).toBe('本科');

    const fromFacts = extractHardFacts('河南工业大学 人工智能 2020.09-2024.07', {
      edu: '本科',
      city: '上海',
    });
    expect(fromFacts.edu).toBe('本科');
    expect(fromFacts.city).toBe('上海');
  });

  it('多个学历词并存时取最高学历', () => {
    expect(extractHardFacts('本科及以上学历，大专也可').edu).toBe('本科');
  });

  it('空文本不崩', () => {
    const hard = extractHardFacts('');
    expect(hard.years).toBeNull();
    expect(hard.salaryLow).toBeNull();
  });

  it('facts 给的年限文案直接用于展示', () => {
    expect(extractHardFacts('本科，上海', { exp: '3年' }).expText).toBe('3年');
    expect(extractHardFacts('本科，上海', { exp: '应届生' }).expText).toBe('应届生');
    expect(extractHardFacts('本科，3年工作经验').expText).toBe('3年经验');
    expect(extractHardFacts('本科').expText).toBe('');
  });

  it('「N年以内」按 0 年算，不因文案带数字当成整年经验', () => {
    const hard = extractHardFacts('本科，上海', { exp: '1年以内' });
    expect(hard.years).toBe(0);
    expect(hard.expText).toBe('1年以内');
    expect(extractHardFacts('本科，1年以内工作经验').years).toBe(0);
  });
});

describe('extractEducation', () => {
  it('项目名里的「博士」不会把人判成博士', () => {
    const text =
      '为金融、医疗客户交付 4 个垂直智能体（陶博士金融、RDN 手术咨询）。' +
      '教育经历 长沙医学院 ｜ 本科 · 计算机科学与技术';
    expect(extractEducation(text)).toBe('本科');
  });

  it('「学历：X」字段优先', () => {
    expect(extractEducation('学历：硕士，曾参与陶博士项目')).toBe('硕士');
  });

  it('教育经历区块优先于全文其它位置', () => {
    const text = '项目：陶博士金融智能体。教育背景 哈尔滨师范大学 艺术设计 硕士';
    expect(extractEducation(text)).toBe('硕士');
  });

  it('同一段里多个学历词取最高', () => {
    const text = '教育背景 哈尔滨师范大学 硕士；安阳工学院 本科';
    expect(extractEducation(text)).toBe('硕士');
  });

  it('没有上下文线索时退回全文关键词', () => {
    expect(extractEducation('本科及以上学历，大专也可')).toBe('本科');
    expect(extractEducation('')).toBe('');
  });
});

describe('scoreBase', () => {
  it('本科 + 1-4 年 + 上海 + 预算内 → 满分', () => {
    expect(scoreBase(rubric, { edu: '本科', years: 3, city: '上海', salaryLow: 15 })).toBe(10);
  });

  it('非目标城市、年限超配会扣分', () => {
    const s = scoreBase(rubric, { edu: '本科', years: 12, city: '北京', salaryLow: 30 });
    expect(s).toBeLessThanOrEqual(5);
  });

  it('永远在 0 到满分之间', () => {
    for (const hard of [
      { edu: '', years: null, city: '', salaryLow: null },
      { edu: '大专', years: 0, city: '上海', salaryLow: 10 },
      { edu: '博士', years: 2, city: '上海', salaryLow: 12 },
    ]) {
      const s = scoreBase(rubric, hard);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(10);
    }
  });
});

describe('resolveTier', () => {
  it('按阈值分档', () => {
    expect(resolveTier(rubric, 90).key).toBe('S');
    expect(resolveTier(rubric, 80).key).toBe('S');
    expect(resolveTier(rubric, 70).key).toBe('A');
    expect(resolveTier(rubric, 50).key).toBe('B');
    expect(resolveTier(rubric, 10).key).toBe('C');
  });
});

describe('scoreWithRubric', () => {
  const STRONG = `
    本科，3年工作经验，上海，期望 15-18K。
    熟练 Python、FastAPI、Java、Spring Boot、React、TypeScript、PostgreSQL、Redis、Docker。
    用 LangGraph 做可控 Agent 编排，基于 MCP 做工具调用治理，RAG 混合检索 + rerank，评测与幻觉治理。
    日常用 Codex 与 Claude Code 开发，自定义 Skills 封装，pytest 单元测试。
    做过 CRM 权限系统，对接客户需求并独立交付上线。
  `;

  it('强匹配简历拿高分与 S 档', () => {
    const r = scoreWithRubric(rubric, { text: STRONG });
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.tier).toBe('S');
    expect(r.stage).toBe('shortlisted');
  });

  it('维度之和等于总分（口径自洽）', () => {
    const r = scoreWithRubric(rubric, { text: STRONG });
    const sum = Object.values(r.dimensions).reduce((a, b) => a + b, 0);
    // 没有触发扣分/加分修正时应严格相等
    expect(r.score).toBe(sum);
  });

  it('空白简历不崩且分数很低', () => {
    const r = scoreWithRubric(rubric, { text: '' });
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThan(30);
  });

  it('非开发岗被封顶', () => {
    const r = scoreWithRubric(rubric, { text: '产品经理，负责需求与运营，本科，3年，上海' });
    expect(r.score).toBeLessThanOrEqual(rubric.modifiers.nonDevCap);
    expect(r.risks.join('')).toContain('开发技术栈');
  });

  it('实习生被封顶', () => {
    const r = scoreWithRubric(rubric, {
      text: '27年应届，长期实习，每周到岗，Python LangGraph RAG MCP React 本科 上海',
    });
    expect(r.score).toBeLessThanOrEqual(rubric.modifiers.internCap);
  });

  it('非目标城市扣分并记风险', () => {
    const r = scoreWithRubric(rubric, {
      text: STRONG.replace('上海', '').replace('上海', '') + ' 现居北京',
    });
    expect(r.risks.join('')).toContain('非目标城市');
    expect(r.hard.city).toBe('北京');
  });

  it('大专扣分', () => {
    const r = scoreWithRubric(rubric, {
      text: '学历：大专，3年工作经验，上海，期望 15-18K，Python LangGraph RAG MCP',
    });
    expect(r.risks.join('')).toContain('大专');
  });

  it('同一输入结果稳定（可复现）', () => {
    const a = scoreWithRubric(rubric, { text: STRONG });
    const b = scoreWithRubric(rubric, { text: STRONG });
    expect(a).toEqual(b);
  });

  it('返回结构包含看板需要的字段', () => {
    const r = scoreWithRubric(rubric, { text: STRONG });
    for (const key of ['score', 'dimensions', 'tier', 'tierLabel', 'stage', 'highlights', 'risks', 'reason', 'summary']) {
      expect(r).toHaveProperty(key);
    }
  });

  it('维度 key 与看板 DIM_META 对齐', () => {
    const r = scoreWithRubric(rubric, { text: STRONG });
    expect(Object.keys(r.dimensions).sort()).toEqual(['agent', 'aiTools', 'base', 'biz', 'stack']);
  });
});

describe('异常字距排版', () => {
  const spaced = (s) => s.split('').join(' ');

  it('spacedRatio 能区分异常排版与正常文本', () => {
    const body = '负责企业级系统的需求分析与交付落地，参与方案设计。';
    const normal = `熟悉 LangGraph、Function Calling 和 spring boot，${body.repeat(20)}`;
    const abnormal = spaced(`熟悉LangGraph、LangChain，掌握多Agent编排，${body.repeat(20)}`);
    expect(spacedRatio(normal)).toBeLessThan(0.15);
    expect(spacedRatio(abnormal)).toBeGreaterThan(0.15);
  });

  it('短文本不触发（样本不足时不判）', () => {
    expect(spacedRatio('L a n g')).toBe(0);
    expect(spacedRatio('')).toBe(0);
  });

  it('collapseSpacedText 收拢字间空格', () => {
    expect(collapseSpacedText('L a n g G r a p h')).toBe('LangGraph');
    expect(collapseSpacedText('熟 悉 R A G')).toBe('熟悉RAG');
  });

  it('异常排版的简历能正常命中关键词', () => {
    const text = spaced(
      '熟悉 LangGraph、LangChain、MCP、Function Calling、RAG、Milvus、FastAPI、Python、Claude Code、Codex。' +
        '负责智能客服 Agent 的设计与落地，参与需求分析与方案设计。'.repeat(10),
    );
    expect(spacedRatio(text)).toBeGreaterThan(0.15);
    const r = scoreWithRubric(rubric, { text });
    expect(r.dimensions.agent).toBeGreaterThan(0);
    expect(r.score).toBeGreaterThan(60);
  });

  it('正常文本的分数不受影响', () => {
    const text =
      '熟悉 LangGraph、LangChain、MCP、Function Calling、RAG、Milvus、FastAPI、Python、Claude Code、Codex。' +
      '负责智能客服 Agent 的设计与落地，参与需求分析与方案设计。'.repeat(10);
    expect(spacedRatio(text)).toBeLessThan(0.15);
    expect(scoreWithRubric(rubric, { text }).score).toBeGreaterThan(60);
  });

  it('带空格的关键词在正常文本里仍能命中', () => {
    const text = '熟练使用 Function Calling 与 spring boot，' + '负责后端服务开发。'.repeat(20);
    expect(spacedRatio(text)).toBeLessThan(0.15);
    expect(scoreWithRubric(rubric, { text }).dimensions.agent).toBeGreaterThan(0);
  });
});

describe('期望薪资超预算（可选开关）', () => {
  const MINI = {
    job: {
      title: '测试岗',
      targetCity: '上海',
      cityAliases: ['上海'],
      expIdealRange: [1, 3],
      salaryTargetMax: 10,
      salarySoftMax: 12,
      salaryWarnMin: 10,
    },
    signals: { course: '课程开发' },
    dimensions: [
      {
        key: 'course',
        maxScore: 90,
        additive: [{ when: 'course', points: 90, highlight: '课程开发经验' }],
      },
    ],
    baseDimension: { key: 'base', maxScore: 10 },
    modifiers: { salaryOverBudgetPenalty: 4 },
    tiers: { S: { min: 80, label: 'S', stage: 'shortlisted' } },
  };

  const TEXT = '本科，2年工作经验，上海，期望薪资 10-12K，课程开发';

  it('期望薪资下限达到预警线时扣分并记风险', () => {
    const r = scoreWithRubric(MINI, { text: TEXT });
    expect(r.hard.salaryLow).toBe(10);
    expect(r.risks.join('')).toContain('预算上限');
    expect(r.score).toBe(90 + 10 - 4);
  });

  it('预算内不扣分', () => {
    const r = scoreWithRubric(MINI, { text: TEXT.replace('10-12K', '8-9K') });
    expect(r.risks.join('')).not.toContain('预算上限');
    expect(r.score).toBe(100);
  });

  it('未配置开关的 rubric 不受影响（AI 岗口径不变）', () => {
    const withoutSwitch = { ...MINI, modifiers: {} };
    const r = scoreWithRubric(withoutSwitch, { text: TEXT });
    expect(r.risks.join('')).not.toContain('预算上限');
    expect(r.score).toBe(100);
  });

  it('AI 岗 rubric 没有该开关，行为不变', () => {
    const r = scoreWithRubric(loadRubric(), {
      text: '本科，3年工作经验，上海，期望 20-25K，Python LangGraph RAG MCP',
    });
    expect(r.risks.join('')).not.toContain('预算上限');
  });
});
