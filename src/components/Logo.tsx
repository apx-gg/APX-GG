import wordmark from '../assets/apx-wordmark.png'

export function Logo() {
  return (
    <img
      src={wordmark}
      alt="APX.GG — Overcome"
      className="block h-auto w-44 select-none"
      draggable={false}
      style={{ mixBlendMode: 'lighten' }}
    />
  )
}
