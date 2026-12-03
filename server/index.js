
import express from 'express'
import { initializeApp, applicationDefault } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {getFirestore, FieldValue, Timestamp} from 'firebase-admin/firestore'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const useEmulators =
  process.env.USE_FIREBASE_EMULATORS === 'true'

if (useEmulators) {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8081'

  initializeApp({
    projectId: 'demo-bethelworkout'
  })

  console.log('Backend Firebase emulator mode enabled')
} else {
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST
  delete process.env.FIRESTORE_EMULATOR_HOST

  initializeApp({
    credential: applicationDefault(),
    projectId: 'bethelworkoutapp'
  })
}

const adminAuth = getAuth()
const adminDb = getFirestore()

const app = express()
const PORT = process.env.PORT || 3001

const INVITATION_RATE_LIMIT = 45
const INVITATION_WINDOW_MS = 60 * 60 * 1000

app.use(express.json())

// --------------------------------------------------
// Authentication middleware
// --------------------------------------------------

async function requireAuthenticatedUser(req, res, next) {
  const authorization = req.headers.authorization || ''

  if (!authorization.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required'
    })
  }

  try {
    const token = authorization.slice(7)
    req.authUser = await adminAuth.verifyIdToken(token)
    next()
  } catch (error) {
    console.error('Authentication failed:', error.message)

    return res.status(401).json({
      error: 'Invalid authentication token'
    })
  }
}

async function requireCoach(req, res, next) {
  const authorization = req.headers.authorization || ''

  if (!authorization.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Authentication required'
    })
  }

  try {
    const token = authorization.slice(7)
    const decodedToken = await adminAuth.verifyIdToken(token)

    if (decodedToken.role !== 'coach') {
      return res.status(403).json({
        error: 'Only coaches can access this endpoint'
      })
    }

    req.coachId = decodedToken.uid
    next()
  } catch (error) {
    console.error('Coach authentication failed:', error.message)

    return res.status(401).json({
      error: 'Invalid authentication token'
    })
  }
}

// --------------------------------------------------
// Health and testing
// --------------------------------------------------

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'BethelWorkout backend is running!'
  })
})

app.get('/api/coach/test', requireCoach, (req, res) => {
  res.json({
    status: 'ok',
    message: 'Coach authentication successful!',
    coachId: req.coachId
  })
})

// --------------------------------------------------
// Coach team
// --------------------------------------------------

app.get('/api/coach/my-team', requireCoach, async (req, res) => {
  try {
    const snapshot = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    if (snapshot.empty) {
      return res.status(404).json({
        error: 'No team assigned to this coach'
      })
    }

    if (snapshot.size !== 1) {
      return res.status(409).json({
        error: 'Coach must belong to exactly one team'
      })
    }

    const teamDoc = snapshot.docs[0]

    return res.json({
      teamId: teamDoc.id,
      teamName: teamDoc.data().name
    })
  } catch (error) {
    console.error('Error retrieving coach team:', error)

    return res.status(500).json({
      error: 'Unable to retrieve coach team'
    })
  }
})

// --------------------------------------------------
// Coach creates athlete invitation
// --------------------------------------------------

