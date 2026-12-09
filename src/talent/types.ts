/**
 * 人才档案（综合评分 / 面试题 / 会议分析）的数据类型。
 *
 * 三个功能共用一份档案：`~/.boss-cli/talent/<姓名>.json`。
 * 全部字段都可为空，页面与脚本都要能容忍「只有其中一段」的情况。
 */

/** 单个评分维度：满分 + 得分 + 依据 */
export type DimensionScore = {
  key: string
  label: string
  max: number
  score: number
  /** 为什么给这个分（简历/逐字稿里的具体依据） */
  comment?: string
  /** 证据原文片段 */
  evidence?: string
}

/** 维度规格（预设） */
export type DimensionSpec = { key: string; label: string; max: number }

export type Band = 'S' | 'A' | 'B' | 'C' | 'D'

/** 综合多角度评分 */
export type Assessment = {
  dimensions: DimensionScore[]
  /** 维度得分之和（0-100） */
  total: number
  band: Band
  /** 一句话结论 */
  verdict?: string
  strengths?: string[]
  risks?: string[]
  /** 建议动作：约面 / 复核 / 淘汰 */
  recommendation?: 'strong_yes' | 'yes' | 'hold' | 'no'
  assessedAt: string
  assessor?: string
  /** 评分依据的来源：简历 / 在线简历 / 会议 */
  basedOn?: string[]
}

export type QuestionDifficulty = 'easy' | 'medium' | 'hard'

/** 一道面试题 */
export type Question = {
  id: string
  /** 考察维度 key，对应 Assessment.dimensions */
  dimension: string
  dimensionLabel?: string
  question: string
  /** 考察意图 */
  intent?: string
  /** 好的回答应该覆盖的要点 */
  goodAnswer?: string[]
  /** 追问 */
  followUps?: string[]
  difficulty?: QuestionDifficulty
  /** 出题依据（简历里的哪一段） */
  source?: string
}

export type QuestionSet = {
  items: Question[]
  generatedAt: string
  /** 出题依据：简历 / JD / 会议 */
  basedOn?: string[]
  /** 建议面试时长（分钟） */
  suggestedMinutes?: number
}

/** 一场面试（腾讯会议）的分析结果 */
export type MeetingAnalysis = {
  id: string
  title: string
  date: string
  platform?: string
  round?: string
  meetingCode?: string
  /** 面试内容摘要 */
  summary?: string
  dimensions: DimensionScore[]
  score: number
  band: Band
  conclusion?: string
  highlights?: string[]
  risks?: string[]
  nextSteps?: string[]
  /** 原始逐字稿/纪要落盘路径（本地隐私目录） */
  transcriptFile?: string
  analyzedAt: string
}

export type TalentProfile = {
  name: string
  job?: string
  assessment?: Assessment
  questions?: QuestionSet
  meetings: MeetingAnalysis[]
  updatedAt: string
}

/** 供列表与筛选使用的轻量摘要 */
export type TalentSummary = {
  name: string
  job?: string
  hasAssessment: boolean
  assessmentTotal?: number
  assessmentBand?: Band
  questionCount: number
  meetingCount: number
  latestMeetingScore?: number
  latestMeetingDate?: string
  updatedAt: string
}
