import { Link, useRouterState } from '@tanstack/react-router'
import {
  BellIcon,
  BellRingIcon,
  CalendarDaysIcon,
  CreditCardIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  MenuIcon,
  SettingsIcon,
} from 'lucide-react'
import { useState } from 'react'

import { LocaleSwitcher } from '@/components/locale-switcher'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'

type NavLinksProps = {
  onNavigate?: () => void
}

function NavLinks(props: NavLinksProps) {
  const { onNavigate } = props
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  const navItems = [
    { to: '/', label: m.nav_overview(), icon: LayoutDashboardIcon },
    { to: '/reminders', label: m.nav_reminders(), icon: BellIcon },
    { to: '/expirations', label: m.nav_expirations(), icon: KeyRoundIcon },
    { to: '/subscriptions', label: m.nav_subscriptions(), icon: CreditCardIcon },
    { to: '/calendar', label: m.nav_calendar(), icon: CalendarDaysIcon },
    { to: '/settings', label: m.nav_settings(), icon: SettingsIcon },
  ] as const

  return (
    <nav className='flex flex-col gap-1' aria-label={m.nav_aria_label()}>
      {navItems.map((item) => {
        const Icon = item.icon
        const isActive = item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)

        return (
          <Button
            key={item.to}
            variant={isActive ? 'secondary' : 'ghost'}
            className={cn('justify-start', isActive && 'font-medium')}
            onClick={onNavigate}
            render={<Link to={item.to} />}
            nativeButton={false}
          >
            <Icon data-icon='inline-start' />
            {item.label}
          </Button>
        )
      })}
    </nav>
  )
}

type MainLayoutProps = {
  children: React.ReactNode
}

export function MainLayout(props: MainLayoutProps) {
  const { children } = props
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <div className='flex min-h-screen bg-background text-foreground'>
      <aside className='hidden w-60 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground md:flex'>
        <div className='flex h-14 items-center gap-2.5 px-4'>
          <div className='flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground'>
            <BellRingIcon className='size-4' />
          </div>
          <div className='flex flex-col'>
            <span className='text-sm font-semibold tracking-tight'>{m.app_name()}</span>
            <span className='text-xs text-muted-foreground'>{m.app_tagline()}</span>
          </div>
        </div>
        <Separator />
        <div className='flex-1 p-3'>
          <NavLinks />
        </div>
        <Separator />
        <div className='flex items-center justify-between gap-2 p-3'>
          <ThemeToggle />
          <LocaleSwitcher />
        </div>
      </aside>

      <div className='flex min-w-0 flex-1 flex-col'>
        <header className='flex h-14 items-center justify-between border-b bg-background px-4 md:hidden'>
          <div className='flex items-center gap-2.5'>
            <div className='flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground'>
              <BellRingIcon className='size-4' />
            </div>
            <span className='text-sm font-semibold tracking-tight'>{m.app_name()}</span>
          </div>

          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger render={<Button variant='outline' size='icon-sm' aria-label={m.nav_open_menu()} />}>
              <MenuIcon />
            </SheetTrigger>
            <SheetContent side='left' className='w-64 p-0'>
              <SheetHeader className='border-b'>
                <SheetTitle>{m.app_name()}</SheetTitle>
                <SheetDescription>{m.app_description()}</SheetDescription>
              </SheetHeader>
              <div className='p-3'>
                <NavLinks
                  onNavigate={() => {
                    setMobileOpen(false)
                  }}
                />
              </div>
              <SheetFooter className='flex-row items-center justify-between border-t'>
                <ThemeToggle />
                <LocaleSwitcher />
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </header>

        <main className='flex-1 p-4 sm:p-6'>
          <div className='mx-auto flex w-full max-w-5xl flex-col gap-6'>{children}</div>
        </main>
      </div>
    </div>
  )
}
