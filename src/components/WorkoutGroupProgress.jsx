import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../services/api'
import { formatDate } from '../utils/format'
import StatusBadge from './StatusBadge.jsx'

export default function WorkoutGroupProgress({ today }) {
  const [groups, setGroups] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('active')
  const [selectedDate, setSelectedDate] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)
  const [showAll, setShowAll] = useState(false)

  // Retrieve team-wide group progress.
  useEffect(() => {
    let active = true

    async function loadGroups() {
      setLoading(true)
      setError('')

      try {
        const endpoint = selectedDate
          ? `/coach/group-progress?date=${encodeURIComponent(selectedDate)}`
          : '/coach/group-progress'

        const result = await apiRequest(endpoint)

        if (active) {
          setGroups(result.groups || [])
        }
      } catch (err) {
        if (active) {
          setError(err.message)
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    loadGroups()

    return () => {
      active = false
    }
  }, [refreshCount, selectedDate])

  function refreshGroups() {
    setRefreshCount((current) => current + 1)
  }

  // Calculate group statistics.
  const totalGroups = groups.length

  const completedGroups = groups.filter(
    (group) => group.fullyCompleted
  ).length

  const activeGroups = groups.filter(
    (group) => !group.fullyCompleted
  ).length

  const overdueGroups = groups.filter(
    (group) =>
      !group.fullyCompleted &&
      group.date < today
  ).length

  const dueTodayGroups = groups.filter(
    (group) =>
      !group.fullyCompleted &&
      group.date === today
  ).length

  // Filter the displayed workout groups.
  const filteredGroups = groups
    .filter((group) => {
      if (
        selectedDate &&
        group.date !== selectedDate
      ) {
        return false
      }

      if (filter === 'active') {
        return !group.fullyCompleted
      }

      if (filter === 'completed') {
        return group.fullyCompleted
      }

      if (filter === 'overdue') {
        return (
          !group.fullyCompleted &&
          group.date < today
        )
      }

      if (filter === 'today') {
        return (
          !group.fullyCompleted &&
          group.date === today
        )
      }

      return true
    })
    .sort((a, b) => {
      const aOverdue =
        !a.fullyCompleted && a.date < today

      const bOverdue =
        !b.fullyCompleted && b.date < today

      if (aOverdue !== bOverdue) {
        return aOverdue ? -1 : 1
      }

      if (aOverdue && bOverdue) {
        return a.date.localeCompare(b.date)
      }

      return b.date.localeCompare(a.date)
    })

  const visibleGroups = showAll
    ? filteredGroups
    : filteredGroups.slice(0, 5)

  return (
    <>
      <h2 className="section-title">
        Workout Group Progress
      </h2>

      <section
        className="sheet"
        style={{ marginBottom: '12px' }}
      >
        <p className="hint">
          Monitor workout group completion across
          your entire team.
        </p>

        <p className="hint">
          {selectedDate
            ? `Showing assignments for ${formatDate(selectedDate)}.`
            : 'Showing the last 30 days, upcoming workouts and older pending groups.'}
        </p>

        {loading && (
          <p className="loading">
            Loading group progress…
          </p>
        )}

        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}

        {!loading && !error && (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '10px',
                margin: '16px 0',
              }}
            >
              {[
                {
                  label: 'Total Assignments',
                  value: totalGroups,
                },
                {
                  label: 'Completed',
                  value: completedGroups,
                  color: '#16a34a',
                },
                {
                  label: 'Active',
                  value: activeGroups,
                },
                {
                  label: 'Overdue',
                  value: overdueGroups,
                  color: '#dc2626',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    border:
                      '1px solid rgba(128, 128, 128, 0.2)',
                    borderRadius: '8px',
                    padding: '12px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '24px',
                      fontWeight: 700,
                      color: item.color,
                    }}
                  >
                    {item.value}
                  </div>

                  <span className="hint">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>

            {overdueGroups > 0 && (
              <p
                style={{
                  color: '#dc2626',
                  fontWeight: 600,
                }}
              >
                {overdueGroups} workout group
                {overdueGroups === 1 ? ' is' : 's are'}
                {' '}overdue.
              </p>
            )}

            {dueTodayGroups > 0 && (
              <p
                style={{
                  color: '#d97706',
                  fontWeight: 600,
                }}
              >
                {dueTodayGroups} incomplete group
                {dueTodayGroups === 1 ? ' is' : 's are'}
                {' '}due today.
              </p>
            )}
          </>
        )}

        {/* Keep filters available during loading and errors. */}
        <div className="field">
          <label htmlFor="group-filter">
            Filter Groups
          </label>

          <select
            id="group-filter"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value)
              setShowAll(false)
            }}
          >
            <option value="active">
              Active Groups
            </option>

            <option value="all">
              All Groups
            </option>

            <option value="today">
              Due Today
            </option>

            <option value="overdue">
              Overdue Groups
            </option>

            <option value="completed">
              Completed Groups
            </option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="group-date">
            Filter by Workout Date
          </label>

          <input
            id="group-date"
            type="date"
            value={selectedDate}
            onChange={(event) => {
              setSelectedDate(event.target.value)
              setShowAll(false)
            }}
          />

          {selectedDate && (
            <button
              type="button"
              className="btn btn-plain"
              onClick={() => {
                setSelectedDate('')
                setShowAll(false)
              }}
              style={{ marginTop: '8px' }}
            >
              Clear Date Filter
            </button>
          )}
        </div>

        <button
          type="button"
          className="btn btn-plain btn-block"
          onClick={refreshGroups}
          disabled={loading}
          style={{ marginTop: '12px' }}
        >
          {loading
            ? 'Refreshing…'
            : 'Refresh Group Progress'}
        </button>
      </section>

      {!loading &&
        !error &&
        filteredGroups.length === 0 && (
          <section
            className="sheet"
            style={{ marginBottom: '12px' }}
          >
            <p style={{ margin: 0 }}>
              No workout groups match your filters.
            </p>
          </section>
        )}

      {!loading &&
        !error &&
        visibleGroups.map((group) => {
          const progress = group.totalCount > 0
            ? Math.min(
                100,
                (group.completedCount /
                  group.totalCount) * 100
              )
            : 0

          const isOverdue =
            !group.fullyCompleted &&
            group.date < today

          const isDueToday =
            !group.fullyCompleted &&
            group.date === today

          const color = group.fullyCompleted
            ? '#16a34a'
            : isOverdue
              ? '#dc2626'
              : '#d97706'

          const label = group.fullyCompleted
            ? 'Completed'
            : isOverdue
              ? 'Overdue'
              : isDueToday
                ? 'Due Today'
                : 'Pending'

          return (
            <section
              key={group.groupAssignmentId}
              className="sheet"
              style={{
                marginBottom: '12px',
                borderLeft: `4px solid ${color}`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <strong>
                  {formatDate(group.date)}
                </strong>

                <span
                  style={{
                    color,
                    fontWeight: 700,
                    fontSize: '13px',
                  }}
                >
                  {label}
                </span>
              </div>

              <p className="hint">
                {(group.muscleGroups || []).join(', ')}
              </p>

              <p className="hint">
                {group.assignedByCurrentCoach
                  ? 'Assigned by you'
                  : 'Assigned by another team coach'}
              </p>

              <div
                className="stack"
                style={{
                  gap: '8px',
                  marginTop: '12px',
                }}
              >
                {group.members.map((member) => (
                  <div
                    key={member.studentId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 0',
                      borderBottom:
                        '1px solid rgba(128, 128, 128, 0.2)',
                    }}
                  >
                    <div>
                      <strong>{member.name}</strong>

                      {member.canReview &&
                        member.workoutId && (
                          <div>
                            <Link
                              to={`/coach/review/${member.workoutId}`}
                              style={{
                                fontSize: '12px',
                                textDecoration: 'underline',
                              }}
                            >
                              View Workout
                            </Link>
                          </div>
                        )}
                    </div>

                    {member.status === 'unavailable' ? (
                      <span className="hint">
                        Unavailable
                      </span>
                    ) : (
                      <StatusBadge
                        status={member.status}
                      />
                    )}
                  </div>
                ))}
              </div>

              <div style={{ marginTop: '16px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '10px',
                    marginBottom: '8px',
                  }}
                >
                  <strong>Group Progress</strong>

                  <span>
                    {group.completedCount} /{' '}
                    {group.totalCount} completed
                  </span>
                </div>

                <div
                  role="progressbar"
                  aria-label="Group workout completion"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress)}
                  style={{
                    width: '100%',
                    height: '10px',
                    borderRadius: '999px',
                    background:
                      'rgba(128, 128, 128, 0.2)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${progress}%`,
                      height: '100%',
                      background: color,
                      borderRadius: '999px',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
              </div>

              {group.fullyCompleted && (
                <p
                  style={{
                    color: '#16a34a',
                    fontWeight: 600,
                    marginTop: '12px',
                  }}
                >
                  All group members have submitted
                  their workouts.
                </p>
              )}
            </section>
          )
        })}

      {!loading &&
        !error &&
        filteredGroups.length > 5 && (
          <button
            type="button"
            className="btn btn-plain btn-block"
            onClick={() =>
              setShowAll((current) => !current)
            }
          >
            {showAll
              ? 'Show Fewer Groups'
              : `View All ${filteredGroups.length} Groups`}
          </button>
        )}
    </>
  )
}