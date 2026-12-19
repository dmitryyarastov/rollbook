import { Fragment, useMemo } from 'react'
import { HistorySearch } from '../components/HistorySearch'
import { canonicalTags } from '../curriculum'
import { CompRow } from '../components/CompRow'
import { SessionRow } from '../components/SessionRow'
import { sessionForm } from '../logging'
import type { Logbook } from '../useLogbook'
import { indexHistory, searchHistory, type HistoryFilters } from '../historySearch'
import type { AppData } from '../types'

interface SessionsProps {
  today: string
  data: AppData
  log: Logbook
  filter: HistoryFilters
  onFilter: (f: HistoryFilters) => void
  expandedId: string | null
  onToggle: (id: string) => void
}

export function Sessions({ log, data, today, filter, onFilter, expandedId, onToggle }: SessionsProps) {
  const index = useMemo(() => indexHistory(data.sessions, data.competitions), [data.sessions, data.competitions])
  const tags = useMemo(() => canonicalTags([filter.tag, ...index.filter(row =>
    !!row.entry.item.deleted === filter.deleted).flatMap(row => row.tags)]).sort((a, b) => a.localeCompare(b)),
  [index, filter.deleted, filter.tag])
  const result = useMemo(() => searchHistory(index, filter), [index, filter])
  const { rows: list } = result
  const { deleted } = filter

  return (
    <div className="screen">
      <h1 className="screen-title">Sessions</h1>
      <HistorySearch filters={filter} onChange={onFilter} tags={tags} today={today} result={result} />
      {deleted && <p className="screen-sub">Deleted entries stay in backups. Restore one to include it in your progress again.</p>}
      {list.length > 0 ? (
        <div className="slist">
          {list.map((e) => (
            <Fragment key={e.kind + ':' + e.item.id}>
              {e.kind === 'session' ? (
                <SessionRow
                  session={e.item}
                  expanded={expandedId === e.kind + ':' + e.item.id}
                  onClick={() => onToggle(e.kind + ':' + e.item.id)}
                />
              ) : (
                <CompRow
                  comp={e.item}
                  expanded={expandedId === e.kind + ':' + e.item.id}
                  onClick={() => onToggle(e.kind + ':' + e.item.id)}
                />
              )}
              {expandedId === e.kind + ':' + e.item.id && <div className="entry-actions">
                {!deleted && <>
                  <button onClick={() => log.edit(e)}>Edit</button>
                  {e.kind === 'session' && <button onClick={() => log.useTemplate(sessionForm(e.item))}>Duplicate</button>}
                </>}
                <button onClick={() => log.toggle(e)}>{deleted ? 'Restore' : 'Delete'}</button>
              </div>}
            </Fragment>
          ))}
        </div>
      ) : (
        <div className="empty">
          {deleted ? 'No deleted entries for this filter.' : data.sessions.length + data.competitions.length === 0
            ? 'No sessions yet — hit the + tab after class.'
            : 'No entries match. Try a different search or clear the filters.'}
        </div>
      )}
    </div>
  )
}
