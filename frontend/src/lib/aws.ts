import { Amplify } from 'aws-amplify'
import { fetchAuthSession } from 'aws-amplify/auth'
import { cognitoUserPoolsTokenProvider } from 'aws-amplify/auth/cognito'

const apiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') ?? ''
const userPoolId = import.meta.env.VITE_COGNITO_USER_POOL_ID?.trim() ?? ''
const userPoolClientId = import.meta.env.VITE_COGNITO_USER_POOL_CLIENT_ID?.trim() ?? ''

export const awsConfigured = Boolean(apiUrl && userPoolId && userPoolClientId)

if (awsConfigured) {
  Amplify.configure({
    Auth: { Cognito: { userPoolId, userPoolClientId } },
  })
  const tokenPrefix = `CognitoIdentityServiceProvider.${userPoolClientId}.`
  cognitoUserPoolsTokenProvider.setKeyValueStorage({
    async getItem(key) { return sessionStorage.getItem(key) },
    async setItem(key, value) { sessionStorage.setItem(key, value) },
    async removeItem(key) { sessionStorage.removeItem(key) },
    async clear() {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith(tokenPrefix)) sessionStorage.removeItem(key)
      }
    },
  })
}

export async function getAccessToken(): Promise<string | null> {
  const { tokens } = await fetchAuthSession()
  return tokens?.accessToken.toString() ?? null
}

export async function recordsRequest<Result>(action: string, fields: object = {}, signal?: AbortSignal): Promise<Result> {
  if (!awsConfigured) throw new Error('AWS is not configured in this build.')

  signal?.throwIfAborted()
  const token = await getAccessToken().catch(() => null)
  signal?.throwIfAborted()
  if (!token) throw new Error('Your session has ended. Sign in again to continue.')

  const timeout = AbortSignal.timeout(20_000)
  const response = await fetch(`${apiUrl}/records`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action, ...fields }),
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    signal?.throwIfAborted()
    throw new Error('Could not reach the records service. Check your connection and try again.')
  })

  const data: unknown = await response.json().catch(() => undefined)
  signal?.throwIfAborted()
  if (!response.ok) {
    if (response.status === 429) throw new Error('The office is busy. Please retry in a moment.')
    if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string') {
      throw new Error(data.message)
    }
    throw new Error('The records service could not complete this request. Try again.')
  }
  if (data === undefined) throw new Error('The records service returned an unexpected response.')
  return data as Result
}
