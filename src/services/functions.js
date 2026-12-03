import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'

export const createStudentAccount = httpsCallable(functions, 'createStudentAccount')
export const getTeamStudents = httpsCallable(functions, 'getTeamStudents')
