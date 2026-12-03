
const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { getFirestore, FieldValue } = require('firebase-admin/firestore')

initializeApp()

exports.createStudentAccount = onCall(async (request) => {
  const { auth, data } = request

  if (!auth || auth.token.role !== 'coach') {
    throw new HttpsError('permission-denied', 'Only coaches can create student accounts')
  }

  const { name, email, password } = data
  if (!name || !email || !password) {
    throw new HttpsError('invalid-argument', 'name, email and password are required')
  }

  const adminAuth = getAuth()
  const db = getFirestore()

  let userRecord
  try {
    userRecord = await adminAuth.createUser({ email, password, displayName: name })
  } catch (err) {
    throw new HttpsError('already-exists', err.message)
  }

  await adminAuth.setCustomUserClaims(userRecord.uid, {
    role: 'student',
    coachId: auth.uid,
  })

  await db.collection('users').doc(userRecord.uid).set({
    name,
    role: 'student',
    coachId: auth.uid,
    createdAt: FieldValue.serverTimestamp(),
  })

  return { uid: userRecord.uid }
})

// Retrieve athletes belonging to a selected team
exports.getTeamStudents = onCall(async (request) => {
  const { auth, data } = request

  // Only authenticated coaches can access this function
  if (!auth || auth.token.role !== 'coach') {
    throw new HttpsError(
      'permission-denied',
      'Only coaches can view team athletes'
    )
  }

  const teamId = data?.teamId

  if (typeof teamId !== 'string' || !teamId.trim()) {
    throw new HttpsError(
      'invalid-argument',
      'A valid teamId is required'
    )
  }

  const db = getFirestore()
  console.log('getTeamStudents called', {
    coachId: auth.uid,
    teamId,
  })

  // Verify that the coach belongs to this team
  const teamDoc = await db.collection('teams').doc(teamId).get()

  if (!teamDoc.exists) {
    throw new HttpsError('not-found', 'Team not found')
  }

  const team = teamDoc.data()

  if (
    !Array.isArray(team.coachIds) ||
    !team.coachIds.includes(auth.uid)
  ) {
    throw new HttpsError(
      'permission-denied',
      'You are not assigned to this team'
    )
  }

  console.log('Team membership verified successfully')

  // Retrieve students assigned to the team
  const studentsSnapshot = await db
    .collection('users')
    .where('teamIds', 'array-contains', teamId)
    .get()
    console.log('Students found:', studentsSnapshot.size)

  return {
    students: studentsSnapshot.docs
      .filter((studentDoc) => studentDoc.data().role === 'student')
      .map((studentDoc) => {
      const student = studentDoc.data()

      return {
        id: studentDoc.id,
        name: student.name || '',
        teamIds: student.teamIds || [],
      }
    }),
  }
})