app.post('/api/coach/invitations', requireCoach, async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string'
      ? req.body.name.trim()
      : ''

    const email = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : ''

    if (
      !name ||
      name.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254
    ) {
      return res.status(400).json({
        error: 'Enter a valid athlete name and email address'
      })
    }

    const teamsSnapshot = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    if (teamsSnapshot.size !== 1) {
      return res.status(409).json({
        error: 'Coach must belong to exactly one team'
      })
    }

    const teamDoc = teamsSnapshot.docs[0]

    // Check whether the email belongs to a coach.
    let existingAuthUser = null

    try {
      existingAuthUser = await adminAuth.getUserByEmail(email)
    } catch (error) {
      if (error.code !== 'auth/user-not-found') {
        throw error
      }
    }

    if (existingAuthUser?.customClaims?.role === 'coach') {
      return res.status(409).json({
        error: 'Coach accounts cannot be invited as athletes'
      })
    }

    const usersQuery = adminDb
      .collection('users')
      .where('email', '==', email)

    const invitationsQuery = adminDb
      .collection('invitations')
      .where('email', '==', email)

    // Both coaches use the same invitation ID for this
    // combination of email address and team.
    const invitationId = createHash('sha256')
      .update(JSON.stringify([teamDoc.id, email]))
      .digest('hex')

    const invitationRef = adminDb
      .collection('invitations')
      .doc(invitationId)

    const rateLimitRef = adminDb
      .collection('invitationRateLimits')
      .doc(req.coachId)

    const result = await adminDb.runTransaction(async transaction => {
      const currentTeam = await transaction.get(teamDoc.ref)
      const usersSnapshot = await transaction.get(usersQuery)
      const invitationsSnapshot = await transaction.get(invitationsQuery)
      const existingInvitation = await transaction.get(invitationRef)
      const rateLimitDoc = await transaction.get(rateLimitRef)

      if (
        !currentTeam.exists ||
        !currentTeam.data().coachIds?.includes(req.coachId)
      ) {
        return {
          error: 'You are no longer a coach of this team',
          status: 403
        }
      }

      for (const userDoc of usersSnapshot.docs) {
        const user = userDoc.data()

        if (user.role === 'coach') {
          return {
            error: 'Coach accounts cannot be invited as athletes',
            status: 409
          }
        }

        if (
          user.role === 'student' &&
          user.teamIds?.includes(teamDoc.id)
        ) {
          return {
            error: 'This athlete is already a member of your team',
            status: 409
          }
        }
      }

      const now = Date.now()

      const rateLimit = rateLimitDoc.exists
        ? rateLimitDoc.data()
        : {}

      const windowStart = rateLimit.windowStart?.toMillis() || 0

      const windowExpired =
        now - windowStart >= INVITATION_WINDOW_MS

      const invitationCount = windowExpired
        ? 0
        : (rateLimit.count || 0)

      if (invitationCount >= INVITATION_RATE_LIMIT) {
        return {
          error: 'Invitation limit reached. Please try again later.',
          status: 429
        }
      }

      // Check existing invitations, including older invitations.
      const duplicateInvitation = invitationsSnapshot.docs.some(doc => {
        const invitation = doc.data()

        return (
          invitation.teamId === teamDoc.id &&
          invitation.status === 'pending' &&
          invitation.expiresAt?.toMillis() > now
        )
      })

      if (duplicateInvitation) {
        return {
          error: 'This athlete already has a pending invitation',
          status: 409
        }
      }

      const expiresAt = Timestamp.fromMillis(
        now + 48 * 60 * 60 * 1000
      )

      // Preserve accepted invitation records.
      if (
        existingInvitation.exists &&
        existingInvitation.data().status === 'accepted'
      ) {
        return {
          error: 'This invitation has already been accepted',
          status: 409
        }
      }

      transaction.set(invitationRef, {
        name,
        email,
        teamId: teamDoc.id,
        invitedBy: req.coachId,
        status: 'pending',
        createdAt: FieldValue.serverTimestamp(),
        expiresAt
      })

      transaction.set(rateLimitRef, {
        count: invitationCount + 1,
        windowStart: Timestamp.fromMillis(
          windowExpired ? now : windowStart
        ),
        updatedAt: FieldValue.serverTimestamp()
      })

      return { success: true }
    })

    if (result.error) {
      return res.status(result.status).json({
        error: result.error
      })
    }

    return res.status(201).json({
      message: 'Invitation saved successfully',
      email
    })

  } catch (error) {
    console.error('Error creating invitation:', error)

    return res.status(500).json({
      error: 'Unable to create invitation'
    })
  }
})

// --------------------------------------------------
// Coach views team athletes
// --------------------------------------------------

app.get(
  '/api/coach/teams/:teamId/students',
  requireCoach,
  async (req, res) => {
    try {
      const { teamId } = req.params

      const teamDoc = await adminDb
        .collection('teams')
        .doc(teamId)
        .get()

      if (!teamDoc.exists) {
        return res.status(404).json({
          error: 'Team not found'
        })
      }

      const team = teamDoc.data()

      if (
        !Array.isArray(team.coachIds) ||
        !team.coachIds.includes(req.coachId)
      ) {
        return res.status(403).json({
          error: 'You do not have access to this team'
        })
      }

      const snapshot = await adminDb
        .collection('users')
        .where('teamIds', 'array-contains', teamId)
        .get()

      const students = snapshot.docs
        .filter(doc => doc.data().role === 'student')
        .map(doc => ({
          id: doc.id,
          name: doc.data().name || '',
          email: doc.data().email || ''
        }))

      return res.json({ students })
    } catch (error) {
      console.error('Error retrieving team athletes:', error)

      return res.status(500).json({
        error: 'Unable to retrieve team athletes'
      })
    }
  }
)

// --------------------------------------------------
// Coach assigns workouts
// --------------------------------------------------

