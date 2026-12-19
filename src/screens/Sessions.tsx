import { Fragment, useMemo, useState } from 'react'
import { Chip } from '../components/Chip'
import { CompRow } from '../components/CompRow'
import { SessionRow } from '../components/SessionRow'
import { sessionForm } from '../logging'
import type { Logbook } from '../useLogbook'
import { historyFeed } from '../stats'
import type { AppData, GiFilter } from '../types'

const FILTERS: GiFilter[] = ['All', 'Gi', 'No-Gi']

interface SessionsProps {
  data: AppData
  log: Logbook
  filter: GiFilter
  onFilter: (f: GiFilter) => void
  expandedId: string | null
  onToggle: (id: string) => void
}

export function Sessions({ log, data, filter, onFilter, expandedId, onToggle }: SessionsProps) {
  const [deleted, setDeleted] = useState(false)
  // Accordion toggles re-render this screen; the feed only depends on data.
  const list = useMemo(
    () =>
      historyFeed(data.sessions, data.competitions).filter(
        (e) => !!e.item.deleted === deleted && (filter === 'All' || (filter === 'Gi') === e.item.gi),
      ),
    [data.sessions, data.competitions, filter, deleted],
  )

  return (
    <div className="screen">
      <h1 className="screen-title">Sessions</h1>
      <div className="chips chips--filters">
        {FILTERS.map((f) => (
          <Chip key={f} on={filter === f} onClick={() => onFilter(f)}>
            {f}
          </Chip>
        ))}
        <Chip on={deleted} onClick={() => setDeleted(!deleted)}>Deleted</Chip>
      </div>
      {deleted && <p className="screen-sub">Deleted entries stay in backups. Restore one to include it in your progress again.</p>}
      {list.length > 0 ? (
        <div className="slist">
          {list.map((e) => (
            <Fragment key={e.kind + e.item.id}>
              {e.kind === 'session' ? (
                <SessionRow
                  session={e.item}
                  expanded={expandedId === e.item.id}
                  onClick={() => onToggle(e.item.id)}
                />
              ) : (
                <CompRow
                  comp={e.item}
                  expanded={expandedId === e.item.id}
                  onClick={() => onToggle(e.item.id)}
                />
              )}
              {expandedId === e.item.id && <div className="entry-actions">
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
            : `No ${filter} entries logged yet.`}
        </div>
      )}
    </div>
  )
}
