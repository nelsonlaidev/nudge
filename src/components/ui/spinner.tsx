import { cn } from 'cn'
import { LoaderCircleIcon } from 'lucide-react'

function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
  return (
    <LoaderCircleIcon
      data-slot='spinner'
      // svg spinner uses role="status" for screen reader announcements
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role='status'
      aria-label='Loading'
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  )
}

export { Spinner }