app.post('/api/coach/workouts', requireCoach, async (req, res) => {
  try {
    const {
      groupIndexes,
      pairingVersion,
      date,
      muscleGroups,
      exerciseSelectionMode = 'student',
      assignedExercises = {},
      coachInstructions = ''
    } = req.body || {}

    // Validate workout group selection.
    if (
      !Array.isArray(groupIndexes) ||
      groupIndexes.length === 0 ||
      groupIndexes.length > 100 ||
      groupIndexes.some(index =>
        !Number.isSafeInteger(index) ||
        index < 0 ||
        index >= 100
      ) ||
      new Set(groupIndexes).size !== groupIndexes.length
    ) {
      return res.status(400).json({
        error: 'Select valid workout groups'
      })
    }

    // Validate the pairing version.
    if (
      !Number.isSafeInteger(pairingVersion) ||
      pairingVersion < 0
    ) {
      return res.status(400).json({
        error: 'Invalid pairing version'
      })
    }

    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({
        error: 'Enter a valid workout date'
      })
    }

    if (
      !Array.isArray(muscleGroups) ||
      muscleGroups.length === 0 ||
      muscleGroups.length > 30 ||
      muscleGroups.some(group =>
        typeof group !== 'string' ||
        !group.trim() ||
        group.length > 100
      )
    ) {
      return res.status(400).json({
        error: 'Select valid muscle groups'
      })
    }

    if (!['student', 'coach'].includes(exerciseSelectionMode)) {
      return res.status(400).json({
        error: 'Invalid exercise selection mode'
      })
    }

    if (
      typeof coachInstructions !== 'string' ||
      coachInstructions.length > 5000
    ) {
      return res.status(400).json({
        error: 'Invalid coach instructions'
      })
    }

    const validatedExercises = Object.create(null)

    if (exerciseSelectionMode === 'coach') {
      if (
        !assignedExercises ||
        typeof assignedExercises !== 'object' ||
        Array.isArray(assignedExercises)
      ) {
        return res.status(400).json({
          error: 'Invalid assigned exercises'
        })
      }

      for (const group of muscleGroups) {
        const exercises = assignedExercises[group]

        if (
          !Array.isArray(exercises) ||
          exercises.length === 0 ||
          exercises.length > 50
        ) {
          return res.status(400).json({
            error: `Select valid exercises for ${group}`
          })
        }

        const validated = []

        for (const exercise of exercises) {
          if (
            !exercise ||
            typeof exercise !== 'object' ||
            Array.isArray(exercise) ||
            typeof exercise.exerciseName !== 'string' ||
            !exercise.exerciseName.trim() ||
            exercise.exerciseName.length > 200
          ) {
            return res.status(400).json({
              error: `Invalid exercise for ${group}`
            })
          }

          const {
            exerciseName,
            minSets = null,
            minReps = null,
            minWeight = null
          } = exercise

          if (
            (minSets !== null &&
              (!Number.isInteger(minSets) || minSets <= 0)) ||

            (minReps !== null &&
              (!Number.isInteger(minReps) || minReps <= 0)) ||

            (minWeight !== null &&
              (!Number.isFinite(minWeight) || minWeight < 0))
          ) {
            return res.status(400).json({
              error: `Invalid minimum targets for ${exerciseName}`
            })
          }

          validated.push({
            exerciseName,
            minSets,
            minReps,
            minWeight
          })
        }

        validatedExercises[group] = validated
      }
    }


    // Find the authenticated coach's team.
    const teamsSnapshot = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    if (teamsSnapshot.size !== 1) {
      return res.status(409).json({
        error: 'Coach must belong to exactly one team'
      })
    }

    const teamRef = teamsSnapshot.docs[0].ref

    const pairingRef = teamRef
      .collection('pairing')
      .doc('current')

    const result = await adminDb.runTransaction(
      async transaction => {
        const teamDoc = await transaction.get(teamRef)

        if (
          !teamDoc.exists ||
          !teamDoc.data().coachIds?.includes(req.coachId)
        ) {
          return {
            error: 'You do not have access to this team',
            status: 403
          }
        }

        // Retrieve the saved workout groups.
const pairingDoc = await transaction.get(pairingRef)

if (!pairingDoc.exists) {
  return {
    status: 409,
    error: 'Create and save workout groups first'
  }
}

const pairing = pairingDoc.data()

// Prevent assignments using outdated groups.
if (pairing.version !== pairingVersion) {
  return {
    status: 409,
    error: 'Workout groups have changed. Refresh and try again.'
  }
}

const savedGroups = pairing.groups || []

// Verify that every selected group exists.
if (groupIndexes.some(index => index >= savedGroups.length)) {
  return {
    status: 400,
    error: 'One or more selected groups do not exist'
  }
}

const selectedGroups = groupIndexes.map(index =>
  savedGroups[index]
)

// Retrieve the athletes from the selected groups.
const uniqueStudentIds = [
  ...new Set(
    selectedGroups.flatMap(group => group.studentIds)
  )
]

if (
  uniqueStudentIds.length === 0 ||
  uniqueStudentIds.length > 300
) {
  return {
    status: 400,
    error: 'Invalid number of athletes'
  }
}

const studentRefs = uniqueStudentIds.map(id =>
  adminDb.collection('users').doc(id)
)

        const studentDocs = await transaction.getAll(
          ...studentRefs
        )

        // Verify every athlete belongs to the coach's team.
        for (const studentDoc of studentDocs) {
          const student = studentDoc.data()

          if (
            !studentDoc.exists ||
            student.role !== 'student' ||
            !Array.isArray(student.teamIds) ||
            !student.teamIds.includes(teamDoc.id)
          ) {
            return {
              error: 'One or more athletes are not on your team',
              status: 403
            }
          }
        }

        // Create a lookup of the verified athletes.
const studentsById = new Map(
  studentDocs.map(doc => [doc.id, doc.data()])
)

// Create individual workouts for each selected group.
for (const group of selectedGroups) {
  const groupAssignmentId = adminDb
    .collection('workouts')
    .doc().id

  const groupMemberIds = [...group.studentIds]

  const groupMemberNames = groupMemberIds.map(id =>
    studentsById.get(id).name || ''
  )

  for (const studentId of groupMemberIds) {
    const student = studentsById.get(studentId)

    const workoutRef = adminDb
      .collection('workouts')
      .doc()

    transaction.set(workoutRef, {
      coachId: req.coachId,
      teamId: teamDoc.id,
      studentId,
      studentName: student.name || '',
      groupAssignmentId,
      groupMemberIds,
      groupMemberNames,
      date,
      muscleGroups,
      exerciseSelectionMode,
      assignedExercises: Object.fromEntries(
        Object.entries(validatedExercises)
      ),
      status: 'pending',
      createdAt: FieldValue.serverTimestamp(),
      coachInstructions
    })
  }
}

return {
  count: studentDocs.length,
  groupCount: selectedGroups.length
}
      }
    )

    if (result.error) {
      return res.status(result.status).json({
        error: result.error
      })
    }

    return res.status(201).json({
      message: 'Workouts assigned successfully',
      count: result.count,
      groupCount: result.groupCount
    })

  } catch (error) {
    console.error('Error assigning workouts:', error)

    return res.status(500).json({
      error: 'Unable to assign workouts'
    })
  }
})

