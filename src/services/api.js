import { auth } from './firebase'

export async function apiRequest(path, options = {}) {
  const user = auth.currentUser

  if (!user) {
    throw new Error('You must be logged in')
  }

  const token = await user.getIdToken()

  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...options.headers,
      Authorization: `Bearer ${token}`,
    },
  })

  const responseText = await response.text()
    if (!responseText) {
    throw new Error(`Backend returned an empty response (HTTP ${response.status})`)
    }

    let data

    try {
    data = JSON.parse(responseText)
    } catch {
    throw new Error(`Backend returned invalid JSON (HTTP ${response.status})`)
    }

  if (!response.ok) {
    throw new Error(data.error || 'API request failed')
  }

  return data
}