import { sendSignInLinkToEmail } from 'firebase/auth'
import { auth } from './firebase'

export async function sendRegistrationEmail(email) {
  const actionCodeSettings = {
    url: `${window.location.origin}/register`,
    handleCodeInApp: true,
    linkDomain: 'bethelworkoutapp.firebaseapp.com',
  }

  await sendSignInLinkToEmail(auth, email, actionCodeSettings)
}