// --------------------------------------------------
// Athlete checks invitation
// --------------------------------------------------

app.get(
  '/api/student/invitation',
  requireAuthenticatedUser,
  async (req, res) => {
    try {
      const email = req.authUser.email?.trim().toLowerCase()

      if (!email || !req.authUser.email_verified) {
        return res.status(403).json({
          error: 'Your email address must be verified'
        })
      }

      const snapshot = await adminDb
        .collection('invitations')
        .where('email', '==', email)
        .where('status', '==', 'pending')
        .get()

      const validInvitations = snapshot.docs.filter(doc => {
        const expiresAt = doc.data().expiresAt
        return expiresAt?.toMillis() > Date.now()
      })

      if (validInvitations.length === 0) {
        return res.status(404).json({
          error: 'No valid invitation found for this email'
        })
      }

      return res.json({
        invitations: validInvitations.map(doc => ({
          invitationId: doc.id,
          name: doc.data().name,
          teamId: doc.data().teamId
        }))
      })
    } catch (error) {
      console.error('Error checking invitation:', error)

      return res.status(500).json({
        error: 'Unable to check invitation'
      })
    }
  }
)

// --------------------------------------------------
// Athlete accepts invitation
// --------------------------------------------------

app.post(
  '/api/student/accept-invitation',
  requireAuthenticatedUser,
  async (req, res) => {
    try {
      const email = req.authUser.email?.trim().toLowerCase()
      const uid = req.authUser.uid
      const invitationId = req.body?.invitationId

      if (!email || !req.authUser.email_verified) {
        return res.status(403).json({
          error: 'A verified email address is required'
        })
      }

      if (
        typeof invitationId !== 'string' ||
        !invitationId ||
        invitationId.includes('/')
      ) {
        return res.status(400).json({
          error: 'A valid invitation ID is required'
        })
      }

      // Check Firebase Auth before changing Firestore.
      const authUser = await adminAuth.getUser(uid)

      if (authUser.customClaims?.role === 'coach') {
        return res.status(403).json({
          error: 'Coach accounts cannot accept athlete invitations'
        })
      }

      if (
        !authUser.emailVerified ||
        authUser.email?.trim().toLowerCase() !== email
      ) {
        return res.status(403).json({
          error: 'Your email address must be verified'
        })
      }

      const invitationRef = adminDb
        .collection('invitations')
        .doc(invitationId)

      const userRef = adminDb
        .collection('users')
        .doc(uid)

      const result = await adminDb.runTransaction(async transaction => {
        const invitationDoc = await transaction.get(invitationRef)
        const userDoc = await transaction.get(userRef)

        if (!invitationDoc.exists) {
          throw new Error('Invitation not found')
        }

        const invitation = invitationDoc.data()

        // An already accepted invitation can only be
        // retried by the same athlete.
        const alreadyAcceptedByUser =
          invitation.status === 'accepted' &&
          invitation.acceptedBy === uid

        const isPending = invitation.status === 'pending'

        if (
          invitation.email !== email ||
          (!isPending && !alreadyAcceptedByUser)
        ) {
          throw new Error('Invitation is invalid or unavailable')
        }

        if (
          isPending &&
          (
            !invitation.expiresAt ||
            invitation.expiresAt.toMillis() <= Date.now()
          )
        ) {
          throw new Error('Invitation has expired')
        }

        if (
          userDoc.exists &&
          userDoc.data().role &&
          userDoc.data().role !== 'student'
        ) {
          throw new Error(
            'This account cannot be registered as an athlete'
          )
        }

        const teamRef = adminDb
          .collection('teams')
          .doc(invitation.teamId)

        const teamDoc = await transaction.get(teamRef)

        if (!teamDoc.exists) {
          throw new Error('Team no longer exists')
        }

        transaction.set(userRef, {
          name: userDoc.exists
            ? (userDoc.data().name || invitation.name)
            : invitation.name,
          email,
          role: 'student',
          teamIds: FieldValue.arrayUnion(invitation.teamId)
        }, { merge: true })

        if (isPending) {
          transaction.update(invitationRef, {
            status: 'accepted',
            acceptedBy: uid,
            acceptedAt: FieldValue.serverTimestamp()
          })
        }

        return {
          teamId: invitation.teamId
        }
      })

      // Firebase Auth is separate from Firestore.
      // If this fails, the same athlete can retry
      // using the accepted invitation ID.
      const refreshedAuthUser = await adminAuth.getUser(uid)

      if (refreshedAuthUser.customClaims?.role === 'coach') {
        return res.status(403).json({
          error: 'Coach accounts cannot receive the student role'
        })
      }

      await adminAuth.setCustomUserClaims(uid, {
        ...refreshedAuthUser.customClaims,
        role: 'student'
      })

      return res.json({
        message: 'Invitation accepted successfully',
        teamId: result.teamId
      })
    } catch (error) {
      console.error('Error accepting invitation:', error)

      return res.status(400).json({
        error: error.message || 'Unable to accept invitation'
      })
    }
  }
)

