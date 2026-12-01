import { Link } from 'react-router-dom'
import wordmark from '../assets/apx-mark.png'
import { cn } from '../lib/cn.ts'

export function Logo({ className }: { className?: string }) {
  return (
    <Link
      to="/"
      aria-label="Go to APX home"
      className={cn(
        'group flex w-40 flex-col items-center rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent',
        className,
      )}
    >
      <span
        className="relative block w-full"
        style={{ filter: 'drop-shadow(0 1px 5px rgba(225, 29, 72, 0.22)) drop-shadow(0 1px 1px rgba(255, 255, 255, 0.08))' }}
      >
        <img
          src={wordmark}
          alt="APX"
          className="block h-auto w-full select-none"
          draggable={false}
        />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox="0 0 671 177"
          preserveAspectRatio="none"
        >
          <path fill="var(--apx-accent)" d="M438 11H492L664 166H606Z" />
          <path fill="var(--apx-accent)" d="M432 166H488L659 11H605Z" />
        </svg>
      </span>
      <span className="grid max-h-0 translate-y-[-3px] overflow-hidden text-[8px] font-semibold tracking-[0.34em] text-accent-soft opacity-0 transition-[max-height,margin,opacity,transform] duration-300 ease-out group-hover:mt-1 group-hover:max-h-4 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:mt-1 group-focus-visible:max-h-4 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
        OVERCOME
      </span>
    </Link>
  )
}
