
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import AppShell from '../../components/AppShell.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { apiRequest } from '../../services/api'
import {
  getMuscleGroups,
  getExerciseOptions,
  createWorkoutsForGroups,
} from '../../services/workouts'
import {
  getWorkoutTemplate,
  saveWorkoutTemplate,
  updateWorkoutTemplate,
} from '../../services/WorkoutTemplates'

const emptyTargets = () => ({
  minSets: '',
  minReps: '',
  minWeight: '',
})

function validMinimum(value, integer, allowZero = false) {
  if (value === '') return true

  const number = Number(value)

  return (
    Number.isFinite(number) &&
    (allowZero ? number >= 0 : number > 0) &&
    (!integer || Number.isInteger(number))
  )
}

export default function AssignMuscleGroups() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()

  const templateToUse = searchParams.get('template')
  const templateToEdit = searchParams.get('editTemplate')
  const templateId = templateToEdit || templateToUse

  const [students, setStudents] = useState([])
  const [workoutGroups, setWorkoutGroups] = useState([])
  const [pairingVersion, setPairingVersion] = useState(0)
  const [selectedGroupIndexes, setSelectedGroupIndexes] = useState([])
  const [muscleGroups, setMuscleGroups] = useState([])
  const [selectedGroups, setSelectedGroups] = useState([])
  const [date, setDate] = useState('')

  const [selectionMode, setSelectionMode] = useState('student')
  const [exerciseOptions, setExerciseOptions] = useState({})
  const [assignedExercises, setAssignedExercises] = useState({})

  const [templateName, setTemplateName] = useState('')
  const [coachInstructions, setCoachInstructions] = useState('')
  const [loadedTemplateId, setLoadedTemplateId] = useState(null)

  const [loading, setLoading] = useState(true)
  const [loadingExercises, setLoadingExercises] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  // Load workout groups, muscle groups and optional template.
  useEffect(() => {
    if (!user) return

    let active = true

    async function load() {
      setLoading(true)
      setError('')
      setStatus('')
      setLoadedTemplateId(null)
      setStudents([])
      setWorkoutGroups([])
      setPairingVersion(0)
      setSelectedGroupIndexes([])

      try {
        const [pairingData, groupList] = await Promise.all([
          apiRequest('/coach/pairs'),
          getMuscleGroups(),
        ])

        const studentList = pairingData.students || []

        if (!active) return

        setStudents(
          [...studentList].sort((a, b) =>
            (a.name || '').localeCompare(b.name || '')
          )
        )

        setWorkoutGroups(pairingData.groups || [])
        setPairingVersion(pairingData.version)
        setMuscleGroups(groupList)

        if (templateId) {
          const template = await getWorkoutTemplate(templateId)

          if (!active) return

          if (!template || template.coachId !== user.uid) {
            throw new Error('Template not found or access denied.')
          }

          setTemplateName(template.name || '')
          setCoachInstructions(template.coachInstructions || '')
          setSelectedGroups(template.muscleGroups || [])
          setSelectionMode(
            template.exerciseSelectionMode || 'student'
          )

          const restored = {}

          for (const [group, exercises] of Object.entries(
            template.assignedExercises || {}
          )) {
            restored[group] = exercises.map((exercise) => ({
              exerciseName: exercise.exerciseName,
              minSets: exercise.minSets ?? '',
              minReps: exercise.minReps ?? '',
              minWeight: exercise.minWeight ?? '',
            }))
          }

          setAssignedExercises(restored)
          setLoadedTemplateId(templateId)
        } else {
          setTemplateName('')
          setSelectedGroups([])
          setSelectionMode('student')
          setAssignedExercises({})
          setCoachInstructions('')
        }

        setSelectedGroupIndexes([])
        setDate('')
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    load()

    return () => {
      active = false
    }
  }, [user, templateId])

  // Load exercise library when coach selects exercises.
  useEffect(() => {
    if (
      loading ||
      selectionMode !== 'coach' ||
      selectedGroups.length === 0
    ) {
      setLoadingExercises(false)
      return
    }

    let active = true
    setLoadingExercises(true)

    getExerciseOptions(selectedGroups)
      .then((options) => {
        if (active) setExerciseOptions(options)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoadingExercises(false)
      })

    return () => {
      active = false
    }
  }, [loading, selectionMode, selectedGroups])

  // Create a lookup for athlete names.
  const studentsById = new Map(
    students.map((student) => [student.id, student])
  )

  // Keep original group indexes and exclude invalid groups.
  const availableWorkoutGroups = workoutGroups
    .map((group, index) => ({
      ...group,
      index,
    }))
    .filter(
      (group) =>
        Array.isArray(group.studentIds) &&
        group.studentIds.length >= 2 &&
        group.studentIds.length <= 3 &&
        new Set(group.studentIds).size === group.studentIds.length &&
        group.studentIds.every((id) => studentsById.has(id))
    )

  const availableGroupIndexes = availableWorkoutGroups.map(
    (group) => group.index
  )

  const invalidGroupCount =
    workoutGroups.length - availableWorkoutGroups.length

  // Determine which athletes belong to valid workout groups.
  const assignedStudentIds = new Set(
    availableWorkoutGroups.flatMap(
      (group) => group.studentIds
    )
  )

  const unassignedStudents = students.filter(
    (student) => !assignedStudentIds.has(student.id)
  )

  // Count athletes in the currently selected groups.
  const selectedAthleteCount = new Set(
    availableWorkoutGroups
      .filter((group) =>
        selectedGroupIndexes.includes(group.index)
      )
      .flatMap((group) => group.studentIds)
  ).size

  function toggle(setter, value) {
    setter((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value]
    )
  }

  function selectAllWorkoutGroups() {
    setSelectedGroupIndexes(availableGroupIndexes)
  }

  function deselectAllWorkoutGroups() {
    setSelectedGroupIndexes([])
  }

  function toggleExercise(group, exerciseName) {
    setAssignedExercises((current) => {
      const exercises = current[group] || []

      const exists = exercises.some(
        (item) => item.exerciseName === exerciseName
      )

      return {
        ...current,
        [group]: exists
          ? exercises.filter(
              (item) => item.exerciseName !== exerciseName
            )
          : [
              ...exercises,
              { exerciseName, ...emptyTargets() },
            ],
      }
    })
  }

  function updateTarget(group, exerciseName, field, value) {
    setAssignedExercises((current) => ({
      ...current,
      [group]: (current[group] || []).map((exercise) =>
        exercise.exerciseName === exerciseName
          ? { ...exercise, [field]: value }
          : exercise
      ),
    }))
  }

  // Validate workout configuration independently of date/groups.
  function buildWorkoutConfiguration() {
    if (selectedGroups.length === 0) {
      throw new Error('Pick at least one muscle group.')
    }

    if (selectionMode !== 'coach') {
      return {
        muscleGroups: selectedGroups,
        exerciseSelectionMode: 'student',
        assignedExercises: {},
        coachInstructions: coachInstructions.trim(),
      }
    }

    if (loadingExercises) {
      throw new Error('Wait for the exercise library to load.')
    }

    const prescribed = {}

    for (const group of selectedGroups) {
      const exercises = assignedExercises[group] || []

      if (exercises.length === 0) {
        throw new Error(
          `Select at least one exercise for ${group}.`
        )
      }

      for (const exercise of exercises) {
        if (
          !validMinimum(exercise.minSets, true) ||
          !validMinimum(exercise.minReps, true) ||
          !validMinimum(exercise.minWeight, false, true)
        ) {
          throw new Error(
            `Check the minimum targets for ${exercise.exerciseName}.`
          )
        }
      }

      prescribed[group] = exercises.map((exercise) => ({
        exerciseName: exercise.exerciseName,
        minSets:
          exercise.minSets === ''
            ? null
            : Number(exercise.minSets),
        minReps:
          exercise.minReps === ''
            ? null
            : Number(exercise.minReps),
        minWeight:
          exercise.minWeight === ''
            ? null
            : Number(exercise.minWeight),
      }))
    }

    return {
      muscleGroups: selectedGroups,
      exerciseSelectionMode: 'coach',
      assignedExercises: prescribed,
      coachInstructions: coachInstructions.trim(),
    }
  }

  // Save a new template or update an existing template.
  // This does not create workout assignments.
  async function handleSaveTemplate() {
    setError('')
    setStatus('')

    if (!templateName.trim()) {
      setError('Enter a template name.')
      return
    }

    if (saving) return

    let configuration

    try {
      configuration = buildWorkoutConfiguration()
    } catch (err) {
      setError(err.message)
      return
    }

    setSaving(true)

    try {
      const templateData = {
        coachId: user.uid,
        name: templateName.trim(),
        ...configuration,
      }

      if (templateToEdit) {
        if (loadedTemplateId !== templateToEdit) {
          throw new Error('Template has not finished loading.')
        }

        await updateWorkoutTemplate(
          templateToEdit,
          user.uid,
          templateData
        )

        setStatus('Template updated successfully.')
      } else {
        await saveWorkoutTemplate(templateData)
        setStatus('Template saved successfully.')
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  // Assign a workout to the selected workout groups.
  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setStatus('')

    if (saving) return

    if (templateId && loadedTemplateId !== templateId) {
      setError('Template has not finished loading.')
      return
    }

    if (!date) {
      setError('Pick a workout date.')
      return
    }

    if (selectedGroupIndexes.length === 0) {
      setError('Pick at least one workout group.')
      return
    }

    if (
      selectedGroupIndexes.some(
        (index) => !availableGroupIndexes.includes(index)
      )
    ) {
      setError('One or more selected workout groups are invalid.')
      return
    }

    let configuration

    try {
      configuration = buildWorkoutConfiguration()
    } catch (err) {
      setError(err.message)
      return
    }

    setSaving(true)

    try {
      const result = await createWorkoutsForGroups({
        groupIndexes: selectedGroupIndexes,
        pairingVersion,
        date,
        ...configuration,
      })

      setStatus(
        `Workout successfully assigned to ${result.groupCount} group(s) (${result.count} athletes).`
      )

      setDate('')
      setSelectedGroupIndexes([])
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppShell backTo="/coach/create">
      <h1 className="page-title">
        {templateToEdit
          ? 'Edit Workout Template'
          : templateToUse
            ? 'Use Workout Template'
            : 'Create Workout'}
      </h1>

      <p className="page-sub">
        {templateToEdit
          ? 'Update your saved workout or assign it to workout groups.'
          : 'Assign workout groups, muscle groups, and exercise requirements.'}
      </p>

      {loading ? (
        <p className="loading">Loading…</p>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          {templateId && loadedTemplateId === templateId && (
            <div className="notice">
              Loaded template: {templateName}
            </div>
          )}

          <h2 className="section-title">Workout Details</h2>

          <section className="sheet">
            <div className="field">
              <label htmlFor="workout-date">
                Workout Date
              </label>

              <input
                id="workout-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </section>

          <h2 className="section-title">
            Select Workout Groups
          </h2>

          <p className="hint">
            Every athlete in a selected group will receive
            the same workout requirements and complete
            their workout individually.
          </p>

          {availableWorkoutGroups.length === 0 ? (
            <div className="empty">
              <p>
                No valid workout groups are available.
                Create and save workout groups before
                assigning a workout.
              </p>

              <Link
                to="/coach/pairs"
                className="btn btn-plain btn-block"
                style={{ marginTop: '12px' }}
              >
                Manage Workout Pairs
              </Link>
            </div>
          ) : (
            <>
              <div
                className="stack"
                style={{
                  gap: '10px',
                  marginBottom: '12px',
                }}
              >
                <button
                  type="button"
                  className="btn btn-plain btn-block"
                  onClick={selectAllWorkoutGroups}
                  disabled={
                    saving ||
                    selectedGroupIndexes.length ===
                      availableWorkoutGroups.length
                  }
                >
                  Select All Groups
                </button>

                <button
                  type="button"
                  className="btn btn-plain btn-block"
                  onClick={deselectAllWorkoutGroups}
                  disabled={
                    saving ||
                    selectedGroupIndexes.length === 0
                  }
                >
                  Deselect All Groups
                </button>
              </div>

              <div
                className="stack"
                style={{ gap: '10px' }}
              >
                {availableWorkoutGroups.map((group) => (
                  <label
                    className="choice choice-row"
                    key={group.index}
                  >
                    <input
                      type="checkbox"
                      checked={selectedGroupIndexes.includes(
                        group.index
                      )}
                      disabled={saving}
                      onChange={() =>
                        toggle(
                          setSelectedGroupIndexes,
                          group.index
                        )
                      }
                    />

                    <span>
                      <strong>
                        Group {group.index + 1}
                        {' — '}
                        {group.studentIds.length === 3
                          ? 'Trio'
                          : 'Pair'}
                      </strong>

                      <span className="row-sub">
                        {group.studentIds
                          .map(
                            (id) =>
                              studentsById.get(id)?.name ||
                              'Unknown athlete'
                          )
                          .join(' & ')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              <p
                className="hint"
                style={{ marginTop: '12px' }}
              >
                {selectedGroupIndexes.length} of{' '}
                {availableWorkoutGroups.length} groups selected
                {' — '}
                {selectedAthleteCount} athlete(s)
              </p>

              <Link
                to="/coach/pairs"
                className="btn btn-plain btn-block"
                style={{ marginTop: '12px' }}
              >
                Manage Workout Pairs
              </Link>
            </>
          )}

          {invalidGroupCount > 0 && (
            <div
              className="notice"
              style={{ marginTop: '12px' }}
            >
              {invalidGroupCount} saved group(s) are unavailable.
              Update your workout groups before assigning
              workouts to them.
            </div>
          )}

          {unassignedStudents.length > 0 && (
            <section
              className="sheet"
              style={{ marginTop: '12px' }}
            >
              <strong>Unassigned Athletes</strong>

              <p className="hint">
                These athletes are not in a valid workout group
                and will not receive this workout.
              </p>

              {unassignedStudents.map((student) => (
                <p key={student.id}>
                  {student.name}
                </p>
              ))}
            </section>
          )}

          <h2 className="section-title">
            Select Muscle Groups
          </h2>

          <div className="chips">
            {muscleGroups.map((group) => (
              <label key={group} className="choice">
                <input
                  type="checkbox"
                  checked={selectedGroups.includes(group)}
                  onChange={() =>
                    toggle(setSelectedGroups, group)
                  }
                />

                <span>{group}</span>
              </label>
            ))}
          </div>

          <p
            className="hint"
            style={{ marginTop: '12px' }}
          >
            {selectedGroups.length} muscle group(s) selected
          </p>

          <h2 className="section-title">
            Exercise Selection
          </h2>

          <div className="stack" style={{ gap: '10px' }}>
            <label className="choice choice-row">
              <input
                type="radio"
                name="exercise-selection"
                checked={selectionMode === 'student'}
                onChange={() =>
                  setSelectionMode('student')
                }
              />

              <span>
                <strong>Student's Choice</strong>

                <span className="row-sub">
                  Students select their own exercises.
                </span>
              </span>
            </label>

            <label className="choice choice-row">
              <input
                type="radio"
                name="exercise-selection"
                checked={selectionMode === 'coach'}
                onChange={() =>
                  setSelectionMode('coach')
                }
              />

              <span>
                <strong>Coach's Choice</strong>

                <span className="row-sub">
                  Assign required exercises and minimum targets.
                </span>
              </span>
            </label>
          </div>

          {selectionMode === 'coach' && (
            <>
              <h2 className="section-title">
                Required Exercises
              </h2>

              {selectedGroups.length === 0 && (
                <p className="hint">
                  Select a muscle group first.
                </p>
              )}

              {loadingExercises && (
                <p className="loading">
                  Loading exercises…
                </p>
              )}

              {!loadingExercises &&
                selectedGroups.map((group) => (
                  <details
                    key={group}
                    className="group"
                    open
                  >
                    <summary>
                      <span className="group-name">
                        {group}
                      </span>

                      <span className="count">
                        {(assignedExercises[group] || []).length}{' '}
                        selected
                      </span>
                    </summary>

                    <div className="group-body">
                      {(exerciseOptions[group] || []).length ===
                        0 && (
                        <p className="hint">
                          No exercises in the library for
                          this group.
                        </p>
                      )}

                      {(exerciseOptions[group] || []).map(
                        (name) => {
                          const selected = (
                            assignedExercises[group] || []
                          ).find(
                            (item) =>
                              item.exerciseName === name
                          )

                          return (
                            <div
                              key={`${group}-${name}`}
                              className="exercise"
                            >
                              <label className="choice choice-row">
                                <input
                                  type="checkbox"
                                  checked={!!selected}
                                  onChange={() =>
                                    toggleExercise(group, name)
                                  }
                                />

                                <span>{name}</span>
                              </label>

                              {selected && (
                                <>
                                  <p className="hint">
                                    Optional minimum requirements
                                  </p>

                                  <div className="metrics">
                                    {[
                                      {
                                        field: 'minSets',
                                        label: 'Min. sets',
                                        step: '1',
                                        min: '1',
                                      },
                                      {
                                        field: 'minReps',
                                        label: 'Min. reps',
                                        step: '1',
                                        min: '1',
                                      },
                                      {
                                        field: 'minWeight',
                                        label: 'Min. lbs',
                                        step: 'any',
                                        min: '0',
                                      },
                                    ].map((target) => (
                                      <label key={target.field}>
                                        {target.label}

                                        <input
                                          type="number"
                                          inputMode={
                                            target.step === 'any'
                                              ? 'decimal'
                                              : 'numeric'
                                          }
                                          min={target.min}
                                          step={target.step}
                                          placeholder="—"
                                          value={
                                            selected[target.field]
                                          }
                                          onChange={(e) =>
                                            updateTarget(
                                              group,
                                              name,
                                              target.field,
                                              e.target.value
                                            )
                                          }
                                        />
                                      </label>
                                    ))}
                                  </div>

                                  <p className="hint">
                                    Leave blank for no minimum.
                                  </p>
                                </>
                              )}
                            </div>
                          )
                        }
                      )}
                    </div>
                  </details>
                ))}
            </>
          )}

          <h2 className="section-title">
            Coach Instructions
          </h2>

          <section className="sheet">
            <div className="field">
              <label htmlFor="coach-instructions">
                Instructions (Optional)
              </label>

              <textarea
                id="coach-instructions"
                rows={6}
                placeholder={
                  'Explain the workout, add technique tips, or paste a video link...'
                }
                value={coachInstructions}
                onChange={(e) =>
                  setCoachInstructions(e.target.value)
                }
                style={{
                  width: '100%',
                  resize: 'vertical',
                  font: 'inherit',
                  boxSizing: 'border-box',
                }}
              />

              <p className="hint">
                Students will see these instructions before
                completing their workout. You can include
                video links as well as written explanations.
              </p>
            </div>
          </section>

          <h2 className="section-title">
            Save Workout Template
          </h2>

          <section className="sheet">
            <div className="field">
              <label htmlFor="template-name">
                Template Name
              </label>

              <input
                id="template-name"
                type="text"
                placeholder="e.g. Upper Body Strength"
                value={templateName}
                onChange={(e) =>
                  setTemplateName(e.target.value)
                }
              />
            </div>

            <p className="hint">
              Saving a template does not assign a workout.
              You can reuse it whenever you want.
            </p>

            <button
              type="button"
              className="btn btn-plain btn-block"
              disabled={
                saving ||
                loadingExercises ||
                (!!templateId &&
                  loadedTemplateId !== templateId)
              }
              onClick={handleSaveTemplate}
              style={{ marginTop: '12px' }}
            >
              {saving
                ? 'Saving…'
                : templateToEdit
                  ? 'Update Template'
                  : 'Save as Template'}
            </button>
          </section>

          <div className="actionbar">
            {error && (
              <p className="alert" role="alert">
                {error}
              </p>
            )}

            {status && (
              <p className="notice" role="status">
                {status}
              </p>
            )}

            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={
                saving ||
                loadingExercises ||
                selectedGroupIndexes.length === 0 ||
                (!!templateId &&
                  loadedTemplateId !== templateId)
              }
            >
              {saving
                ? 'Creating…'
                : 'Assign Workout to Groups'}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  )
}
