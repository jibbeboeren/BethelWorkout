
import { useState } from 'react'
import { signOut } from 'firebase/auth'
import { useNavigate } from 'react-router-dom'
import AppShell from '../../components/AppShell.jsx'
import { auth } from '../../services/firebase'
import { apiRequest } from '../../services/api'
import { useAuth } from '../../context/AuthContext.jsx'
import { sendRegistrationEmail } from '../../services/emailLinks'

export default function Account() {
  const { user } = useAuth()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setError('')
    setSigningOut(true)

    try {
      await signOut(auth)
      navigate('/login')
    } catch (err) {
      setError(err.message)
      setSigningOut(false)
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    setError('')
    setStatus('')

    if (!name.trim()) {
      return setError('Enter the athlete name.')
    }

    if (!email.trim()) {
      return setError('Enter an email address.')
    }

    setSaving(true)

    try {
      const invitation = await apiRequest('/coach/invitations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: name.trim(),
        email: email.trim(),
      }),
    })

await sendRegistrationEmail(email.trim().toLowerCase())

      setStatus(
        `Registration email sent to ${email.trim().toLowerCase()}.`
      )

      setName('')
      setEmail('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppShell backTo="/coach/create">
      <h1 className="page-title">Account</h1>
      <p className="page-sub">
        Manage your coach account and create accounts
        for your athletes.
      </p>

      <h2 className="section-title">Your Account</h2>

      <section className="sheet">
        <div className="field">
          <label>Account Name</label>
          <p>
            <strong>
              {user?.displayName || user?.email || 'Coach'}
            </strong>
          </p>
        </div>

        {user?.displayName && user?.email && (
          <div className="field">
            <label>Email Address</label>
            <p>{user.email}</p>
          </div>
        )}
      </section>

      <h2 className="section-title">
        Invite Athlete
      </h2>

      <p className="page-sub">
        Invite an athlete using their name and email address.
      </p>

      <form onSubmit={handleCreate} noValidate>
        <section className="sheet">
          <div className="field">
            <label htmlFor="athlete-name">
              Athlete Name
            </label>
            <input
              id="athlete-name"
              type="text"
              placeholder="Enter athlete name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="athlete-email">
              Email Address
            </label>
            <input
              id="athlete-email"
              type="email"
              placeholder="athlete@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
        </section>

        <div className="actionbar">
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}

          {status && (
            <p className="hint" role="status">
              {status}
            </p>
          )}

          <button
            className="btn btn-primary btn-block"
            type="submit"
            disabled={saving}
          >
            {saving ? 'Saving Invitation…' : 'Invite Athlete'}
          </button>
        </div>
      </form>

      <h2 className="section-title">Session</h2>

      <section className="sheet">
        <p className="hint">
          Sign out of your coach account.
        </p>

        <button
          className="btn btn-block"
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
        >
          {signingOut ? 'Signing Out…' : 'Sign Out'}
        </button>
      </section>
    </AppShell>
  )
}
