import type { IconComponent } from 'reicon-react'
import { cn } from 'cn'

type ReiconFrameProps = {
  icon: IconComponent
  className?: string
  weight?: 'Outline' | 'Filled'
}

// Reicon glyph at 18px with 1.5px stroke inside a transparent 24x24px frame.
export function ReiconFrame({
  icon: Icon,
  className,
  weight = 'Outline',
}: ReiconFrameProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center bg-transparent',
        className,
      )}
    >
      <Icon size={18} strokeWidth={1.5} weight={weight} />
    </span>
  )
}