// --------------------------------------------------
// Start server
// --------------------------------------------------

app.get('/api/coach/athletes/:studentId', requireCoach, async (req, res) => {
  try {
    const studentId = req.params.studentId

    const studentDoc = await adminDb
      .collection('users')
      .doc(studentId)
      .get()

    if (!studentDoc.exists) {
      return res.status(404).json({
        error: 'Athlete not found'
      })
    }

    const student = studentDoc.data()

    if (student.role !== 'student') {
      return res.status(403).json({
        error: 'Access denied'
      })
    }

    const teams = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    const studentTeamIds = Array.isArray(student.teamIds)
      ? student.teamIds
      : []

    const hasAccess = teams.docs.some(
      (team) => studentTeamIds.includes(team.id)
    )

    if (!hasAccess) {
      return res.status(403).json({
        error: 'Access denied'
      })
    }

    return res.json({
      student: {
        id: studentDoc.id,
        name: student.name,
        teamIds: studentTeamIds
      }
    })
  } catch (error) {
    console.error('Error retrieving athlete:', error)

    return res.status(500).json({
      error: 'Failed to retrieve athlete'
    })
  }
})

// --------------------------------------------------
// Coach retrieves workout pairs
// --------------------------------------------------

app.get('/api/coach/pairs', requireCoach, async (req, res) => {
  try {
    const teamsSnapshot = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    if (teamsSnapshot.size !== 1) {
      return res.status(409).json({
        error: 'Coach must belong to exactly one team'
      })
    }

    const teamDoc = teamsSnapshot.docs[0]

    const [pairingDoc, studentsSnapshot] = await Promise.all([
      teamDoc.ref
        .collection('pairing')
        .doc('current')
        .get(),

      adminDb
        .collection('users')
        .where('teamIds', 'array-contains', teamDoc.id)
        .get()
    ])

    const students = studentsSnapshot.docs
      .filter(doc => doc.data().role === 'student')
      .map(doc => ({
        id: doc.id,
        name: doc.data().name || ''
      }))
      .sort((a, b) => a.name.localeCompare(b.name))

    const groups = pairingDoc.exists
      ? (pairingDoc.data().groups || [])
      : []

    res.set('Cache-Control', 'no-store')

    return res.json({
      teamId: teamDoc.id,
      teamName: teamDoc.data().name,
      students,
      groups,
      version: pairingDoc.exists
        ? (pairingDoc.data().version || 0)
        : 0
    })

  } catch (error) {
    console.error('Error retrieving workout pairs:', error)

    return res.status(500).json({
      error: 'Unable to retrieve workout pairs'
    })
  }
})

// --------------------------------------------------
// Coach saves workout pairs
// --------------------------------------------------

