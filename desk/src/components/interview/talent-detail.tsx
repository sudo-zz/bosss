import { useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  HelpCircle,
  Lightbulb,
  ListChecks,
  Sparkles,
  Target,
  Video,
} from 'lucide-react'

import { PanelSwap } from '@/components/motion/effects'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { initials, scoreClass, tintFor } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Assessment, DimensionScore, MeetingAnalysis, Question, TalentProfile } from '@/types'

const RECOMMENDATION_META: Record<string, { label: string; className: string }> = {
  strong_yes: {
    label: '强烈推荐约面',
    className: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  },
  yes: { label: '建议约面', className: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300' },
  hold: { label: '暂缓，需复核', className: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
  no: { label: '不建议', className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
}

const DIFFICULTY_META: Record<string, { label: string; className: string }> = {
  easy: { label: '基础', className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  medium: { label: '进阶', className: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
  hard: { label: '压力', className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
}

function bandClass(band?: string): string {
  if (band === 'S') return 'bg-emerald-500/14 text-emerald-700 ring-1 ring-emerald-500/25 dark:text-emerald-300'
  if (band === 'A') return 'bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-300'
  if (band === 'B') return 'bg-amber-500/12 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300'
  return 'bg-muted text-muted-foreground'
}

function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <h3 className={cn('text-[10.5px] font-semibold tracking-wider text-muted-foreground uppercase', className)}>
      {children}
    </h3>
  )
}

/** 维度条：与「面试评估」的评分构成保持同一套视觉 */
function DimensionRows({ dimensions }: { dimensions: DimensionScore[] }) {
  return (
    <div className="space-y-2.5 rounded-xl border bg-card p-3">
      {dimensions.map((dim) => (
        <div key={dim.key} className="space-y-1">
          <div className="grid grid-cols-[76px_minmax(0,1fr)_48px] items-center gap-2">
            <span className="truncate text-[11px] text-muted-foreground" title={dim.label}>
              {dim.label}
            </span>
            <Progress value={dim.max > 0 ? (dim.score / dim.max) * 100 : 0} className="h-1.5" />
            <span className="text-right text-[11px] font-medium tabular-nums">
              {dim.score}
              <span className="font-normal text-muted-foreground/60">/{dim.max}</span>
            </span>
          </div>
          {dim.comment && (
            <p className="pl-[84px] text-[10.5px] leading-relaxed text-muted-foreground">{dim.comment}</p>
          )}
          {dim.evidence && (
            <p className="pl-[84px] text-[10.5px] leading-relaxed text-muted-foreground/75 italic">
              「{dim.evidence}」
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

function BulletList({
  items,
  tone = 'neutral',
}: {
  items?: string[]
  tone?: 'positive' | 'risk' | 'neutral'
}) {
  if (!items?.length) return null
  const dot =
    tone === 'positive' ? 'bg-emerald-500' : tone === 'risk' ? 'bg-amber-500' : 'bg-muted-foreground/50'
  return (
    <ul className="mt-1.5 space-y-1">
      {items.map((item) => (
        <li key={item} className="flex gap-1.5 text-[11.5px] leading-relaxed text-foreground/85">
          <span className={cn('mt-1.5 size-1 shrink-0 rounded-full', dot)} />
          {item}
        </li>
      ))}
    </ul>
  )
}

function AssessmentView({ assessment }: { assessment?: Assessment }) {
  if (!assessment) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ClipboardList />
          </EmptyMedia>
          <EmptyTitle>还没有综合评分</EmptyTitle>
          <EmptyDescription>
            在对话里让我「给这位候选人做多维度评估」，我会结合简历与岗位 JD 逐维度打分并写清依据。
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const rec = assessment.recommendation ? RECOMMENDATION_META[assessment.recommendation] : null

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border bg-muted/25 px-3 py-2">
          <div className="text-[10px] text-muted-foreground">综合分</div>
          <div className={cn('mt-0.5 text-[20px] font-semibold tabular-nums', scoreClass(assessment.total))}>
            {assessment.total}
            <span className="ml-1 text-[11px] font-normal text-muted-foreground/70">/ 100</span>
          </div>
        </div>
        <div className="rounded-xl border bg-muted/25 px-3 py-2">
          <div className="text-[10px] text-muted-foreground">评级 / 建议</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge className={cn('h-4.5 rounded px-1.5 text-[10px] font-semibold', bandClass(assessment.band))}>
              {assessment.band}
            </Badge>
            {rec && <Badge className={cn('h-4.5 rounded px-1.5 text-[10px] font-normal', rec.className)}>{rec.label}</Badge>}
          </div>
        </div>
      </section>

      {assessment.verdict && (
        <div className="flex gap-2 rounded-xl border bg-muted/35 p-3">
          <Target className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <p className="text-[12px] leading-relaxed text-foreground/85">{assessment.verdict}</p>
        </div>
      )}

      <section>
        <SectionTitle>多维度评分</SectionTitle>
        <div className="mt-2">
          <DimensionRows dimensions={assessment.dimensions} />
        </div>
      </section>

      {!!assessment.strengths?.length && (
        <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3">
          <SectionTitle className="text-emerald-700 dark:text-emerald-400">优势</SectionTitle>
          <BulletList items={assessment.strengths} tone="positive" />
        </section>
      )}

      {!!assessment.risks?.length && (
        <section className="rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-3">
          <SectionTitle className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-3" />
            风险与待验证
          </SectionTitle>
          <BulletList items={assessment.risks} tone="risk" />
        </section>
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <Sparkles className="size-3" />
        评估于 {String(assessment.assessedAt).slice(0, 16).replace('T', ' ')}
        {assessment.assessor ? ` · ${assessment.assessor}` : ''}
        {assessment.basedOn?.length ? ` · 依据：${assessment.basedOn.join('、')}` : ''}
      </div>
    </div>
  )
}

function QuestionCard({ item, index }: { item: Question; index: number }) {
  const diff = item.difficulty ? DIFFICULTY_META[item.difficulty] : null
  return (
    <div className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums">{index + 1}.</span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] leading-relaxed font-medium text-foreground/95">{item.question}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {item.dimensionLabel && (
              <Badge variant="outline" className="h-4.5 rounded px-1.5 text-[10px] font-normal">
                {item.dimensionLabel}
              </Badge>
            )}
            {diff && <Badge className={cn('h-4.5 rounded px-1.5 text-[10px] font-normal', diff.className)}>{diff.label}</Badge>}
          </div>
        </div>
      </div>

      {item.intent && (
        <div className="flex gap-1.5 rounded-lg bg-muted/40 px-2.5 py-2">
          <Lightbulb className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
          <p className="text-[11px] leading-relaxed text-muted-foreground">考察意图：{item.intent}</p>
        </div>
      )}

      {!!item.goodAnswer?.length && (
        <div>
          <div className="flex items-center gap-1 text-[10.5px] font-medium text-muted-foreground">
            <CheckCircle2 className="size-3" />
            好的回答应覆盖
          </div>
          <BulletList items={item.goodAnswer} tone="positive" />
        </div>
      )}

      {!!item.followUps?.length && (
        <div>
          <div className="flex items-center gap-1 text-[10.5px] font-medium text-muted-foreground">
            <HelpCircle className="size-3" />
            追问
          </div>
          <BulletList items={item.followUps} />
        </div>
      )}

      {item.source && (
        <div className="text-[10px] text-muted-foreground/75">出题依据：{item.source}</div>
      )}
    </div>
  )
}

function QuestionsView({ profile }: { profile: TalentProfile }) {
  const set = profile.questions
  if (!set?.items?.length) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListChecks />
          </EmptyMedia>
          <EmptyTitle>还没有面试题</EmptyTitle>
          <EmptyDescription>让我「根据这位候选人出面试题」，我会结合简历经历与岗位 JD 生成题目、考察意图和追问。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
        <ListChecks className="size-3" />
        共 {set.items.length} 道
        {set.suggestedMinutes ? ` · 建议 ${set.suggestedMinutes} 分钟` : ''}
        {set.basedOn?.length ? ` · 依据：${set.basedOn.join('、')}` : ''}
      </div>
      {set.items.map((item, index) => (
        <QuestionCard key={item.id} item={item} index={index} />
      ))}
    </div>
  )
}

function MeetingCard({ meeting }: { meeting: MeetingAnalysis }) {
  return (
    <div className="space-y-3 rounded-xl border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Video className="size-3.5 shrink-0 text-indigo-500" />
            <span className="truncate text-[12.5px] font-semibold">{meeting.title}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
            <CalendarDays className="size-2.5" />
            {String(meeting.date).replace('T', ' ').slice(0, 16)}
            {meeting.platform ? ` · ${meeting.platform}` : ''}
            {meeting.round ? ` · ${meeting.round}` : ''}
            {meeting.meetingCode ? ` · 会议号 ${meeting.meetingCode}` : ''}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn('text-[18px] leading-none font-semibold tabular-nums', scoreClass(meeting.score))}>
            {meeting.score}
          </div>
          <Badge className={cn('mt-1 h-4 rounded px-1 text-[9.5px] font-semibold', bandClass(meeting.band))}>
            {meeting.band}
          </Badge>
        </div>
      </div>

      {meeting.summary && (
        <p className="rounded-lg bg-muted/40 px-2.5 py-2 text-[11.5px] leading-relaxed text-foreground/85">
          {meeting.summary}
        </p>
      )}

      <div>
        <SectionTitle>面试维度得分</SectionTitle>
        <div className="mt-2">
          <DimensionRows dimensions={meeting.dimensions} />
        </div>
      </div>

      {meeting.conclusion && (
        <section className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-3">
          <SectionTitle className="text-indigo-700 dark:text-indigo-300">面试结论</SectionTitle>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-foreground/85">{meeting.conclusion}</p>
        </section>
      )}

      {!!meeting.highlights?.length && (
        <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3">
          <SectionTitle className="text-emerald-700 dark:text-emerald-400">表现亮点</SectionTitle>
          <BulletList items={meeting.highlights} tone="positive" />
        </section>
      )}

      {!!meeting.risks?.length && (
        <section className="rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-3">
          <SectionTitle className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
            <AlertTriangle className="size-3" />
            疑点与风险
          </SectionTitle>
          <BulletList items={meeting.risks} tone="risk" />
        </section>
      )}

      {!!meeting.nextSteps?.length && (
        <section>
          <SectionTitle>后续动作</SectionTitle>
          <BulletList items={meeting.nextSteps} />
        </section>
      )}

      <div className="text-[10px] text-muted-foreground/75">
        分析于 {String(meeting.analyzedAt).slice(0, 16).replace('T', ' ')}
        {meeting.transcriptFile ? ' · 已关联逐字稿' : ''}
      </div>
    </div>
  )
}

function MeetingsView({ profile }: { profile: TalentProfile }) {
  if (!profile.meetings?.length) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Video />
          </EmptyMedia>
          <EmptyTitle>还没有面试分析</EmptyTitle>
          <EmptyDescription>
            面试结束后告诉我候选人姓名，我会从腾讯会议找到对应录制，读取逐字稿与纪要并给出维度得分与结论。
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="space-y-3">
      {profile.meetings.map((meeting) => (
        <MeetingCard key={meeting.id} meeting={meeting} />
      ))}
    </div>
  )
}

export function TalentDetail({
  profile,
  avatar,
}: {
  profile: TalentProfile | null
  avatar?: string | null
}) {
  const [tab, setTab] = useState('assessment')

  if (!profile) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ClipboardList />
          </EmptyMedia>
          <EmptyTitle>还没有选中候选人</EmptyTitle>
          <EmptyDescription>左侧选择一位已有档案的候选人，评分、面试题与会议分析会在这里展开。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const questionCount = profile.questions?.items?.length ?? 0
  const meetingCount = profile.meetings?.length ?? 0

  return (
    <PanelSwap id={profile.name}>
      <div className="shrink-0 border-b bg-background px-4 pt-4 pb-3">
        <div className="flex items-start gap-3">
          <Avatar className="size-12 rounded-xl border">
            {avatar && <AvatarImage src={avatar} alt={profile.name} className="object-cover" />}
            <AvatarFallback
              className="rounded-xl text-[15px] font-medium text-white"
              style={{ backgroundColor: tintFor(profile.name) }}
            >
              {initials(profile.name)}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-[15.5px] font-semibold tracking-tight">{profile.name}</h2>
              {profile.assessment?.band && (
                <Badge className={cn('h-4.5 rounded px-1.5 text-[10px] font-semibold', bandClass(profile.assessment.band))}>
                  {profile.assessment.band}
                </Badge>
              )}
            </div>
            <div className="mt-1 truncate text-[12px] text-muted-foreground">{profile.job || '未标注岗位'}</div>
          </div>

          <div className="rounded-xl border bg-muted/35 px-2.5 py-1.5 text-right">
            <div
              className={cn(
                'text-[22px] leading-none font-semibold tracking-tight tabular-nums',
                scoreClass(profile.assessment?.total),
              )}
            >
              {profile.assessment?.total ?? '—'}
            </div>
            <div className="mt-0.5 text-[9.5px] text-muted-foreground">综合分</div>
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b px-4 py-2">
          <TabsList className="h-8 bg-muted/70 p-0.5">
            <TabsTrigger value="assessment" className="px-2.5 text-[12px] whitespace-nowrap">
              综合评分
            </TabsTrigger>
            <TabsTrigger value="questions" className="gap-1 px-2.5 text-[12px] whitespace-nowrap">
              面试题
              <span className="rounded bg-foreground/7 px-1 py-0.2 text-[10px] text-muted-foreground tabular-nums">
                {questionCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="meetings" className="gap-1 px-2.5 text-[12px] whitespace-nowrap">
              会议分析
              <span className="rounded bg-foreground/7 px-1 py-0.2 text-[10px] text-muted-foreground tabular-nums">
                {meetingCount}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="min-h-0 flex-1">
          <div className="px-4 py-4 pb-6">
            <TabsContent value="assessment" className="mt-0">
              <AssessmentView assessment={profile.assessment} />
            </TabsContent>
            <TabsContent value="questions" className="mt-0">
              <QuestionsView profile={profile} />
            </TabsContent>
            <TabsContent value="meetings" className="mt-0">
              <MeetingsView profile={profile} />
            </TabsContent>
          </div>
        </ScrollArea>
      </Tabs>
    </PanelSwap>
  )
}

