'use client'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from './AuthProvider'

/** Loads one startup with its simulation; shared by every /s/[id] page. */
export function useStartup(id) {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!id || !user) return
    setError(null)
    try {
      setData(await api.getStartup(id))
    } catch (err) {
      setError(err)
    } finally {
      setLoading(false)
    }
  }, [id, user])

  useEffect(() => { reload() }, [reload])

  return {
    startup: data?.startup,
    simulation: data?.simulation,
    loading,
    error,
    reload,
    /** Replace the simulation after an action that returns the new one. */
    setSimulation: (simulation) => setData((d) => (d ? { ...d, simulation } : d)),
    setStartup: (startup) => setData((d) => (d ? { ...d, startup } : d)),
  }
}
