import { useMemo, useState } from 'react'
import { WeeklyPractice } from '../components/WeeklyPractice'
import { Development } from '../components/Development'
import { FocusCard } from '../components/FocusCard'
import { SkillTree } from '../components/SkillTree'
import { groupTagsByCurriculum } from '../curriculum'
import { focusProgress, tagCounts30d, withSessionTags } from '../stats'
import { skillTree } from '../tree'
import type { AppData, FocusGoal, TechniqueWeek } from '../types'

interface TechniquesProps {
  data: AppData
  todayIso: string
  onWeeks: (weeks: TechniqueWeek[]) => void
  onChangeFocus: (focus: FocusGoal) => void
}

export function Techniques({ data, todayIso, onChangeFocus, onWeeks }: TechniquesProps) {
  const [view, show] = useState('My game')
  const { top, max, byName, sections, tree } = useMemo(() => {
    const counts = tagCounts30d(data.sessions, todayIso)
    const top = counts.filter((c) => c.n > 0).slice(0, 6)
    return {
      top,
      max: top[0]?.n ?? 1,
      byName: new Map(counts.map((c) => [c.name, c.n])),
      sections: groupTagsByCurriculum(withSessionTags(data.tagList, data.sessions)),
      // The whole-history map of the game — the tree reads competitions too (a motivation layer).
      tree: skillTree(data.tagList, data.sessions, data.competitions),
    }
  }, [data.sessions, data.competitions, data.tagList, todayIso])

  const cloud = (tags: string[]) => (
    <div className="tag-cloud">
      {tags.map((t) => (
        <div key={t} className="tagstat">
          {t} <span className="tagstat-n">{byName.get(t) ?? 0}</span>
        </div>
      ))}
    </div>
  )

  return (
    <div className="screen">
      <h1 className="screen-title">Techniques</h1>
      <div className="progress-views tech-views" role="group" aria-label="Technique view">
        {['My game', 'Development', 'Weekly plan'].map(v =>
          <button key={v} aria-pressed={view === v} onClick={() => show(v)}>{v}</button>)}
      </div>
      {view === 'Weekly plan' ? <WeeklyPractice data={data} today={todayIso} onWeeks={onWeeks} onFocus={onChangeFocus} />
        : view === 'Development' ? <Development data={data} today={todayIso} /> : <>
      <div className="screen-sub">What you've been working, last 30 days.</div>

      <FocusCard
        variant="tech"
        focus={data.focus}
        progress={focusProgress(data.sessions, data.focus.tag, todayIso)}
        tagList={data.tagList}
        onChange={onChangeFocus}
      />

      <div className="section-label label-row">Most worked</div>
      {top.length > 0 ? (
        <div className="trows">
          {top.map((t, i) => (
            <div key={t.name} className="trow">
              <div className="trow-name">{t.name}</div>
              <div className="trow-track">
                <div
                  className={`trow-fill${i === 0 ? ' trow-fill--first' : i < 3 ? ' trow-fill--top3' : ''}`}
                  style={{ width: `${Math.round((t.n / max) * 100)}%` }}
                />
              </div>
              <div className="trow-n">{t.n}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">Tag techniques when you log sessions to see them here.</div>
      )}

      <div className="section-label label-row">Skill tree</div>
      <SkillTree
        tree={tree}
        todayIso={todayIso}
        focusTag={data.focus.tag}
        // A leaf IS a tag, so "Set as focus" links it directly and titles the goal after it.
        onFocusTag={(tag) => onChangeFocus({ title: tag, tag })}
      />

      <div className="section-label label-row">All tags</div>
      {sections.map((sec) => (
        <div key={sec.group} className="cloud-group">
          <div className="cloud-group-label">{sec.label}</div>
          {sec.tags.length > 0 && cloud(sec.tags)}
          {sec.subsections.map((sub) => (
            <div key={sub.subgroup} className="cloud-sub">
              <div className="cloud-sub-label">{sub.label}</div>
              {cloud(sub.tags)}
            </div>
          ))}
        </div>
      ))}
      </>}
    </div>
  )
}
