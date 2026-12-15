import {optionalWork} from '../resourcePolicy.ts'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.tsx'
import { loadSocialOverview, type SocialOverview } from '../services/social.ts'

const emptyOverview: SocialOverview = { friends: [], favoriteIds: [], incoming: [], outgoing: [], blocked: [] }
const pending=new Map<string,Promise<SocialOverview>>()
function sharedOverview(id:string){
 const inflight=pending.get(id)
 if(inflight)return inflight
 const next=loadSocialOverview(id).finally(()=>pending.delete(id))
 pending.set(id,next)
 return next
}
const REFRESH_INTERVAL_MS = 5_000

export function useSocialOverview() {
  const { user } = useAuth()
  const [overview, setOverview] = useState<SocialOverview>(emptyOverview)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (showLoading = true) => {
    if (!user) {
      setOverview(emptyOverview)
      setLoading(false)
      setError(null)
      return
    }
    if (showLoading) setLoading(true)
    setError(null)
    try {
      setOverview(await sharedOverview(user.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load APX Social. Try again.')
    } finally {
      if (showLoading) setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => {
      if (optionalWork()) void refresh(false)
    }, REFRESH_INTERVAL_MS)
    function onFocus() { void refresh(false) }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])
  return { overview, loading, error, refresh }
}
