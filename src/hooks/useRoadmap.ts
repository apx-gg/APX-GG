import { useCallback, useEffect, useState } from 'react'
import { loadRoadmap, subscribeToRoadmap } from '../services/roadmap.ts'
import type { RoadmapRecord } from '../lib/roadmap.ts'

export function useRoadmap({ includeDrafts = false }: { includeDrafts?: boolean } = {}) {
  const [features, setFeatures] = useState<RoadmapRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) setLoading(true)
    try {
      const records = await loadRoadmap({ includeDrafts })
      setFeatures(records)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The APX roadmap could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [includeDrafts])

  useEffect(() => {
    let timer = 0
    void refresh(true)
    let unsubscribe: (() => void) | undefined
    try {
      unsubscribe = subscribeToRoadmap(() => {
        window.clearTimeout(timer)
        timer = window.setTimeout(() => void refresh(), 180)
      })
    } catch {
      // The first database read remains useful if Realtime is unavailable.
    }
    return () => {
      window.clearTimeout(timer)
      unsubscribe?.()
    }
  }, [refresh])

  return { features, loading, error, refresh: () => refresh() }
}
