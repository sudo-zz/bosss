import { labelForDimension } from './presets.js';
import type {
  Assessment,
  Band,
  DimensionScore,
  DimensionSpec,
  MeetingAnalysis,
  Question,
  QuestionSet,
  TalentProfile,
  TalentSummary,
} from './types.js';

/** 输入校验失败：脚本据此拒绝落库，避免脏数据进档案 */
export class TalentValidationError extends Error {
  field: string
  constructor(field: string, message: string) {
    super(`${field}: ${message}`)
    this.name = 'TalentValidationError'
    this.field = field
  }
}

const BAND_THRESHOLDS: { band: Band; min: number }[] = [
  { band: 'S', min: 90 },
  { band: 'A', min: 80 },
  { band: 'B', min: 70 },
  { band: 'C', min: 60 },
  { band: 'D', min: 0 },
]

export function bandFor(total: number, maxTotal = 100): Band {
  const ratio = maxTotal > 0 ? (total / maxTotal) * 100 : 0
  return BAND_THRESHOLDS.find((t) => ratio >= t.min)?.band ?? 'D'
}

function asText(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim()
}

function asStringList(v: unknown, field: string, limit = 12): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw new TalentValidationError(field, '必须是数组')
  return v
    .map((x) => asText(x))
    .filter(Boolean)
    .slice(0, limit)
}

function toNumber(v: unknown, field: string): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim())
  if (!Number.isFinite(n)) throw new TalentValidationError(field, `不是数字：${String(v)}`)
  return n
}

/**
 * 归一化一个维度得分。
 * - 分数超出 [0, max] 时截断（不报错，避免 Agent 算错一点就整份丢弃）
 * - 缺少 label 时用预设标签补齐
 */
export function normalizeDimension(
  input: Record<string, unknown>,
  spec?: DimensionSpec,
  index = 0,
): DimensionScore {
  const key = asText(input.key) || spec?.key || `dim${index + 1}`
  if (!key) throw new TalentValidationError(`dimensions[${index}].key`, '缺少维度 key')

  // 满分必须明确：既没给 max 又匹配不到预设时直接报错，
  // 否则会静默按 10 分算，导致总分与评级整体失真
  const max =
    input.max === undefined ? spec?.max : toNumber(input.max, `dimensions[${index}].max`);
  if (max === undefined) {
    throw new TalentValidationError(
      `dimensions[${index}].max`,
      `维度「${key}」缺少满分 max，且不在岗位预设里`,
    );
  }
  if (max <= 0) throw new TalentValidationError(`dimensions[${index}].max`, '满分必须大于 0')

  const raw = input.score === undefined ? 0 : toNumber(input.score, `dimensions[${index}].score`)
  const score = Math.min(max, Math.max(0, Math.round(raw)))

  return {
    key,
    label: asText(input.label) || spec?.label || labelForDimension(key),
    max,
    score,
    comment: asText(input.comment) || undefined,
    evidence: asText(input.evidence) || undefined,
  }
}

export function sumScores(dimensions: DimensionScore[]): number {
  return dimensions.reduce((acc, d) => acc + d.score, 0)
}

export function maxTotal(dimensions: DimensionScore[]): number {
  return dimensions.reduce((acc, d) => acc + d.max, 0)
}

export type BuildAssessmentInput = {
  dimensions: Record<string, unknown>[]
  verdict?: string
  strengths?: string[]
  risks?: string[]
  recommendation?: string
  assessor?: string
  basedOn?: string[]
}

const RECOMMENDATIONS = new Set(['strong_yes', 'yes', 'hold', 'no'])

/**
 * 构建一份综合评分。
 * 传入 specs 时会按预设补齐缺失维度（缺分记 0），保证不同人之间维度一致、可横向比较。
 */