app.put('/api/coach/pairs', requireCoach, async (req, res) => {
  try {
    const { groups, version } = req.body || {}

    // Validate the submitted groups.
    if (
      !Array.isArray(groups) ||
      groups.length > 100 ||
      !Number.isSafeInteger(version) ||
      version < 0
    ) {
      return res.status(400).json({
        error: 'Invalid pairing data'
      })
    }

    const validatedGroups = []
    const assignedStudents = new Set()

    for (const group of groups) {
      if (
        !group ||
        !Array.isArray(group.studentIds) ||
        ![2, 3].includes(group.studentIds.length)
      ) {
        return res.status(400).json({
          error: 'Each group must contain 2 or 3 athletes'
        })
      }

      for (const studentId of group.studentIds) {
        if (
          typeof studentId !== 'string' ||
          !studentId.trim() ||
          studentId.length > 128 ||
          studentId.includes('/')
        ) {
          return res.status(400).json({
            error: 'Invalid athlete ID'
          })
        }

        if (assignedStudents.has(studentId)) {
          return res.status(400).json({
            error: 'An athlete cannot belong to multiple pairs'
          })
        }

        assignedStudents.add(studentId)
      }

      validatedGroups.push({
        studentIds: [...group.studentIds]
      })
    }

    // Find the authenticated coach's team.
    const teamsSnapshot = await adminDb
      .collection('teams')
      .where('coachIds', 'array-contains', req.coachId)
      .get()

    if (teamsSnapshot.size !== 1) {
      return res.status(409).json({
        error: 'Coach must belong to exactly one team'
      })
    }

    const teamRef = teamsSnapshot.docs[0].ref

    const pairingRef = teamRef
      .collection('pairing')
      .doc('current')

    const result = await adminDb.runTransaction(
      async transaction => {
        const teamDoc = await transaction.get(teamRef)
        const pairingDoc = await transaction.get(pairingRef)

        // Recheck coach permissions.
        if (
          !teamDoc.exists ||
          !teamDoc.data().coachIds?.includes(req.coachId)
        ) {
          return {
            status: 403,
            error: 'You do not have access to this team'
          }
        }

        // Prevent coaches from overwriting newer changes.
        const currentVersion = pairingDoc.exists
          ? (pairingDoc.data().version || 0)
          : 0

        if (version !== currentVersion) {
          return {
            status: 409,
            error: 'Pairs have changed. Refresh and try again.'
          }
        }

        // Verify every athlete belongs to this team.
        const studentRefs = [...assignedStudents].map(id =>
          adminDb.collection('users').doc(id)
        )

        if (studentRefs.length > 0) {
          const studentDocs = await transaction.getAll(
            ...studentRefs
          )

          for (const studentDoc of studentDocs) {
            const student = studentDoc.data()

            if (
              !studentDoc.exists ||
              student.role !== 'student' ||
              !Array.isArray(student.teamIds) ||
              !student.teamIds.includes(teamDoc.id)
            ) {
              return {
                status: 403,
                error: 'One or more athletes are not on your team'
              }
            }
          }
        }

        // Save all groups together.
        transaction.set(pairingRef, {
          groups: validatedGroups,
          version: currentVersion + 1,
          updatedBy: req.coachId,
          updatedAt: FieldValue.serverTimestamp()
        })

        return {
          version: currentVersion + 1
        }
      }
    )

    if (result.error) {
      return res.status(result.status).json({
        error: result.error
      })
    }

    return res.json({
      message: 'Workout pairs saved successfully',
      groups: validatedGroups,
      version: result.version
    })

  } catch (error) {
    console.error('Error saving workout pairs:', error)

    return res.status(500).json({
      error: 'Unable to save workout pairs'
    })
  }
})

// --------------------------------------------------
// Athlete retrieves workout partners
// --------------------------------------------------

app.get(
  '/api/student/partners',
  requireAuthenticatedUser,
  async (req, res) => {
    try {
      const uid = req.authUser.uid

      // Only athletes can access this endpoint.
      if (req.authUser.role !== 'student') {
        return res.status(403).json({
          error: 'Only athletes can access this endpoint'
        })
      }

      const studentDoc = await adminDb
        .collection('users')
        .doc(uid)
        .get()

      if (
        !studentDoc.exists ||
        studentDoc.data().role !== 'student'
      ) {
        return res.status(403).json({
          error: 'Athlete account not found'
        })
      }

      const student = studentDoc.data()

      const teamIds = Array.isArray(student.teamIds)
        ? student.teamIds
        : []

      const teams = []

      for (const teamId of teamIds) {
        const teamRef = adminDb
          .collection('teams')
          .doc(teamId)

        const [teamDoc, pairingDoc] = await Promise.all([
          teamRef.get(),
          teamRef.collection('pairing').doc('current').get()
        ])

        if (!teamDoc.exists) continue

        const groups = pairingDoc.exists
          ? (pairingDoc.data().groups || [])
          : []

        // Find only the athlete's own group.
        const group = groups.find(group =>
          group.studentIds.includes(uid)
        )

        const partnerIds = group
          ? group.studentIds.filter(id => id !== uid)
          : []

        const partners = []

        if (partnerIds.length > 0) {
          const partnerRefs = partnerIds.map(id =>
            adminDb.collection('users').doc(id)
          )

          const partnerDocs = await adminDb.getAll(
            ...partnerRefs
          )

          for (const partnerDoc of partnerDocs) {
            if (!partnerDoc.exists) continue

            const partner = partnerDoc.data()

            // Verify the partner is still on the team.
            if (
              partner.role !== 'student' ||
              !Array.isArray(partner.teamIds) ||
              !partner.teamIds.includes(teamId)
            ) {
              continue
            }

            partners.push({
              id: partnerDoc.id,
              name: partner.name || ''
            })
          }
        }

        teams.push({
          teamId,
          teamName: teamDoc.data().name,
          partners
        })
      }

      res.set('Cache-Control', 'no-store')

      return res.json({ teams })

    } catch (error) {
      console.error('Error retrieving workout partners:', error)

      return res.status(500).json({
        error: 'Unable to retrieve workout partners'
      })
    }
  }
)

// --------------------------------------------------
// Athlete retrieves workout group completion status
// --------------------------------------------------

