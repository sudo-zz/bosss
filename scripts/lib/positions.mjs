/**
 * 岗位定义与「台账岗位名 → 岗位 id」映射。
 *
 * 抽出来单独成模块的原因：
 *   1. 匹配规则必须能被单元测试覆盖——「AI 课程开发专员」这种名字含 "AI"，
 *      会被 AI 开发岗的宽泛正则 /ai/ 抢走，一旦回归就是整批简历归错岗。
 *   2. web/build.mjs 只负责拼数据，不该再藏业务规则。
 *
 * 展示顺序即数组顺序；匹配顺序由 matchFirst 决定（越具体的岗位越先匹配）。
 */

export const POSITIONS = [
  {
    id: 'ai-dev',
    name: 'AI 应用开发工程师',
    short: 'AI 应用开发',
    salary: '15-18K',
    city: '上海 · 奉贤',
    mode: '现场面试',
    match: /ai|应用开发|算法|后端|全栈/i,
  },
  {
    id: 'xmt',
    name: '新媒体运营专员（AI 方向）',
    short: '新媒体运营',
    salary: '7-10K',
    city: '上海 · 奉贤',
    mode: '现场面试',
    match: /新媒体|运营|内容|文案/i,
  },
  {
    id: 'jiangjie',
    name: '讲解员',
    short: '讲解员',
    salary: '7-10K',
    city: '上海 · 奉贤',
    mode: '现场面试',
    match: /讲解|导览|展厅|博物馆|导游|研学|主持|播音/,
  },
  {
    id: 'ai-course',
    name: 'AI 课程开发专员',
    short: 'AI 课程开发',
    // 薪资来自 BOSS 附件简历名（【ai课程开发专员_上海 8-10K】），JD 到手后再校准
    salary: '8-10K',
    city: '上海 · 奉贤',
    mode: '现场面试',
    match: /课程开发|课程设计|课程研发|教研|课程专员|培训课程|ai\s*课程/i,
    // 名字里带「AI」，必须先于 AI 开发岗匹配，否则会被 /ai/ 抢走
    matchFirst: true,
  },
  {
    id: 'trainer',
    name: '培训讲师',
    short: '培训讲师',
    // 薪资来自 BOSS 附件简历名（【培训讲师_上海 6-10K】），JD 到手后再校准
    salary: '6-10K',
    city: '上海 · 奉贤',
    mode: '现场面试',
    // 刻意不写裸「培训」：那会把课程开发岗的「培训课程开发」抢过来
    match: /培训讲师|讲师|培训师|内训师|授课|试讲|培训专员|培训主管/,
    // 具体岗位名先于 AI 开发岗的宽泛 /ai/ 匹配（如「AI 培训讲师」）
    matchFirst: true,
  },
];

/** 台账岗位名 → 岗位 id。匹配不到时沿用历史兜底：归到 AI 开发岗 */
export function posOf(job = '') {
  const text = String(job ?? '');
  const ordered = [
    ...POSITIONS.filter((p) => p.matchFirst),
    ...POSITIONS.filter((p) => !p.matchFirst),
  ];
  for (const p of ordered) {
    if (p.match.test(text)) return p.id;
  }
  return 'ai-dev';
}

/** 写进 pipeline.meta.positions 的纯数据（去掉正则等内部字段） */
export function positionList() {
  return POSITIONS.map(({ id, name, short, salary, city, mode }) => ({
    id,
    name,
    short,
    salary,
    city,
    mode,
  }));
}
