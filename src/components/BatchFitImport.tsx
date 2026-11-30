import { useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'
import { Button, Pill } from './ui'
import { saveSession } from '../db/repo'
import { parseFit } from '../domain/fit'
import {
  formatDuration,
  formatKm,
  formatPace,
  formatShortDate,
  nowIso,
  secondsPerKm,
  uid,
} from '../domain/format'
import {
  findImportedDuplicate,
  importedActivityKey,
  isRunningActivity,
  type ImportedActivity,
} from '../domain/imported'
import type { IsoDate, Session, SessionType } from '../domain/types'

interface Candidate {
  key: string
  activity: ImportedActivity
  selected: boolean
  duplicateReason?: string
}

interface ParseError {
  file: string
  message: string
}

function suggestType(activity: ImportedActivity): SessionType {
  return activity.distanceM >= 15000 ? 'long' : 'easy'
}

function importedNote(activity: ImportedActivity): string {
  const parts = [
    activity.laps.length > 0
      ? `FIT 批量导入：${activity.laps.length} 圈`
      : 'FIT 批量导入',
  ]
  if (activity.avgHr) parts.push(`平均心率 ${activity.avgHr}`)
  if (activity.maxHr) parts.push(`最高 ${activity.maxHr}`)
  if (activity.calories) parts.push(`${activity.calories} kcal`)
  if (activity.elevationGainM) parts.push(`爬升 ${activity.elevationGainM} m`)
  return parts.join(' · ')
}

export function BatchFitImport({
  sessions,
  today,
  className = '',
}: {
  sessions: Session[]
  today: IsoDate
  className?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [candidates, setCandidates] = useState<Candidate[] | null>(null)
  const [errors, setErrors] = useState<ParseError[]>([])
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const reset = () => {
    setOpen(false)
    setParsing(false)
    setCandidates(null)
    setErrors([])
    setResult(null)
    setProgress({ done: 0, total: 0 })
  }

  const handleFiles = async (files: FileList) => {
    setOpen(true)
    setParsing(true)
    setCandidates(null)
    setErrors([])
    setResult(null)
    const list = Array.from(files)
    setProgress({ done: 0, total: list.length })
    const found: Candidate[] = []
    const seen = new Set<string>()
    const failures: ParseError[] = []
    let done = 0
    for (const file of list) {
      try {
        const activities = (await parseFit(await file.arrayBuffer())).filter(
          isRunningActivity,
        )
        if (activities.length === 0) {
          failures.push({ file: file.name, message: '没有跑步活动' })
        }
        for (const activity of activities) {
          const key = importedActivityKey(activity)
          if (seen.has(key)) continue
          seen.add(key)
          found.push({ key, activity, selected: true })
        }
      } catch (error) {
        failures.push({
          file: file.name,
          message: error instanceof Error ? error.message : 'FIT 解析失败',
        })
      }
      done += 1
      setProgress({ done, total: list.length })
    }

    found.sort((a, b) =>
      (b.activity.startTime ?? b.activity.startDate ?? '').localeCompare(
        a.activity.startTime ?? a.activity.startDate ?? '',
      ),
    )
    setCandidates(
      found.map((candidate) => {
        const existing = findImportedDuplicate(candidate.activity, sessions)
        return existing
          ? { ...candidate, selected: false, duplicateReason: '可能已存在' }
          : candidate
      }),
    )
    setErrors(failures)
    setParsing(false)
  }

  const toggle = (index: number) => {
    setCandidates((prev) =>
      prev?.map((candidate, i) =>
        i === index ? { ...candidate, selected: !candidate.selected } : candidate,
      ) ?? null,
    )
  }

  const selectAll = (onlyNew: boolean) => {
    setCandidates((prev) =>
      prev?.map((candidate) => ({
        ...candidate,
        selected: onlyNew ? !candidate.duplicateReason : true,
      })) ?? null,
    )
  }

  const importSelected = async () => {
    if (!candidates) return
    const chosen = candidates.filter((candidate) => candidate.selected)
    if (chosen.length === 0) return
    setSaving(true)
    const now = nowIso()
    for (const candidate of chosen) {
      const activity = candidate.activity
      await saveSession({
        id: uid(),
        date: activity.startDate ?? today,
        type: suggestType(activity),
        distanceM: activity.distanceM || undefined,
        durationSec: activity.durationSec || undefined,
        avgHr: activity.avgHr,
        maxHr: activity.maxHr,
        notes: importedNote(activity),
        source: 'fit',
        externalId: candidate.key,
        createdAt: now,
        updatedAt: nowIso(),
      })
    }
    setCandidates((prev) =>
      prev?.map((candidate) =>
        candidate.selected
          ? { ...candidate, selected: false, duplicateReason: '已导入' }
          : candidate,
      ) ?? null,
    )
    setSaving(false)
    setResult(`已导入 ${chosen.length} 条记录`)
  }

  const selectedCount =
    candidates?.filter((candidate) => candidate.selected).length ?? 0

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className={className}
        onClick={() => inputRef.current?.click()}
        disabled={parsing}
      >
        <Upload size={14} /> 批量 FIT
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files
          if (files && files.length > 0) void handleFiles(files)
          e.target.value = ''
        }}
      />

      {open ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-surface p-4 shadow-xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-50">批量导入 FIT</h2>
                <p className="mt-0.5 text-[11px] text-muted">
                  {parsing
                    ? `解析中 ${progress.done}/${progress.total}…`
                    : candidates
                      ? `解析到 ${candidates.length} 条跑步活动`
                      : '选择多个 .fit 文件'}
                </p>
              </div>
              <button
                onClick={reset}
                className="rounded-lg p-1.5 text-muted hover:text-slate-100"
                aria-label="关闭"
              >
                <X size={18} />
              </button>
            </div>

            {parsing ? (
              <div className="mt-4 rounded-xl border border-line/70 bg-ink/40 px-3 py-6 text-center text-xs text-muted">
                正在读取手表文件，文件多时请稍候…
              </div>
            ) : null}

            {!parsing && candidates ? (
              <>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="ghost" onClick={() => selectAll(true)}>
                      只选未导入
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => selectAll(false)}>
                      全选
                    </Button>
                  </div>
                  <span className="text-[11px] text-muted">已选 {selectedCount}</span>
                </div>

                <div className="mt-2 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                  {candidates.map((candidate, index) => {
                    const activity = candidate.activity
                    const pace =
                      activity.distanceM > 0 && activity.durationSec > 0
                        ? secondsPerKm(activity.distanceM, activity.durationSec)
                        : null
                    return (
                      <button
                        key={candidate.key}
                        onClick={() => toggle(index)}
                        className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${
                          candidate.selected
                            ? 'border-accent/50 bg-accent/10'
                            : 'border-line/70 bg-ink/40'
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                            candidate.selected
                              ? 'border-accent bg-accent text-ink'
                              : 'border-line text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-200">
                            {formatShortDate(activity.startDate ?? today)}
                            {activity.laps.length > 0 ? (
                              <Pill tone="neutral">{activity.laps.length} 圈</Pill>
                            ) : null}
                            {candidate.duplicateReason ? (
                              <Pill tone="warn">{candidate.duplicateReason}</Pill>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted">
                            {formatKm(activity.distanceM)}
                            {activity.durationSec > 0
                              ? ` · ${formatDuration(activity.durationSec)}`
                              : ''}
                            {pace != null ? ` · ${formatPace(pace)}/km` : ''}
                            {activity.avgHr ? ` · ♥ ${activity.avgHr}` : ''}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>

                {errors.length > 0 ? (
                  <div className="mt-2 max-h-20 overflow-y-auto rounded-lg border border-bad/25 bg-bad/10 px-2.5 py-1.5 text-[11px] text-bad">
                    {errors.map((error) => (
                      <div key={error.file}>
                        {error.file}：{error.message}
                      </div>
                    ))}
                  </div>
                ) : null}

                {result ? (
                  <div className="mt-2 rounded-lg border border-good/25 bg-good/10 px-2.5 py-1.5 text-[11px] text-good">
                    {result}
                  </div>
                ) : null}

                <div className="mt-3 flex gap-2">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => inputRef.current?.click()}
                    disabled={saving}
                  >
                    重新选择
                  </Button>
                  <Button
                    className="flex-[2]"
                    onClick={importSelected}
                    disabled={saving || selectedCount === 0}
                  >
                    {saving ? '导入中…' : `导入选中 ${selectedCount} 条`}
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}
