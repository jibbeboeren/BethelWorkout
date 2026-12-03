
import { useEffect, useState } from 'react'
import AppShell from '../../components/AppShell.jsx'
import WorkoutRow from '../../components/WorkoutRow.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { getWorkoutsForStudent } from '../../services/workouts'
import { apiRequest } from '../../services/api'

export default function WorkoutList() {
  const { user } = useAuth()

  const [workouts, setWorkouts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [partnerTeams, setPartnerTeams] = useState([])
  const [loadingPartners, setLoadingPartners] = useState(true)
  const [partnerError, setPartnerError] = useState('')
  const [refreshCount, setRefreshCount] = useState(0)

  // Load the athlete's assigned workouts.
  useEffect(() => {
    if (!user) return

    let active = true

    setLoading(true)
    setError('')
    setWorkouts([])

    getWorkoutsForStudent(user.uid)
      .then((result) => {
        if (active) setWorkouts(result)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [user])

  // Load the athlete's current workout partners.
  useEffect(() => {
    if (!user) return

    let active = true

    async function loadPartners() {
      setLoadingPartners(true)
      setPartnerError('')
      setPartnerTeams([])

      try {
        const result = await apiRequest('/student/partners')

        if (active) {
          setPartnerTeams(result.teams || [])
        }
      } catch (err) {
        if (active) {
          setPartnerError(err.message)
        }
      } finally {
        if (active) {
          setLoadingPartners(false)
        }
      }
    }

    loadPartners()

    return () => {
      active = false
    }
  }, [user, refreshCount])

  function refreshPartners() {
    setRefreshCount((current) => current + 1)
  }

  const todo = workouts.filter(
    (w) => w.status !== 'completed'
  )

  const done = workouts
    .filter((w) => w.status === 'completed')
    .reverse()

  return (
    <AppShell>
      <h1 className="page-title">Workouts</h1>

      <p className="page-sub">
        Open a workout, pick your exercises, and log what you lifted.
      </p>

      <h2 className="section-title">
        Current Workout Partners
      </h2>

      <section
        className="sheet"
        style={{ marginBottom: '16px' }}
      >
        {loadingPartners && (
          <p className="loading">
            Loading workout partners…
          </p>
        )}

        {partnerError && (
          <p className="alert" role="alert">
            {partnerError}
          </p>
        )}

        {!loadingPartners &&
          !partnerError &&
          partnerTeams.length === 0 && (
            <p className="hint">
              You do not have any workout partners yet.
              Your coach will assign your workout group.
            </p>
          )}

        {!loadingPartners &&
          !partnerError &&
          partnerTeams.map((team) => (
            <div
              key={team.teamId}
              style={{ marginBottom: '12px' }}
            >
              <div className="row-title">
                {team.teamName || 'Your Team'}
              </div>

              {team.partners.length === 0 ? (
                <p className="hint">
                  Your coach has not assigned you a
                  workout partner yet.
                </p>
              ) : (
                <>
                  <p className="hint">
                    {team.partners.length === 1
                      ? 'Workout Pair'
                      : 'Workout Trio'}
                  </p>

                  <div
                    className="stack"
                    style={{
                      gap: '8px',
                      marginTop: '12px',
                    }}
                  >
                    {team.partners.map((partner) => (
                      <div
                        key={partner.id}
                        style={{
                          padding: '12px',
                          borderRadius: '8px',
                          border:
                            '1px solid rgba(128, 128, 128, 0.2)',
                        }}
                      >
                        <strong>{partner.name}</strong>

                        <div className="hint">
                          Workout Partner
                        </div>
                      </div>
                    ))}
                  </div>

                  <p
                    className="hint"
                    style={{ marginTop: '12px' }}
                  >
                    Keep each other accountable and
                    complete your assigned workouts.
                  </p>
                </>
              )}
            </div>
          ))}

        <button
          type="button"
          className="btn btn-plain btn-block"
          onClick={refreshPartners}
          disabled={loadingPartners}
          style={{ marginTop: '12px' }}
        >
          {loadingPartners
            ? 'Refreshing…'
            : 'Refresh Workout Partners'}
        </button>

        <p
          className="hint"
          style={{ marginTop: '10px' }}
        >
          Previously assigned workouts retain their
          original workout group, even if your coach
          changes your current partners.
        </p>
      </section>

      {loading && (
        <p className="loading">Loading…</p>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {!loading &&
        !error &&
        workouts.length === 0 && (
          <div className="empty">
            <p>
              No workouts yet. When your coach assigns
              one, it shows up here.
            </p>
          </div>
        )}

      {todo.length > 0 && (
        <>
          <h2 className="section-title">To do</h2>

          <div className="list">
            {todo.map((w) => (
              <WorkoutRow
                key={w.id}
                workout={w}
                to={`/workouts/${w.id}`}
              />
            ))}
          </div>
        </>
      )}

      {done.length > 0 && (
        <>
          <h2 className="section-title">Submitted</h2>

          <div className="list">
            {done.map((w) => (
              <WorkoutRow
                key={w.id}
                workout={w}
                to={`/workouts/${w.id}`}
              />
            ))}
          </div>
        </>
      )}
    </AppShell>
  )
}
