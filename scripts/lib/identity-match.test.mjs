import { describe, expect, it } from 'vitest';

import {
  disambigNote,
  extractEmails,
  extractPhones,
  isSamePerson,
  judgeIdentity,
  normalizeText,
  textSimilarity,
} from './identity-match.mjs';

describe('extractPhones', () => {
  it('抽取连续手机号', () => {
    expect(extractPhones('联系方式：18567007635（微信同号）')).toEqual(['18567007635']);
  });

  it('兼容空格与短横线分隔', () => {
    expect(extractPhones('电话 199 5239 6580')).toEqual(['19952396580']);
    expect(extractPhones('TEL 173-6295-2117')).toEqual(['17362952117']);
  });

  it('兼容 OCR 逐字拉开', () => {
    expect(extractPhones('电 话 1 7 6 6 0 1 0 5 0 3 6')).toEqual(['17660105036']);
  });

  it('去重且不误伤非手机号数字', () => {
    expect(extractPhones('18567007635 / 18567007635 / 2026.10-2026.11')).toEqual(['18567007635']);
    expect(extractPhones('订单号 12345678901')).toEqual([]);
  });
});

describe('extractEmails', () => {
  it('抽取邮箱并转小写', () => {
    expect(extractEmails('邮箱 Z1395177243@163.com')).toEqual(['z1395177243@163.com']);
  });

  it('要求顶级域名，忽略残缺片段', () => {
    expect(extractEmails('recall@k 以及 a@b.com')).toEqual(['a@b.com']);
  });
});

describe('textSimilarity', () => {
  it('同一份文本相似度为 1', () => {
    expect(textSimilarity('LangGraph 多 Agent 编排', 'LangGraph 多 Agent 编排')).toBe(1);
  });

  it('空白差异不影响相似度', () => {
    expect(textSimilarity('周 峻 辉 / AI', '周峻辉/AI')).toBe(1);
  });

  it('内容完全不同的两份简历相似度很低', () => {
    const sim = textSimilarity(
      '熟练使用 LangGraph 与 LangChain，负责 RAG 检索与 Milvus 向量库建设',
      'Java 开发工程师，熟悉 SpringBoot、MySQL 索引优化与事务隔离级别',
    );
    expect(sim).toBeLessThan(0.2);
  });

  it('空文本相似度为 0', () => {
    expect(textSimilarity('', 'abc')).toBe(0);
  });
});

describe('judgeIdentity', () => {
  it('手机号相同即同一人，即使正文改版很多', () => {
    const oldText = '张嘉义 26岁 电话 17319751132 负责 Python AI 服务研发';
    const newText = '张嘉义 AI Engineer 电话 17319751132 核心标签 RAG/GraphRAG';
    const r = judgeIdentity(newText, oldText);
    expect(r.same).toBe(true);
    expect(r.reason).toBe('phone');
  });

  it('手机号互不相交即不同人，即使姓名与岗位相同', () => {
    const oldText = '张嘉义 电话 17319751132 邮箱 17319751132@163.com';
    const newText = '张嘉义 电话 17660105036 邮箱 17660105036@163.com';
    const r = judgeIdentity(newText, oldText);
    expect(r.same).toBe(false);
    expect(r.reason).toBe('phone');
  });

  it('一边缺手机号时退到邮箱判定', () => {
    const r = judgeIdentity('邮箱 a@163.com 电话 13800000000', '邮箱 b@163.com');
    expect(r.same).toBe(false);
    expect(r.reason).toBe('email');
  });

  it('邮箱命中即同一人', () => {
    const r = judgeIdentity('邮箱 Z139@163.com', '邮箱 z139@163.com 电话 18500001111');
    expect(r.same).toBe(true);
    expect(r.reason).toBe('email');
  });

  it('都没有联系方式时用正文相似度：改版简历仍判同一人', () => {
    const base =
      '杭州枣橙蕉科技有限公司 AI智能体工程师 2022.10-2026.12 多 Agent 编排与 LangGraph 状态机，' +
      '熟练使用 StateGraph、子图嵌套、条件边与 Checkpoint 搭建多 Agent 工作流';
    const revised = base.replace('求职意向：全栈工程师', '求职意向：Java');
    const r = judgeIdentity(`${revised} 求职意向：Java`, `${base} 求职意向：全栈工程师`);
    expect(r.same).toBe(true);
    expect(r.reason).toBe('similarity');
    expect(r.similarity).toBeGreaterThan(0.6);
  });

  it('都没有联系方式且正文几乎完全不同：判为不同人', () => {
    const r = judgeIdentity(
      '熟练使用 LangGraph 与 LangChain，负责 RAG 检索与 Milvus 向量库建设，微调 LLaMA-Factory',
      'Java 开发工程师，熟悉 SpringBoot、MySQL 索引优化与事务隔离级别，实习经历北京神州智汇',
    );
    expect(r.same).toBe(false);
    expect(r.reason).toBe('similarity');
  });

  it('一边完全没有正文时保守当作同一人', () => {
    const r = judgeIdentity('只有姓名的一页扫描件', '');
    expect(r.same).toBe(true);
    expect(r.reason).toBe('empty');
  });

  it('阈值可配置', () => {
    const a = 'LangGraph Agent RAG Milvus';
    const b = 'LangGraph Agent RAG Milvus 向量库';
    expect(judgeIdentity(a, b, { threshold: 0.99 }).same).toBe(false);
    expect(judgeIdentity(a, b, { threshold: 0.5 }).same).toBe(true);
  });
});

describe('isSamePerson', () => {
  it('是 judgeIdentity 的布尔简写', () => {
    expect(isSamePerson('电话 13800000000', '电话 13800000000')).toBe(true);
    expect(isSamePerson('电话 13800000000', '电话 13900000000')).toBe(false);
  });
});

describe('disambigNote', () => {
  it('有手机号时给出尾号', () => {
    expect(disambigNote('电话 17660105036', 2)).toBe('（同名第2人·尾号5036）');
  });

  it('没有手机号时只给序号', () => {
    expect(disambigNote('无联系方式', 3)).toBe('（同名第3人）');
  });
});

describe('normalizeText', () => {
  it('去掉空白与大小写差异', () => {
    expect(normalizeText(' A b\u3000C ')).toBe('abc');
  });
});
