import { useState, type FormEvent } from 'react'
import { messageFrom } from '../lib/format.ts'
import { useAuth } from '../auth/AuthContext.tsx'
import { Banner, Field } from '../components/ui.tsx'

export function SetupScreen() {
  return (
    <div className="gate">
      <section className="gate-card">
        <p className="eyebrow">Guidance Records</p>
        <h1>Connect this build to AWS</h1>
        <p>
          Set <code>VITE_API_URL</code>, <code>VITE_COGNITO_USER_POOL_ID</code>, and{' '}
          <code>VITE_COGNITO_USER_POOL_CLIENT_ID</code> from your AWS stack outputs and rebuild.
        </p>
      </section>
    </div>
  )
}

export function SignIn() {
  const { signIn, setNewPassword, error: sessionError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPasswordRequired, setNewPasswordRequired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (newPasswordRequired) {
        await setNewPassword(password)
      } else if (await signIn(email, password)) {
        setPassword('')
        setNewPasswordRequired(true)
      }
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gate">
      <section className="gate-card">
        <p className="eyebrow">Guidance Records</p>
        <h1>{newPasswordRequired ? 'Set your password' : 'Staff sign-in'}</h1>
        <p className="lede">
          {newPasswordRequired
            ? 'Replace the temporary password from your invitation.'
            : 'Sign in with the email your school administrator invited.'}
        </p>
        <form onSubmit={(event) => void onSubmit(event)}>
          {!newPasswordRequired ? (
            <Field label="Email">
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </Field>
          ) : null}
          <Field label={newPasswordRequired ? 'New password' : 'Password'}>
            <input
              key={String(newPasswordRequired)}
              type="password"
              autoComplete={newPasswordRequired ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </Field>
          {error || sessionError ? <Banner tone="error">{error ?? sessionError}</Banner> : null}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Please wait…' : newPasswordRequired ? 'Set password' : 'Sign in'}
          </button>
          {newPasswordRequired ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => {
              setNewPasswordRequired(false)
              setPassword('')
              setError(null)
            }}>
              Back to sign-in
            </button>
          ) : null}
        </form>
      </section>
    </div>
  )
}