app.get(
  '/api/student/workouts/:workoutId/group-status',
  requireAuthenticatedUser,
  async (req, res) => {
    res.set('Cache-Control', 'no-store')

    try {
      const uid = req.authUser.uid
      const { workoutId } = req.params

      // Only athletes can access this endpoint.
      if (req.authUser.role !== 'student') {
        return res.status(403).json({
          error: 'Only athletes can access this endpoint'
        })
      }

      // Validate the workout ID.
      if (
        typeof workoutId !== 'string' ||
        !workoutId ||
        workoutId.length > 1500 ||
        workoutId.includes('/') ||
        workoutId === '.' ||
        workoutId === '..'
      ) {
        return res.status(400).json({
          error: 'Invalid workout ID'
        })
      }

      const workoutDoc = await adminDb
        .collection('workouts')
        .doc(workoutId)
        .get()

      // Only allow athletes to request their own workouts.
      if (
        !workoutDoc.exists ||
        workoutDoc.data().studentId !== uid
      ) {
        return res.status(404).json({
          error: 'Workout not found'
        })
      }

      const workout = workoutDoc.data()

      // Support older workouts without group assignments.
      if (!workout.groupAssignmentId) {
        return res.json({
          hasGroup: false,
          members: [],
          completedCount: 0,
          totalCount: 0
        })
      }

      const memberIds = workout.groupMemberIds
      const memberNames = workout.groupMemberNames

      // Verify the stored group membership.
      if (
        !Array.isArray(memberIds) ||
        ![2, 3].includes(memberIds.length) ||
        new Set(memberIds).size !== memberIds.length ||
        !memberIds.includes(uid) ||
        !Array.isArray(memberNames) ||
        memberNames.length !== memberIds.length ||
        !workout.teamId ||
        !workout.coachId
      ) {
        return res.status(409).json({
          error: 'Invalid workout group data'
        })
      }

      // Retrieve workouts belonging to this assignment.
      const snapshot = await adminDb
        .collection('workouts')
        .where(
          'groupAssignmentId',
          '==',
          workout.groupAssignmentId
        )
        .get()

      const statuses = new Map()

      for (const memberDoc of snapshot.docs) {
        const memberWorkout = memberDoc.data()

        // Verify that every workout belongs to the same
        // team, coach and original group assignment.
        if (
          memberWorkout.teamId !== workout.teamId ||
          memberWorkout.coachId !== workout.coachId ||
          !memberIds.includes(memberWorkout.studentId) ||
          !Array.isArray(memberWorkout.groupMemberIds) ||
          memberWorkout.groupMemberIds.length !== memberIds.length ||
          !memberIds.every(id =>
            memberWorkout.groupMemberIds.includes(id)
          )
        ) {
          continue
        }

        statuses.set(
          memberWorkout.studentId,
          memberWorkout.status === 'completed'
            ? 'completed'
            : 'pending'
        )
      }

      // Return only names and completion statuses.
      const members = memberIds.map((id, index) => ({
        name: memberNames[index] || 'Athlete',
        isCurrentUser: id === uid,
        status: statuses.get(id) || 'unavailable'
      }))

      const completedCount = members.filter(
        member => member.status === 'completed'
      ).length

      return res.json({
        hasGroup: true,
        members,
        completedCount,
        totalCount: members.length
      })

    } catch (error) {
      console.error(
        'Error retrieving group completion status:',
        error
      )

      return res.status(500).json({
        error: 'Unable to retrieve group completion status'
      })
    }
  }
)

// --------------------------------------------------
// Coach retrieves team-wide workout group progress
// --------------------------------------------------

