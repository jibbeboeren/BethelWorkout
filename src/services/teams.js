
import { db } from './firebase'
import {
  collection,
  getDocs,
  query,
  where,
} from 'firebase/firestore'

// Get all teams assigned to the logged-in coach
export async function getTeamsForCoach(coachId) {
  const q = query(
    collection(db, 'teams'),
    where('coachIds', 'array-contains', coachId)
  )

  const snapshot = await getDocs(q)

  return snapshot.docs.map((document) => ({
    id: document.id,
    ...document.data(),
  }))
}
