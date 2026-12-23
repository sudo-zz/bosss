import type { DimensionSpec } from './types.js';

/**
 * 岗位评分维度预设。
 *
 * 与 `web/build.mjs` 的 DIM_META、看板规则打分（scripts/lib/score-presets.mjs）保持同一套 key，
 * 这样「规则初筛分」和「综合评估分」可以直接对照。
 */
export const DIMENSION_PRESETS: Record<string, DimensionSpec[]> = {
  讲解员: [
    { key: 'guide', label: '讲解经验', max: 30 },
    { key: 'express', label: '表达形象', max: 25 },
    { key: 'service', label: '服务接待', max: 15 },
    { key: 'major', label: '专业背景', max: 10 },
    { key: 'stability', label: '经验匹配', max: 10 },
    { key: 'hard', label: '硬性条件', max: 10 },
  ],
  新媒体运营: [
    { key: 'platform', label: '平台运营', max: 30 },
    { key: 'content', label: '内容生产', max: 25 },
    { key: 'ai', label: 'AI 工具', max: 20 },
    { key: 'data', label: '数据复盘', max: 15 },
    { key: 'base', label: '硬性条件', max: 10 },
  ],
  'AI 应用开发工程师': [
    { key: 'agent', label: 'Agent / RAG', max: 35 },
    { key: 'stack', label: '全栈工程', max: 25 },
    { key: 'aiTools', label: 'AI Coding', max: 15 },
    { key: 'biz', label: 'B 端业务', max: 15 },
    { key: 'base', label: '硬性条件', max: 10 },
  ],
  // 维度为初稿，拿到正式 JD 后按要求微调权重
  'AI 课程开发专员': [
    { key: 'course', label: '课程设计开发', max: 30 },
    { key: 'aiApply', label: 'AI 工具应用', max: 20 },
    { key: 'teaching', label: '内容表达与讲授', max: 20 },
    { key: 'delivery', label: '项目落地', max: 20 },
    { key: 'base', label: '硬性条件', max: 10 },
  ],
  // 维度为初稿，拿到正式 JD 后按要求微调权重
  培训讲师: [
    { key: 'trainDeliver', label: '授课与表达', max: 30 },
    { key: 'trainCourse', label: '课程与教材开发', max: 25 },
    { key: 'trainDomain', label: '专业领域沉淀', max: 20 },
    { key: 'trainOps', label: '培训运营与转化', max: 15 },
    { key: 'base', label: '硬性条件', max: 10 },
  ],
}

/** 岗位名做模糊匹配：台账里的岗位可能是「讲解员（行业）」这类写法 */
export function presetForJob(job?: string): DimensionSpec[] {
  const name = String(job || '').trim()
  if (!name) return GENERIC
  for (const [key, dims] of Object.entries(DIMENSION_PRESETS)) {
    if (name.includes(key) || key.includes(name)) return dims
  }
  if (/讲解|导览|展厅|博物馆|导游|研学/.test(name)) return DIMENSION_PRESETS['讲解员']
  if (/新媒体|运营|内容/.test(name)) return DIMENSION_PRESETS['新媒体运营']
  // 必须排在 AI 开发岗之前：课程开发岗名字里带「AI」，否则会被下面的 /ai/ 抢走
  if (/课程开发|课程设计|课程研发|教研|课程专员|培训课程/.test(name)) {
    return DIMENSION_PRESETS['AI 课程开发专员']
  }
  // 同样排在 AI 开发岗之前：「AI 培训讲师」不能被 /ai/ 抢走
  if (/培训讲师|讲师|培训师|内训师|授课|试讲|培训专员|培训主管/.test(name)) {
    return DIMENSION_PRESETS['培训讲师']
  }
  if (/ai|开发|工程|算法/i.test(name)) return DIMENSION_PRESETS['AI 应用开发工程师']
  return GENERIC
}

export const GENERIC: DimensionSpec[] = [
  { key: 'ability', label: '专业能力', max: 30 },
  { key: 'match', label: '经验匹配', max: 25 },
  { key: 'express', label: '表达沟通', max: 20 },
  { key: 'stability', label: '稳定性', max: 15 },
  { key: 'hard', label: '硬性条件', max: 10 },
]

/** 面试维度预设（会议分析用）：不按岗位区分，聚焦可从录音判断的软素质 */
export const INTERVIEW_DIMENSIONS: DimensionSpec[] = [
  { key: 'depth', label: '专业深度', max: 30 },
  { key: 'clarity', label: '表达逻辑', max: 25 },
  { key: 'evidence', label: '经历真实度', max: 20 },
  { key: 'motivation', label: '求职动机', max: 15 },
  { key: 'culture', label: '文化匹配', max: 10 },
]

export const DIMENSION_LABEL: Record<string, string> = Object.fromEntries(
  [
    ...GENERIC,
    ...INTERVIEW_DIMENSIONS,
    ...Object.values(DIMENSION_PRESETS).flat(),
  ].map((d) => [d.key, d.label]),
)

export function labelForDimension(key: string): string {
  return DIMENSION_LABEL[key] || key
}
