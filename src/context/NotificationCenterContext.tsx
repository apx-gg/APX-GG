import { createContext, useContext, type ReactNode } from 'react'
import { useNotificationCenter } from '../hooks/useNotificationCenter.ts'

const NotificationCenterContext = createContext<ReturnType<typeof useNotificationCenter> | null>(null)

export function NotificationCenterProvider({ children }: { children: ReactNode }) {
  const center = useNotificationCenter()
  return <NotificationCenterContext.Provider value={center}>{children}</NotificationCenterContext.Provider>
}

export function useNotificationCenterView() {
  const center = useContext(NotificationCenterContext)
  if (!center) throw new Error('The notification menu requires the notification center.')
  return center
}
