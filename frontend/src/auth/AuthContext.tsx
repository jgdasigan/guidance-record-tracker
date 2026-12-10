import { confirmSignIn, signIn as cognitoSignIn, signOut as cognitoSignOut, type SignInOutput } from 'aws-amplify/auth'
import { Hub } from 'aws-amplify/utils'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { clearPendingStudentImports, fetchProfile } from '../lib/api.ts'
import { awsConfigured, getAccessToken } from '../lib/aws.ts'
import { messageFrom } from '../lib/format.ts'
import type { Profile } from '../lib/types.ts'

interface AuthValue {
  configured: boolean
  loading: boolean
  profile: Profile | null
  error: string | null
  signIn: (email: string, password: string) => Promise<string[] | null>
  setNewPassword: (password: string, userAttributes: Record<string, string>) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(awsConfigured)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!awsConfigured) return
    let active = true

    void getAccessToken()
      .then((token) => active && token ? fetchProfile() : null)
      .then((next) => {
        if (active) setProfile(next)
      })
      .catch((caught: unknown) => {
        if (active) setError(messageFrom(caught))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'signedOut' || payload.event === 'tokenRefresh_failure') {
        clearPendingStudentImports()
        setProfile(null)
      }
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const value = useMemo<AuthValue>(() => ({
    configured: awsConfigured,
    loading,
    profile,
    error,
    async signIn(email: string, password: string) {
      setError(null)
      if (!awsConfigured) throw new Error('AWS is not configured in this build.')
      // Cognito may already have a session if the records service was temporarily unavailable.
      if (await getAccessToken().catch(() => null)) await cognitoSignOut()
      const result = await cognitoSignIn({ username: email.trim(), password })
      if (result.nextStep.signInStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        return result.nextStep.missingAttributes ?? []
      }
      setProfile(await loadSignedInProfile(result))
      return null
    },
    async setNewPassword(password: string, userAttributes: Record<string, string>) {
      setError(null)
      const result = await confirmSignIn({ challengeResponse: password, options: { userAttributes } })
      setProfile(await loadSignedInProfile(result))
    },
    async signOut() {
      setError(null)
      clearPendingStudentImports()
      try {
        await cognitoSignOut()
      } finally {
        setProfile(null)
      }
    },
  }), [error, loading, profile])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

async function loadSignedInProfile(result: SignInOutput): Promise<Profile> {
  if (!result.isSignedIn) {
    throw new Error('This account requires another sign-in step. Contact your AWS administrator.')
  }
  try {
    const profile = await fetchProfile()
    if (!profile) throw new Error('This account does not have staff access.')
    return profile
  } catch (caught) {
    await cognitoSignOut().catch(() => undefined)
    throw caught
  }
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