export function buildAssessment(
  input: BuildAssessmentInput,
  opts: { specs?: DimensionSpec[]; now?: string } = {},
): Assessment {
  if (!Array.isArray(input?.dimensions) || input.dimensions.length === 0) {
    throw new TalentValidationError('dimensions', '至少需要一个评分维度')
  }

  const specs = opts.specs ?? []
  const byKey = new Map<string, DimensionScore>()
  input.dimensions.forEach((raw, i) => {
    const spec = specs.find((s) => s.key === (raw?.key as string))
    const dim = normalizeDimension(raw || {}, spec, i)
    byKey.set(dim.key, dim)
  })

  // 按预设顺序补齐缺失维度，避免「少给一个维度就悄悄少 10 分」
  const ordered: DimensionScore[] = []
  for (const spec of specs) {
    const hit = byKey.get(spec.key)
    if (hit) {
      ordered.push(hit)
      byKey.delete(spec.key)
    } else {
      ordered.push({ key: spec.key, label: spec.label, max: spec.max, score: 0 })
    }
  }
  // 预设之外的额外维度保留在末尾
  ordered.push(...byKey.values())

  const total = sumScores(ordered)
  const recommendation = asText(input.recommendation)
  if (recommendation && !RECOMMENDATIONS.has(recommendation)) {
    throw new TalentValidationError('recommendation', `未知建议：${recommendation}`)
  }

  return {
    dimensions: ordered,
    total,
    band: bandFor(total, maxTotal(ordered)),
    verdict: asText(input.verdict) || undefined,
    strengths: asStringList(input.strengths, 'strengths'),
    risks: asStringList(input.risks, 'risks'),
    recommendation: (recommendation as Assessment['recommendation']) || undefined,
    assessedAt: opts.now || new Date().toISOString(),
    assessor: asText(input.assessor) || undefined,
    basedOn: asStringList(input.basedOn, 'basedOn'),
  }
}

const DIFFICULTIES = new Set(['easy', 'medium', 'hard'])

export function normalizeQuestion(input: Record<string, unknown>, index = 0): Question {
  const question = asText(input.question)
  if (!question) throw new TalentValidationError(`items[${index}].question`, '题目不能为空')

  const dimension = asText(input.dimension) || 'ability'
  const difficulty = asText(input.difficulty)
  if (difficulty && !DIFFICULTIES.has(difficulty)) {
    throw new TalentValidationError(`items[${index}].difficulty`, `未知难度：${difficulty}`)
  }

  return {
    id: asText(input.id) || `q${index + 1}`,
    dimension,
    dimensionLabel: asText(input.dimensionLabel) || labelForDimension(dimension),
    question,
    intent: asText(input.intent) || undefined,
    goodAnswer: asStringList(input.goodAnswer, `items[${index}].goodAnswer`, 8),
    followUps: asStringList(input.followUps, `items[${index}].followUps`, 5),
    difficulty: (difficulty as Question['difficulty']) || undefined,
    source: asText(input.source) || undefined,
  }
}

export type BuildQuestionsInput = {
  items: Record<string, unknown>[]
  basedOn?: string[]
  suggestedMinutes?: number
}

export function buildQuestionSet(
  input: BuildQuestionsInput,
  opts: { now?: string } = {},
): QuestionSet {
  if (!Array.isArray(input?.items) || input.items.length === 0) {
    throw new TalentValidationError('items', '至少需要一道面试题')
  }
  const items = input.items.map((raw, i) => normalizeQuestion(raw || {}, i))
  // id 去重：重复时补序号，避免 React key 冲突
  const seen = new Map<string, number>()
  for (const item of items) {
    const n = seen.get(item.id) ?? 0
    seen.set(item.id, n + 1)
    if (n > 0) item.id = `${item.id}-${n + 1}`
  }

  const minutes = input.suggestedMinutes === undefined ? undefined : toNumber(input.suggestedMinutes, 'suggestedMinutes')
  return {
    items,
    generatedAt: opts.now || new Date().toISOString(),
    basedOn: asStringList(input.basedOn, 'basedOn'),
    suggestedMinutes: minutes && minutes > 0 ? Math.round(minutes) : undefined,
  }
}

