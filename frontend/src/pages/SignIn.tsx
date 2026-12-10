import { useState, type FormEvent } from 'react'
import schoolLogo from '../assets/napindan-integrated-school.png'
import { messageFrom } from '../lib/format.ts'
import { useAuth } from '../auth/AuthContext.tsx'
import { DateInput } from '../components/DateInput.tsx'
import { ThemeToggle } from '../components/ThemeToggle.tsx'
import { Banner, Field } from '../components/ui.tsx'

type AttributeField = { label: string; autoComplete?: string; type?: string }

const attributeFields: Partial<Record<string, AttributeField>> = {
  family_name: { label: 'Last name', autoComplete: 'family-name' },
  given_name: { label: 'First name', autoComplete: 'given-name' },
  middle_name: { label: 'Middle name', autoComplete: 'additional-name' },
  name: { label: 'Full name', autoComplete: 'name' },
  email: { label: 'Email', autoComplete: 'email', type: 'email' },
  phone_number: { label: 'Phone number', autoComplete: 'tel', type: 'tel' },
  birthdate: { label: 'Date of birth', autoComplete: 'bday', type: 'date' },
}

function describeAttribute(attribute: string): AttributeField {
  const label = attribute.replace(/^custom:/, '').replaceAll('_', ' ')
  return attributeFields[attribute] ?? { label: label.charAt(0).toUpperCase() + label.slice(1) }
}

export function SetupScreen() {
  return (
    <div className="gate">
      <section className="gate-card">
        <ThemeToggle />
        <p className="eyebrow">Guidance Records</p>
        <h1>Connect this build to AWS</h1>
        <p>
          Set <code>VITE_API_URL</code> to your API Gateway invoke URL. Set{' '}
          <code>VITE_COGNITO_USER_POOL_ID</code> and <code>VITE_COGNITO_USER_POOL_CLIENT_ID</code> to the
          user pool ID and app client ID from Cognito, then rebuild.
        </p>
      </section>
    </div>
  )
}

export function SignIn() {
  const { signIn, setNewPassword, error: sessionError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [missingAttributes, setMissingAttributes] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const newPasswordRequired = missingAttributes !== null
  const requiredFields = (missingAttributes ?? []).map((attribute) => ({
    attribute,
    ...describeAttribute(attribute),
  }))
  const displayFields = [...requiredFields]
  const firstNameIndex = displayFields.findIndex(({ attribute }) => attribute === 'given_name')
  const lastNameIndex = displayFields.findIndex(({ attribute }) => attribute === 'family_name')
  if (lastNameIndex >= 0 && firstNameIndex > lastNameIndex) {
    displayFields[firstNameIndex] = requiredFields[lastNameIndex]
    displayFields[lastNameIndex] = requiredFields[firstNameIndex]
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (newPasswordRequired) {
        const formData = new FormData(event.currentTarget)
        const userAttributes = Object.fromEntries(requiredFields.map(({ attribute, label }) => {
          const value = String(formData.get(attribute) ?? '').trim()
          if (!value) throw new Error(`Enter your ${label.toLowerCase()}.`)
          return [attribute, value]
        }))
        await setNewPassword(password, userAttributes)
      } else {
        const challengeAttributes = await signIn(email, password)
        if (challengeAttributes !== null) {
          setPassword('')
          setMissingAttributes(challengeAttributes)
        }
      }
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  function backToSignIn() {
    setMissingAttributes(null)
    setPassword('')
    setError(null)
  }

  return (
    <div className="gate">
      <section className="gate-card">
        <ThemeToggle />
        <header className="gate-brand">
          <img src={schoolLogo} alt="" width="64" height="64" />
          <div>
            <p className="eyebrow">Guidance Records</p>
            <strong>Napindan Integrated School</strong>
          </div>
        </header>
        <h1>{newPasswordRequired ? 'Set your password' : 'Sign-in'}</h1>
        <p className="lede">
          {newPasswordRequired
            ? requiredFields.length > 0
              ? 'Enter the requested details and replace your temporary password.'
              : 'Replace the temporary password from your invitation.'
            : 'Sign in with the email and temporary password from the email invitation.'}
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
          {displayFields.map(({ attribute, label, autoComplete, type }) => type === 'date'
            ? <DateInput key={attribute} name={attribute} label={label} autoComplete={autoComplete} required />
            : (
              <Field key={attribute} label={label}>
                <input name={attribute} autoComplete={autoComplete} type={type ?? 'text'} required />
              </Field>
            ))}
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
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={backToSignIn}>
              Back to sign-in
            </button>
          ) : null}
        </form>
      </section>
    </div>
  )
}
