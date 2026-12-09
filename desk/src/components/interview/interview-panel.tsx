import { useMemo, useState } from 'react'
import { ClipboardList, ListChecks, Video } from 'lucide-react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { ScrollArea } from '@/components/ui/scroll-area'
import { avatarUrl, initials, scoreClass, tintFor } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useDesk } from '@/store/desk'
import type { TalentProfile } from '@/types'

type TalentFilter = 'all' | 'assessed' | 'questioned' | 'interviewed'

const FILTERS: { key: TalentFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'assessed', label: '已评分' },
  { key: 'questioned', label: '已出题' },
  { key: 'interviewed', label: '已面分析' },
]

function bandClass(band?: string): string {
  if (band === 'S') return 'bg-emerald-500/14 text-emerald-700 ring-1 ring-emerald-500/25 dark:text-emerald-300'
  if (band === 'A') return 'bg-indigo-500/12 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-300'
  if (band === 'B') return 'bg-amber-500/12 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300'
  return 'bg-muted text-muted-foreground'
}

export function InterviewPanel() {
  const { talent, pipeline, query, selectedTalentName, selectTalent } = useDesk()
  const [filter, setFilter] = useState<TalentFilter>('all')

  const avatarByName = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of pipeline?.candidates ?? []) {
      if (c.avatar && !map.has(c.name)) map.set(c.name, c.avatar)
    }
    return map
  }, [pipeline])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return talent.filter((p) => {
      if (filter === 'assessed' && !p.assessment) return false
      if (filter === 'questioned' && !p.questions?.items?.length) return false
      if (filter === 'interviewed' && !p.meetings?.length) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        String(p.job || '').toLowerCase().includes(q) ||
        String(p.assessment?.verdict || '').toLowerCase().includes(q)
      )
    })
  }, [talent, filter, query])

  const counts = useMemo(
    () => ({
      all: talent.length,
      assessed: talent.filter((p) => p.assessment).length,
      questioned: talent.filter((p) => p.questions?.items?.length).length,
      interviewed: talent.filter((p) => p.meetings?.length).length,
    }),
    [talent],
  )

  if (!talent.length) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ClipboardList />
            </EmptyMedia>
            <EmptyTitle>人才档案还是空的</EmptyTitle>
            <EmptyDescription>
              在对话里让我「给某位候选人做综合评分 / 出面试题 / 分析腾讯会议面试」，结果会自动出现在这里。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 border-b px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                filter === f.key
                  ? 'border-foreground/20 bg-foreground text-background'
                  : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted/70',
              )}
            >
              {f.label}
              <span className="tabular-nums opacity-75">{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-1.5 p-3">
          {filtered.map((p: TalentProfile) => {
            const active = p.name === selectedTalentName
            const avatarFile = avatarByName.get(p.name)
            const avatar = avatarFile ? avatarUrl({ avatar: avatarFile } as never) : null
            return (
              <button
                key={p.name}
                type="button"
                onClick={() => selectTalent(p.name)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                  active ? 'border-foreground/15 bg-muted/60' : 'border-border bg-card hover:bg-muted/35',
                )}
              >
                <Avatar className="size-9 shrink-0 rounded-lg border">
                  {avatar && <AvatarImage src={avatar} alt={p.name} className="object-cover" />}
                  <AvatarFallback
                    className="rounded-lg text-[12px] font-medium text-white"
                    style={{ backgroundColor: tintFor(p.name) }}
                  >
                    {initials(p.name)}
                  </AvatarFallback>
                </Avatar>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold">{p.name}</span>
                    {p.assessment?.band && (
                      <Badge className={cn('h-4 rounded px-1 text-[9.5px] font-semibold', bandClass(p.assessment.band))}>
                        {p.assessment.band}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] text-muted-foreground">
                    <span className="truncate">{p.job || '未标注岗位'}</span>
                    {!!p.questions?.items?.length && (
                      <span className="inline-flex items-center gap-0.5">
                        <ListChecks className="size-2.5" />
                        {p.questions.items.length} 题
                      </span>
                    )}
                    {!!p.meetings?.length && (
                      <span className="inline-flex items-center gap-0.5">
                        <Video className="size-2.5" />
                        {p.meetings.length} 场
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className={cn('text-[17px] leading-none font-semibold tabular-nums', scoreClass(p.assessment?.total))}>
                    {p.assessment?.total ?? '—'}
                  </div>
                  <div className="mt-0.5 text-[9.5px] text-muted-foreground">综合分</div>
                </div>
              </button>
            )
          })}

          {!filtered.length && (
            <div className="px-2 py-8 text-center text-[12px] text-muted-foreground">当前筛选下没有候选人</div>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
