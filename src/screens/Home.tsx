import { useMemo } from 'react'
import { currentRank, rankLabel } from '../belts'
import { BeltGlyph } from '../components/BeltGlyph'
import { CompRow } from '../components/CompRow'
import { FocusCard } from '../components/FocusCard'
import { SessionRow } from '../components/SessionRow'
import { BarLegend, SplitBar } from '../components/SplitBar'
import { plannedSessions } from '../planning'
import { fmtToday } from '../dates'
import { focusProgress, formatHours, historyFeed, streak, weekSummary } from '../stats'
import { characterLevel, totalXp } from '../xp'
import type { Progress } from '../syncRunner'
import type { AppData, FocusGoal } from '../types'

function SyncNote({ progress, pending, retry }: { progress: Progress; pending: number; retry: () => void }) {
  const { status, missing } = progress
  if (status === 'disabled') return null
  const count = progress.count ?? pending
  const queued = count ? count + ' pending' : ''
  const labels = {
    syncing: 'Syncing…', synced: 'Synced', pending: queued || 'Waiting to sync',
    offline: 'Offline', error: 'Sync failed', partial: 'Partial sync · ' + missing,
  }
  const retryable = status === 'error' || status === 'partial'
  return <div className="sync-note" role="status">
    {labels[status]}
    {(retryable || status === 'offline') && queued && <div>{queued}</div>}
    {retryable && <button className="sync-retry" onClick={retry}>Retry now</button>}
  </div>
}

interface HomeProps {
  backups: React.ReactNode
  data: AppData
  todayIso: string
  progress: Progress
  retrySync: () => void
  onPlanner: (date: string) => void
  onSeeAll: () => void
  onOpenSession: (id: string) => void
  onChangeFocus: (focus: FocusGoal) => void
}

export function Home({ data, todayIso, progress, retrySync, onPlanner, onSeeAll, onOpenSession, onChangeFocus, backups }: HomeProps) {
  const goal = data.settings.weeklyGoal
  const { week, st, recent, lvl, rank } = useMemo(
    () => ({
      week: weekSummary(data.sessions, todayIso),
      st: streak(data.sessions, goal, todayIso),
      recent: historyFeed(data.sessions, data.competitions).slice(0, 3),
      lvl: characterLevel(totalXp(data.sessions, data.competitions)),
      rank: currentRank(data.promotions, todayIso),
    }),
    [data.sessions, data.competitions, data.promotions, goal, todayIso],
  )
  const next = plannedSessions(data, todayIso).find(p => !p.logged && p.slot.date >= todayIso)?.slot
  const maxBar = Math.max(...week.bars.map((b) => b.rounds), 1)

  return (
    <div className="screen">
      <header className="home-head">
        <h1 className="home-title">Rollbook</h1>
        <div className="home-head-right">
          <div className="home-date">{fmtToday(todayIso)}</div>
          <SyncNote progress={progress} pending={data.pending?.length ?? 0} retry={retrySync} />
        </div>
      </header>

      {rank && (
        <div className="rank-row">
          <BeltGlyph belt={rank.belt} stripes={rank.stripes} />
          <span className="rank-label">{rankLabel(rank)}</span>
        </div>
      )}
      <div className="level-row">
        <span className="level-chip">LV {lvl.level}</span>
        <span className="level-track">
          <span className="level-fill" style={{ width: `${Math.round((100 * lvl.into) / lvl.need)}%` }} />
        </span>
        <span className="level-xp">
          {lvl.into} / {lvl.need} XP
        </span>
      </div>

      <section className="card card--lg hero">
        <div className="hero-top">
          <div>
            <div className="kicker">This week</div>
            <div className="hero-num-row">
              <div className="hero-num">{week.rounds}</div>
              <div className="hero-cap">
                rounds
                <br />
                sparred
              </div>
            </div>
          </div>
          <div className="hero-side">
            <div>
              <div className="hero-stat-n">{formatHours(week.hours)}</div>
              <div className="hero-stat-l">mat hours</div>
            </div>
            <div>
              <div className="hero-stat-n">{week.sessions}</div>
              <div className="hero-stat-l">sessions</div>
            </div>
          </div>
        </div>
        <div className="weekbars">
          {week.bars.map((b, i) => (
            <div key={i} className="weekbar">
              <SplitBar rounds={b.rounds} gi={b.gi} rpe={b.rpe} height={b.rounds > 0 ? 8 + (b.rounds / maxBar) * 40 : 4} current />
              <div className="weekbar-day">{b.day}</div>
            </div>
          ))}
        </div>
        <BarLegend />
        <button className="analysis-line plan-next" onClick={() => onPlanner(next?.date ?? todayIso)}>
          <span>{next ? fmtToday(next.date) + ' · ' + next.time + ' · ' + next.title + (next.gi ? ' · Gi' : ' · No-Gi') : 'Plan your week'}</span>
          <span>Planner →</span>
        </button>
      </section>

      <div className="stat-row">
        <section className="card stat-card">
          <div className="kicker">Streak</div>
          <div className="stat-line">
            <span className="stat-n">{st.weeks}</span>
            <span className="stat-u">{st.weeks === 1 ? 'week' : 'weeks'}</span>
          </div>
          <div className="stat-note">training {goal}+ / week</div>
        </section>
        <section className="card stat-card">
          <div className="kicker">Specific · week</div>
          <div className="stat-line">
            <span className="stat-n">{week.specific}</span>
            <span className="stat-u">rounds</span>
          </div>
          <div className="stat-note">positional sparring</div>
        </section>
      </div>

      <FocusCard
        variant="home"
        focus={data.focus}
        progress={focusProgress(data.sessions, data.focus.tag, todayIso)}
        tagList={data.tagList}
        onChange={onChangeFocus}
      />

      <div className="section-head">
        <div className="section-label">Recent sessions</div>
        <button className="link" onClick={onSeeAll}>
          See all
        </button>
      </div>
      {recent.length > 0 ? (
        <div className="slist">
          {recent.map((e) =>
            e.kind === 'session' ? (
              <SessionRow key={e.kind + ':' + e.item.id} session={e.item} onClick={() => onOpenSession(e.kind + ':' + e.item.id)} />
            ) : (
              <CompRow key={e.kind + ':' + e.item.id} comp={e.item} onClick={() => onOpenSession(e.kind + ':' + e.item.id)} />
            ),
          )}
        </div>
      ) : (
        <div className="empty">No sessions yet — hit the + tab after class.</div>
      )}
      {backups}
    </div>
  )
}