app.get(
  '/api/coach/group-progress',
  requireCoach,
  async (req, res) => {
    res.set('Cache-Control', 'no-store')

    try {

      // Validate the optional workout date filter.
      const selectedDate = req.query.date

      if (
        selectedDate !== undefined &&
        (
          typeof selectedDate !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ||
          !Number.isFinite(Date.parse(selectedDate)) ||
          new Date(selectedDate).toISOString().slice(0, 10) !== selectedDate
        )
      ) {
        return res.status(400).json({
          error: 'Invalid workout date filter'
        })
      }

      // Calculate the default history cutoff.
      const cutoff = new Date()
      cutoff.setUTCDate(cutoff.getUTCDate() - 29)

      const cutoffDate = cutoff
        .toISOString()
        .slice(0, 10)

      // Find the authenticated coach's team.
      const teamsSnapshot = await adminDb
        .collection('teams')
        .where('coachIds', 'array-contains', req.coachId)
        .get()

      if (teamsSnapshot.size !== 1) {
        return res.status(409).json({
          error: 'Coach must belong to exactly one team'
        })
      }

      const teamRef = teamsSnapshot.docs[0].ref

      const result = await adminDb.runTransaction(
        async transaction => {
          const teamDoc = await transaction.get(teamRef)

          // Verify that the coach still belongs to this team.
          if (
            !teamDoc.exists ||
            !teamDoc.data().coachIds?.includes(req.coachId)
          ) {
            return {
              status: 403,
              error: 'You do not have access to this team'
            }
          }

          // Retrieve workouts assigned to this team.
          // Restrict all queries to the coach's team.
const teamWorkouts = adminDb
  .collection('workouts')
  .where('teamId', '==', teamDoc.id)

const workoutDocs = new Map()

if (selectedDate) {
  // Retrieve workouts for the selected date.
  const snapshot = await transaction.get(
    teamWorkouts.where('date', '==', selectedDate)
  )

  for (const doc of snapshot.docs) {
    workoutDocs.set(doc.id, doc)
  }
} else {
  // Retrieve recent and upcoming workouts.
  const recentSnapshot = await transaction.get(
    teamWorkouts.where('date', '>=', cutoffDate)
  )

  for (const doc of recentSnapshot.docs) {
    workoutDocs.set(doc.id, doc)
  }

  // Find older pending workouts.
  const pendingSnapshot = await transaction.get(
    teamWorkouts
      .where('status', '==', 'pending')
      .where('date', '<', cutoffDate)
  )

  const olderGroupIds = new Set()

  for (const doc of pendingSnapshot.docs) {
    const workout = doc.data()

    if (workout.groupAssignmentId) {
      workoutDocs.set(doc.id, doc)
      olderGroupIds.add(workout.groupAssignmentId)
    }
  }

  // Retrieve all members of older incomplete groups.
  for (const groupId of olderGroupIds) {
    const groupSnapshot = await transaction.get(
      teamWorkouts.where(
        'groupAssignmentId',
        '==',
        groupId
      )
    )

    for (const doc of groupSnapshot.docs) {
      workoutDocs.set(doc.id, doc)
    }
  }
}

          const groups = new Map()

          for (const doc of workoutDocs.values()) {
            const workout = doc.data()

            // Ignore older individual workouts.
            if (!workout.groupAssignmentId) continue

            const memberIds = workout.groupMemberIds
            const memberNames = workout.groupMemberNames

            // Verify the original group information.
            if (
              !Array.isArray(memberIds) ||
              ![2, 3].includes(memberIds.length) ||
              new Set(memberIds).size !== memberIds.length ||
              !memberIds.includes(workout.studentId) ||
              !Array.isArray(memberNames) ||
              memberNames.length !== memberIds.length ||
              !workout.coachId ||
              typeof workout.date !== 'string' ||
              !/^\d{4}-\d{2}-\d{2}$/.test(workout.date)
            ) {
              continue
            }

            const groupId = workout.groupAssignmentId

            if (!groups.has(groupId)) {
              groups.set(groupId, {
                groupAssignmentId: groupId,
                coachId: workout.coachId,
                date: workout.date,
                muscleGroups: workout.muscleGroups || [],
                memberIds: [...memberIds],
                members: memberIds.map((id, index) => ({
                  studentId: id,
                  name: memberNames[index] || 'Athlete',
                  status: 'unavailable',
                  workoutId: null,
                  canReview: false
                }))
              })
            }

            const group = groups.get(groupId)

            // Verify that the workout matches the group.
            if (
              group.coachId !== workout.coachId ||
              group.date !== workout.date ||
              group.memberIds.length !== memberIds.length ||
              !group.memberIds.every(id =>
                memberIds.includes(id)
              )
            ) {
              continue
            }

            const member = group.members.find(
              item => item.studentId === workout.studentId
            )

            if (!member) continue

            member.status =
              workout.status === 'completed'
                ? 'completed'
                : 'pending'

            // Preserve existing individual review permissions.
            member.canReview =
              workout.coachId === req.coachId

            member.workoutId = member.canReview
              ? doc.id
              : null
          }

          // Calculate completion progress for each group.
          const groupProgress = [...groups.values()]
            .map(group => {
              const completedCount = group.members.filter(
                member => member.status === 'completed'
              ).length

              return {
                groupAssignmentId: group.groupAssignmentId,
                date: group.date,
                muscleGroups: group.muscleGroups,
                assignedByCurrentCoach:
                  group.coachId === req.coachId,
                members: group.members,
                completedCount,
                totalCount: group.members.length,
                fullyCompleted:
                  completedCount === group.members.length
              }
            })
            .sort((a, b) =>
              b.date.localeCompare(a.date)
            )

          return {
            teamId: teamDoc.id,
            teamName: teamDoc.data().name,
            groups: groupProgress
          }
        },
        { readOnly: true }
      )

      if (result.error) {
        return res.status(result.status).json({
          error: result.error
        })
      }

      return res.json(result)

    } catch (error) {
      console.error(
        'Error retrieving team group progress:',
        error
      )

      return res.status(500).json({
        error: 'Unable to retrieve workout group progress'
      })
    }
  }
)

if (process.env.NODE_ENV === 'production') {
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  const distPath = path.join(__dirname, '../dist')

  app.use(express.static(distPath))

  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      return next()
    }

    res.sendFile(path.join(distPath, 'index.html'))
  })
}

app.listen(PORT, () => {
  console.log(`BethelWorkout backend running on port ${PORT}`)
})
