
import { useEffect, useState } from 'react'
import {
  isSignInWithEmailLink,
  signInWithEmailLink,
} from 'firebase/auth'
import { auth } from '../services/firebase'
import { apiRequest } from '../services/api'

export default function Register() {
  const [message, setMessage] = useState('Checking registration link...')
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [needsEmail, setNeedsEmail] = useState(false)
  const [invitation, setInvitation] = useState(null)
  const [accepting, setAccepting] = useState(false)

  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) {
      setMessage('Please open the registration link sent to your email.')
      return
    }

    setNeedsEmail(true)
    setMessage('Enter the email address that received your invitation.')
  }, [])

  async function completeSignIn(event) {
    event.preventDefault()
    if (busy) return

    setBusy(true)
    setMessage('Verifying your email...')

    try {
      const result = await signInWithEmailLink(
        auth,
        email.trim(),
        window.location.href
      )

      window.history.replaceState(
        {},
        document.title,
        '/register'
      )

      setNeedsEmail(false)
        setMessage('Email verified! Checking your team invitation...')

        try {
        const data = await apiRequest('/student/invitation')

        if (data.invitations.length > 0) {
        const foundInvitation = data.invitations[0]

        setInvitation(foundInvitation)
        setMessage(
            `Welcome ${foundInvitation.name}! You have been invited to join team ${foundInvitation.teamId}.`
        )
        } else {
            setMessage('No valid invitation was found.')
        }
        } catch (error) {
        setMessage(`Unable to verify invitation: ${error.message}`)
        }
    } catch (error) {
      console.error('Registration verification failed:', error)
      setMessage('Unable to verify this link. Check your email address or request a new invitation.')
    } finally {
      setBusy(false)
    }
  }

  async function acceptInvitation() {
    if (!invitation || accepting) return

    setAccepting(true)
    setMessage('Joining your team...')

    try {
        await apiRequest('/student/accept-invitation', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            invitationId: invitation.invitationId
        })
        })

        await auth.currentUser.getIdToken(true)

        setInvitation(null)
        setMessage(
        'Registration successful! You have joined your team.'
        )
    } catch (error) {
        setMessage(`Registration failed: ${error.message}`)
    } finally {
        setAccepting(false)
    }
    }

  return (
    <div className="login">
      <div className="sheet">
        <h1 className="login-title">Join BethelWorkout</h1>

        <p role="status">{message}</p>

        {invitation && (
        <button
            className="btn btn-primary btn-block"
            type="button"
            onClick={acceptInvitation}
            disabled={accepting}
        >
            {accepting ? 'Joining Team...' : 'Accept Invitation'}
        </button>
        )}

        {needsEmail && (
          <form onSubmit={completeSignIn}>
            <div className="field">
              <label htmlFor="registration-email">Email</label>
              <input
                id="registration-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>

            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Verifying...' : 'Verify email'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