export type BuildMeetingInput = {
  id?: string
  title?: string
  date?: string
  platform?: string
  round?: string
  meetingCode?: string
  summary?: string
  dimensions?: Record<string, unknown>[]
  conclusion?: string
  highlights?: string[]
  risks?: string[]
  nextSteps?: string[]
  transcriptFile?: string
  analyzedAt?: string
}

export function buildMeeting(
  input: BuildMeetingInput,
  opts: { specs?: DimensionSpec[]; now?: string } = {},
): MeetingAnalysis {
  const title = asText(input.title)
  if (!title) throw new TalentValidationError('title', '会议标题不能为空')
  const date = asText(input.date)
  if (!date) throw new TalentValidationError('date', '会议时间不能为空')

  const rawDims = Array.isArray(input.dimensions) ? input.dimensions : []
  if (!rawDims.length) throw new TalentValidationError('dimensions', '至少需要一个评分维度')

  const specs = opts.specs ?? []
  const dimensions = rawDims.map((raw, i) =>
    normalizeDimension(raw || {}, specs.find((s) => s.key === (raw?.key as string)), i),
  )
  const score = sumScores(dimensions)

  return {
    id: asText(input.id) || `m-${date.replace(/[^\d]/g, '').slice(0, 8) || 'unknown'}`,
    title,
    date,
    platform: asText(input.platform) || '腾讯会议',
    round: asText(input.round) || undefined,
    meetingCode: asText(input.meetingCode) || undefined,
    summary: asText(input.summary) || undefined,
    dimensions,
    score,
    band: bandFor(score, maxTotal(dimensions)),
    conclusion: asText(input.conclusion) || undefined,
    highlights: asStringList(input.highlights, 'highlights'),
    risks: asStringList(input.risks, 'risks'),
    nextSteps: asStringList(input.nextSteps, 'nextSteps'),
    transcriptFile: asText(input.transcriptFile) || undefined,
    analyzedAt: opts.now || new Date().toISOString(),
  }
}

export function emptyProfile(name: string, job?: string): TalentProfile {
  return {
    name: asText(name),
    job: asText(job) || undefined,
    meetings: [],
    updatedAt: new Date().toISOString(),
  }
}

export type ProfilePatch = {
  job?: string
  assessment?: Assessment
  questions?: QuestionSet
  /** 追加或替换一场会议分析（同 id 覆盖） */
  meeting?: MeetingAnalysis
}

/** 合并档案：只覆盖 patch 里给出的段落，其余保持不变 */
export function mergeProfile(
  existing: TalentProfile | null | undefined,
  name: string,
  patch: ProfilePatch,
  now?: string,
): TalentProfile {
  const base = existing ?? emptyProfile(name, patch.job)
  const meetings = [...(base.meetings || [])]

  if (patch.meeting) {
    const idx = meetings.findIndex((m) => m.id === patch.meeting!.id)
    if (idx >= 0) meetings[idx] = patch.meeting
    else meetings.push(patch.meeting)
    meetings.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  }

  return {
    name: base.name || name,
    job: patch.job || base.job,
    assessment: patch.assessment ?? base.assessment,
    questions: patch.questions ?? base.questions,
    meetings,
    updatedAt: now || new Date().toISOString(),
  }
}

export function summarizeProfile(profile: TalentProfile): TalentSummary {
  const latest = profile.meetings?.[0]
  return {
    name: profile.name,
    job: profile.job,
    hasAssessment: Boolean(profile.assessment),
    assessmentTotal: profile.assessment?.total,
    assessmentBand: profile.assessment?.band,
    questionCount: profile.questions?.items?.length ?? 0,
    meetingCount: profile.meetings?.length ?? 0,
    latestMeetingScore: latest?.score,
    latestMeetingDate: latest?.date,
    updatedAt: profile.updatedAt,
  }
}

/** 档案是否为空（没有任何实质内容），空档案不应进数据包 */
export function isEmptyProfile(profile: TalentProfile | null | undefined): boolean {
  if (!profile) return true
  return !profile.assessment && !profile.questions && !(profile.meetings?.length)
}
