import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../../components/AppShell.jsx'
import { apiRequest } from '../../services/api'

export default function ManagePairs() {
  const [students, setStudents] = useState([])
  const [groups, setGroups] = useState([])
  const [teamName, setTeamName] = useState('')
  const [version, setVersion] = useState(0)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [hasChanges, setHasChanges] = useState(false)

  const [showEditor, setShowEditor] = useState(false)
  const [editingIndex, setEditingIndex] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])

  // Load the team's athletes and existing pairs.
  async function loadPairs() {
    setLoading(true)
    setError('')
    setMessage('')

    try {
      const data = await apiRequest('/coach/pairs')

      const roster = data.students || []
      const validIds = new Set(roster.map(student => student.id))

      // Remove athletes who are no longer on the team.
      const cleanedGroups = (data.groups || [])
        .map(group => ({
          studentIds: group.studentIds.filter(id =>
            validIds.has(id)
          )
        }))
        .filter(group => group.studentIds.length >= 2)

      setStudents(roster)
      setGroups(cleanedGroups)
      setTeamName(data.teamName || '')
      setVersion(data.version || 0)

      setHasChanges(
        JSON.stringify(cleanedGroups) !==
        JSON.stringify(data.groups || [])
      )

      setShowEditor(false)
      setEditingIndex(null)
      setSelectedIds([])

    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPairs()
  }, [])

  const assignedIds = new Set(
    groups.flatMap(group => group.studentIds)
  )

  const unassignedStudents = students.filter(
    student => !assignedIds.has(student.id)
  )

  function getStudentName(id) {
    return students.find(student => student.id === id)?.name
      || 'Unknown athlete'
  }

  function updateGroups(newGroups) {
    setGroups(newGroups)
    setHasChanges(true)
    setMessage('')
    setError('')
  }

  // Automatically generate random pairs.
  function generatePairs() {
    if (students.length < 2) {
      setError('At least two athletes are required.')
      return
    }

    if (
      groups.length > 0 &&
      !window.confirm(
        'Replace all current workout pairs with new random pairs?'
      )
    ) {
      return
    }

    const shuffled = students.map(student => student.id)

    // Fisher-Yates shuffle.
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))

      ;[shuffled[i], shuffled[j]] = [
        shuffled[j],
        shuffled[i]
      ]
    }

    const newGroups = []

    while (shuffled.length > 0) {
      // Create a group of three when necessary.
      const size = shuffled.length === 3 ? 3 : 2

      newGroups.push({
        studentIds: shuffled.splice(0, size)
      })
    }

    updateGroups(newGroups)
    closeEditor()
  }

  // Open the manual pairing editor.
  function createPair() {
    setEditingIndex(null)
    setSelectedIds([])
    setShowEditor(true)
    setError('')
    setMessage('')
  }

  // Edit an existing pair.
  function editPair(index) {
    setEditingIndex(index)
    setSelectedIds([...groups[index].studentIds])
    setShowEditor(true)
    setError('')
    setMessage('')
  }

  function closeEditor() {
    setShowEditor(false)
    setEditingIndex(null)
    setSelectedIds([])
  }

  // Athletes already assigned to another group
  // cannot be selected.
  const unavailableIds = new Set(
    groups
      .filter((group, index) => index !== editingIndex)
      .flatMap(group => group.studentIds)
  )

  const availableStudents = students.filter(
    student => !unavailableIds.has(student.id)
  )

  function toggleStudent(id) {
    if (selectedIds.includes(id)) {
      setSelectedIds(current =>
        current.filter(studentId => studentId !== id)
      )
      return
    }

    if (selectedIds.length >= 3) {
      return
    }

    setSelectedIds(current => [...current, id])
  }

  // Apply manual changes locally before saving.
  function applyPair() {
    if (selectedIds.length < 2 || selectedIds.length > 3) {
      setError('Select two or three athletes.')
      return
    }

    const newGroup = {
      studentIds: [...selectedIds]
    }

    if (editingIndex === null) {
      updateGroups([...groups, newGroup])
    } else {
      updateGroups(
        groups.map((group, index) =>
          index === editingIndex ? newGroup : group
        )
      )
    }

    closeEditor()
  }

  function removePair(index) {
    if (!window.confirm('Remove this workout pair?')) {
      return
    }

    updateGroups(
      groups.filter((group, i) => i !== index)
    )

    closeEditor()
  }

  function clearPairs() {
    if (!window.confirm('Remove all workout pairs?')) {
      return
    }

    updateGroups([])
    closeEditor()
  }

  // Save the complete pairing configuration.
  async function savePairs() {
    setSaving(true)
    setError('')
    setMessage('')

    try {
      const data = await apiRequest('/coach/pairs', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          groups,
          version
        })
      })

      setGroups(data.groups)
      setVersion(data.version)
      setHasChanges(false)
      setMessage('Workout pairs saved successfully.')

    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  function refreshPairs() {
    if (
      hasChanges &&
      !window.confirm('Discard your unsaved changes?')
    ) {
      return
    }

    loadPairs()
  }

  return (
    <AppShell>
      <Link
        to="/coach/create"
        className="btn btn-plain"
      >
        Back to Athletes
      </Link>

      <h1 className="page-title">
        Manage Workout Pairs
      </h1>

      <p className="page-sub">
        Create workout partners to improve athlete
        accountability.
      </p>

      {loading ? (
        <p className="loading">
          Loading workout pairs…
        </p>
      ) : (
        <>
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}

          {message && (
            <p
              role="status"
              style={{
                color: '#166534',
                background: '#dcfce7',
                padding: '12px',
                borderRadius: '8px'
              }}
            >
              {message}
            </p>
          )}

          <section
            className="sheet"
            style={{ marginBottom: '16px' }}
          >
            <h2 style={{ marginTop: 0 }}>
              {teamName || 'Your Team'}
            </h2>

            <p>Total athletes: {students.length}</p>
            <p>Assigned athletes: {assignedIds.size}</p>
            <p>
              Unassigned athletes: {unassignedStudents.length}
            </p>

            <p style={{ marginBottom: 0 }}>
              Workout groups: {groups.length}
            </p>
          </section>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={generatePairs}
            disabled={saving || students.length < 2}
          >
            Automatically Generate Pairs
          </button>

          <button
            type="button"
            className="btn btn-plain btn-block"
            style={{ marginTop: '10px' }}
            onClick={createPair}
            disabled={saving || unassignedStudents.length < 2}
          >
            + Create Manual Pair
          </button>

          {showEditor && (
            <section
              className="sheet"
              style={{ marginTop: '16px' }}
            >
              <h2 style={{ marginTop: 0 }}>
                {editingIndex === null
                  ? 'Create Workout Pair'
                  : 'Edit Workout Pair'}
              </h2>

              <p className="hint">
                Select two or three athletes.
              </p>

              <p>
                Selected: {selectedIds.length}/3
              </p>

              {availableStudents.map(student => (
                <label
                  key={student.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 0'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(student.id)}
                    disabled={
                      saving ||
                      (
                        selectedIds.length >= 3 &&
                        !selectedIds.includes(student.id)
                      )
                    }
                    onChange={() => toggleStudent(student.id)}
                  />

                  {student.name}
                </label>
              ))}

              <button
                type="button"
                className="btn btn-primary btn-block"
                style={{ marginTop: '12px' }}
                onClick={applyPair}
                disabled={saving || selectedIds.length < 2}
              >
                Apply Pair
              </button>

              <button
                type="button"
                className="btn btn-plain btn-block"
                style={{ marginTop: '8px' }}
                onClick={closeEditor}
              >
                Cancel
              </button>
            </section>
          )}

          <h2 className="section-title">
            Current Pairs
          </h2>

          {groups.length === 0 && (
            <div className="empty">
              <p>No workout pairs have been created yet.</p>
            </div>
          )}

          {groups.map((group, index) => (
            <section
              key={index}
              className="sheet"
              style={{ marginBottom: '12px' }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px'
                }}
              >
                <strong>
                  {group.studentIds.length === 3
                    ? 'Group'
                    : 'Pair'} {index + 1}
                </strong>

                <div
                  style={{
                    display: 'flex',
                    gap: '8px'
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-plain"
                    onClick={() => editPair(index)}
                    disabled={saving}
                  >
                    Edit
                  </button>

                  <button
                    type="button"
                    className="btn btn-plain"
                    style={{ color: '#dc2626' }}
                    onClick={() => removePair(index)}
                    disabled={saving}
                  >
                    Remove
                  </button>
                </div>
              </div>

              {group.studentIds.map(id => (
                <p key={id} style={{ marginBottom: '4px' }}>
                  {getStudentName(id)}
                </p>
              ))}
            </section>
          ))}

          <h2 className="section-title">
            Unassigned Athletes
          </h2>

          <section className="sheet">
            {unassignedStudents.length === 0 ? (
              <p style={{ margin: 0 }}>
                {students.length === 0
                  ? 'No athletes on this team yet.'
                  : 'All athletes have been assigned.'}
              </p>
            ) : (
              unassignedStudents.map(student => (
                <p key={student.id}>
                  {student.name}
                </p>
              ))
            )}
          </section>

          {hasChanges && (
            <p
              style={{
                color: '#92400e',
                background: '#fef3c7',
                padding: '12px',
                borderRadius: '8px'
              }}
            >
              You have unsaved changes.
            </p>
          )}

          <button
            type="button"
            className="btn btn-primary btn-block"
            style={{ marginTop: '16px' }}
            onClick={savePairs}
            disabled={saving || !hasChanges || showEditor}
          >
            {saving ? 'Saving…' : 'Save Workout Pairs'}
          </button>

          <button
            type="button"
            className="btn btn-plain btn-block"
            style={{ marginTop: '10px' }}
            onClick={refreshPairs}
            disabled={saving}
          >
            Refresh Pairs
          </button>

          {groups.length > 0 && (
            <button
              type="button"
              className="btn btn-plain btn-block"
              style={{
                marginTop: '10px',
                color: '#dc2626'
              }}
              onClick={clearPairs}
              disabled={saving}
            >
              Clear All Pairs
            </button>
          )}
        </>
      )}
    </AppShell>
  )
}