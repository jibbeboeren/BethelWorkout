import { useEffect, useState } from 'react'
import {
  verifyPasswordResetCode,
  confirmPasswordReset,
} from 'firebase/auth'
import { Link, useSearchParams } from 'react-router-dom'
import { auth } from '../services/firebase'

export default function ResetPassword() {
  const [searchParams] = useSearchParams()
  const code = searchParams.get('oobCode')
  const mode = searchParams.get('mode')

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [validCode, setValidCode] = useState(false)

  useEffect(() => {
    setLoading(true)
    setValidCode(false)
    setError('')
    setSuccess(false)

    if (!code || mode !== 'resetPassword') {
      setError('Invalid password reset link.')
      setLoading(false)
      return
    }

    let active = true

    verifyPasswordResetCode(auth, code)
      .then((accountEmail) => {
        if (!active) return
        setEmail(accountEmail)
        setValidCode(true)
      })
      .catch((err) => {
        if (!active) return

        if (err.code === 'auth/network-request-failed') {
          setError('Unable to connect. Check your internet connection.')
        } else {
          setError('This password reset link is invalid or has expired.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [code, mode])

  async function handleReset(event) {
    event.preventDefault()
    setError('')

    if (!validCode || busy) return

    if (password.length < 6) {
      setError('Your password must contain at least 6 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setBusy(true)

    try {
      await confirmPasswordReset(auth, code, password)

      setSuccess(true)
      setValidCode(false)
      setPassword('')
      setConfirmPassword('')
    } catch (err) {
      if (err.code === 'auth/weak-password') {
        setError('Please choose a stronger password.')
      } else if (
        err.code === 'auth/expired-action-code' ||
        err.code === 'auth/invalid-action-code'
      ) {
        setError('This password reset link has expired or is invalid.')
        setValidCode(false)
      } else if (err.code === 'auth/network-request-failed') {
        setError('Unable to connect. Please try again.')
      } else {
        setError('Unable to reset your password. Please try again.')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <div>
        <h1 className="wordmark">
          Bethel
          <br />
          Workout
        </h1>

        <p className="login-intro">
          Create a new password for your account.
        </p>
      </div>

      <form className="sheet" onSubmit={handleReset}>
        <h2 className="login-title">Reset Password</h2>

        {loading && (
          <p>Verifying your password reset link...</p>
        )}

        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}

        {success && (
          <p className="notice" role="status">
            Your password has been successfully updated.
            You can now log in with your new password.
          </p>
        )}

        {!loading && validCode && !success && (
          <>
            <p>Resetting password for {email}</p>

            <div className="field">
              <label htmlFor="new-password">
                New Password
              </label>

              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="confirm-password">
                Confirm Password
              </label>

              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) =>
                  setConfirmPassword(e.target.value)
                }
              />
            </div>

            <button
              className="btn btn-primary btn-block"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Updating...' : 'Reset Password'}
            </button>
          </>
        )}

        <Link
          to="/login"
          className="btn btn-plain btn-block"
          style={{ marginTop: '16px' }}
        >
          Back to Login
        </Link>
      </form>
    </div>
  )
}