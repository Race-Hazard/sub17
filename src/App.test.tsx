import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { db } from './db/schema'
import { defaultProfile } from './db/seed'
import { addDaysIso, mondayOf, todayIso } from './domain/format'
import { generatePlanWeek } from './domain/plan'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('Sub17 app', () => {
  it('completes onboarding, logs a run, and updates Today', async () => {
    render(<App />)

    expect(await screen.findByText('个人 5K 训练日志')).toBeInTheDocument()
    fireEvent.click(screen.getByText('开始设置'))
    expect(await screen.findByText('目标与作息')).toBeInTheDocument()
    fireEvent.click(screen.getByText('下一步'))
    expect(await screen.findByText('已导入最近一周')).toBeInTheDocument()
    fireEvent.click(screen.getByText('进入 App'))

    expect(await screen.findByText('今日课表')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('打开记录'))
    expect(await screen.findByText('记录训练')).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('8.0'), { target: { value: '5' } })
    fireEvent.change(screen.getByPlaceholderText('40:00'), { target: { value: '30:00' } })
    fireEvent.click(screen.getByText('保存记录'))

    expect(await screen.findByText('今天的记录')).toBeInTheDocument()
    const kmMatches = await screen.findAllByText(/5 km/)
    expect(kmMatches.length).toBeGreaterThan(0)
  })

  it('repairs the active plan when a stale sync left last week active', async () => {
    const today = todayIso()
    const weekStart = mondayOf(today)
    const prevStart = addDaysIso(weekStart, -7)
    const profile = {
      ...defaultProfile(addDaysIso(weekStart, -2), today),
      startDate: prevStart,
    }
    const prev = {
      ...generatePlanWeek({ weekIndex: 1, weekStart: prevStart, vdot: 50, profile }),
      status: 'active' as const,
    }
    const current = {
      ...generatePlanWeek({ weekIndex: 2, weekStart, vdot: 50, profile }),
      status: 'superseded' as const,
    }
    await db.profile.put(profile)
    await db.meta.bulkPut([
      { key: 'onboarded', value: '1' },
      { key: 'seedVersion', value: '1' },
    ])
    await db.plans.bulkPut([prev, current])

    render(<App />)

    await waitFor(async () => {
      const active = await db.plans.where('status').equals('active').toArray()
      expect(active).toHaveLength(1)
      expect(active[0].weekStart).toBe(weekStart)
    })
    fireEvent.click(await screen.findByLabelText('打开计划'))
    expect(await screen.findByText('第 2 周')).toBeInTheDocument()
  })
})
