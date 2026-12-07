import axios from 'axios'

// NEXT_PUBLIC_API_URL points straight at an API. Without it, a production build
// calls /api on its own site (forwarded by the rewrite in next.config.mjs) and
// development falls back to the local API.
const apiOrigin = process.env.NEXT_PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5000')

const http = axios.create({
  baseURL: `${apiOrigin}/api`,
  withCredentials: true, // the session lives in an httpOnly cookie
})

/** Every call resolves to the response's `data`, or throws an Error with a message the UI can show. */
async function call(promise) {
  try {
    const res = await promise
    return res.data.data
  } catch (err) {
    const body = err.response?.data
    const error = new Error(body?.message || (err.response ? 'Something went wrong' : 'Cannot reach the server. Is the API running?'))
    error.status = err.response?.status
    error.details = body?.details
    throw error
  }
}

export const api = {
  // auth
  me: () => call(http.get('/auth/me')),
  signup: (data) => call(http.post('/auth/signup', data)),
  login: (data) => call(http.post('/auth/login', data)),
  logout: () => call(http.post('/auth/logout')),

  // startups
  listStartups: () => call(http.get('/startups')),
  createStartup: (data) => call(http.post('/startups', data)),
  getStartup: (id) => call(http.get(`/startups/${id}`)),
  deleteStartup: (id) => call(http.delete(`/startups/${id}`)),

  // simulation
  getPlan: (id) => call(http.get(`/startups/${id}/plan`)),
  advance: (id, data) => call(http.post(`/startups/${id}/advance`, data)),
  postMortem: (id) => call(http.get(`/startups/${id}/postmortem`)),
  leaderboard: () => call(http.get('/leaderboard')),

  // people
  chatHistory: (id, kind, targetId) => call(http.get(`/startups/${id}/${kind}/${targetId}/chat`)),
  chat: (id, kind, targetId, message) => call(http.post(`/startups/${id}/${kind}/${targetId}/chat`, { message })),
  pitch: (id, investorId, pitch) => call(http.post(`/startups/${id}/investors/${investorId}/pitch`, { pitch })),
  respondToOffer: (id, investorId, accept) => call(http.post(`/startups/${id}/investors/${investorId}/offer`, { accept })),

  // gym
  gym: () => call(http.get('/gym')),
  gymLeaderboard: () => call(http.get('/gym/leaderboard')),
  gymStart: (game) => call(http.post(`/gym/${game}/start`)),
  gymAnswer: (challengeId, answer) => call(http.post(`/gym/challenges/${challengeId}/answer`, { answer })),
}
