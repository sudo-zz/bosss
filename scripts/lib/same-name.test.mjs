import { describe, expect, it } from 'vitest';

import { archiveBaseFromId, resolveSameName } from './same-name.mjs';

const JOB = 'ai应用开发工程师';
const personA = '张嘉义 26岁 电话 17319751132 邮箱 17319751132@163.com Python AI 服务研发';
const personB = '张嘉义 AI Engineer 电话 17660105036 邮箱 17660105036@163.com RAG/GraphRAG';

const reader = (map) => async (c) => map[c.id] ?? '';

describe('archiveBaseFromId', () => {
  it('无后缀 key 用原名', () => {
    expect(archiveBaseFromId(`name:张嘉义::${JOB}`, '张嘉义')).toBe('张嘉义');
  });

  it('#N 后缀 key 用带后缀的归档名', () => {
    expect(archiveBaseFromId(`name:张嘉义::${JOB}#2`, '张嘉义')).toBe('张嘉义#2');
    expect(archiveBaseFromId(`name:张嘉义::${JOB}#10`, '张嘉义')).toBe('张嘉义#10');
  });

  it('geek key 用原名', () => {
    expect(archiveBaseFromId('geek:abc123', '张嘉义')).toBe('张嘉义');
  });
});

describe('resolveSameName', () => {
  it('台账里没有同名记录：直接用无后缀 key', async () => {
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: personA,
      sameName: [],
      readArchivedText: reader({}),
    });
    expect(r.explicitId).toBe(`name:张嘉义::${JOB}`);
    expect(r.archiveBase).toBe('张嘉义');
    expect(r.target).toBeNull();
    expect(r.disambig).toBe('');
  });

  it('同名不同岗位：按岗位并存，不覆盖另一岗位', async () => {
    const r = await resolveSameName({
      name: '刘昊',
      job: JOB,
      text: personA,
      sameName: [{ id: 'name:刘昊::新媒体运营', name: '刘昊', job: '新媒体运营' }],
      readArchivedText: reader({}),
    });
    expect(r.explicitId).toBe(`name:刘昊::${JOB}`);
    expect(r.conflictJob).toBe('新媒体运营');
    expect(r.target).toBeNull();
  });

  it('同名同岗位且是同一人（手机号一致）：更新原记录', async () => {
    const existing = { id: `name:张嘉义::${JOB}`, name: '张嘉义', job: JOB };
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: `${personA} 新增一段经历`,
      sameName: [existing],
      readArchivedText: reader({ [existing.id]: personA }),
    });
    expect(r.target).toBe(existing);
    expect(r.explicitId).toBe(existing.id);
    expect(r.archiveBase).toBe('张嘉义');
    expect(r.reason).toContain('手机号');
  });

  it('同名同岗位但不是同一人：并存 #2 并给出区分标记', async () => {
    const existing = { id: `name:张嘉义::${JOB}`, name: '张嘉义', job: JOB };
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: personB,
      sameName: [existing],
      readArchivedText: reader({ [existing.id]: personA }),
    });
    expect(r.target).toBeNull();
    expect(r.explicitId).toBe(`name:张嘉义::${JOB}#2`);
    expect(r.archiveBase).toBe('张嘉义#2');
    expect(r.disambig).toBe('（同名第2人·尾号5036）');
  });

  it('已有两位同名不同人：第三位落到 #3', async () => {
    const first = { id: `name:张嘉义::${JOB}`, name: '张嘉义', job: JOB };
    const second = { id: `name:张嘉义::${JOB}#2`, name: '张嘉义', job: JOB };
    const personC = '张嘉义 电话 13900001111 邮箱 c@163.com 智能体平台';
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: personC,
      sameName: [first, second],
      readArchivedText: reader({ [first.id]: personA, [second.id]: personB }),
    });
    expect(r.explicitId).toBe(`name:张嘉义::${JOB}#3`);
    expect(r.archiveBase).toBe('张嘉义#3');
    expect(r.disambig).toBe('（同名第3人·尾号1111）');
  });

  it('命中带后缀的记录时沿用它的归档名，不新开记录', async () => {
    const first = { id: `name:张嘉义::${JOB}`, name: '张嘉义', job: JOB };
    const second = { id: `name:张嘉义::${JOB}#2`, name: '张嘉义', job: JOB };
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: `${personB} 改版`,
      sameName: [first, second],
      readArchivedText: reader({ [first.id]: personA, [second.id]: personB }),
    });
    expect(r.target).toBe(second);
    expect(r.explicitId).toBe(second.id);
    expect(r.archiveBase).toBe('张嘉义#2');
  });

  it('旧简历读不到正文时保守当作同一人，避免拆成两条', async () => {
    const existing = { id: `name:张嘉义::${JOB}`, name: '张嘉义', job: JOB };
    const r = await resolveSameName({
      name: '张嘉义',
      job: JOB,
      text: personB,
      sameName: [existing],
      readArchivedText: reader({}),
    });
    expect(r.target).toBe(existing);
    expect(r.reason).toBe('无法核实旧简历');
    expect(r.explicitId).toBe(existing.id);
  });

  it('正文高度相似的改版简历按同一人更新', async () => {
    const existing = { id: `name:王永胜::${JOB}`, name: '王永胜', job: JOB };
    const base =
      '杭州枣橙蕉科技有限公司 AI智能体工程师 2022.10-2026.12 多 Agent 编排与 LangGraph 状态机，' +
      '熟练使用 StateGraph、子图嵌套、条件边与 Checkpoint 搭建多 Agent 工作流';
    const r = await resolveSameName({
      name: '王永胜',
      job: JOB,
      text: `${base} 求职意向：Java`,
      sameName: [existing],
      readArchivedText: reader({ [existing.id]: `${base} 求职意向：全栈工程师` }),
    });
    expect(r.target).toBe(existing);
    expect(r.reason).toContain('相似度');
  });
});
