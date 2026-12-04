import { useEffect, useRef } from 'react'
import type { RemoteVideoTrack } from 'livekit-client'

export function StreamViewer({ track, label, onStopWatching }: { track: RemoteVideoTrack; label: string; onStopWatching: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    track.attach(video)
    video.autoplay = true
    video.playsInline = true
    void video.play().catch(() => undefined)
    return () => { track.detach(video); video.srcObject = null }
  }, [track])

  return <div className="overflow-hidden rounded-lg border border-line bg-background">
    <div className="flex items-center gap-2 border-b border-line px-2.5 py-2"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"/><span className="min-w-0 flex-1 truncate text-[10px] font-medium text-ink">Watching {label}</span><button type="button" onClick={onStopWatching} className="text-[9px] text-muted underline-offset-2 hover:text-ink hover:underline">Stop watching</button></div>
    <video ref={videoRef} className="block aspect-video w-full bg-black object-contain" aria-label={`${label}'s shared screen`}/>
  </div>
}
