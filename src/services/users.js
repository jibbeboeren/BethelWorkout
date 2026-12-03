import { db } from './firebase'
import { collection, doc, getDoc, query, where, getDocs } from 'firebase/firestore'

// Existing function: get athletes created by a specific coach
export async function getStudentsForCoach(coachId) {
  const q = query(collection(db, 'users'), where('coachId', '==', coachId))
  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// New function: get athletes belonging to a specific team
export async function getStudentsForTeam(teamId) {
  const q = query(
    collection(db, 'users'),
    where('teamIds', 'array-contains', teamId)
  )

  const snap = await getDocs(q)
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// Existing function: get one athlete
export async function getStudent(studentId) {
  const snap = await getDoc(doc(db, 'users', studentId))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}
