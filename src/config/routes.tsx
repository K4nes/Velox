import { lazy, type ComponentType, type ReactElement } from 'react'
import {
  ArrowLeftRight,
  BadgeCheck,
  Briefcase,
  CalendarDays,
  CreditCard,
  Gem,
  Infinity,
  ListChecks,
  PackageMinus,
  Settings,
  TrendingUp,
  Users,
  Wallet,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { MintTasksPage } from '@/pages/mint/tasks'

function lazyPage<T extends Record<string, unknown>, K extends keyof T>(
  load: () => Promise<T>,
  exportName: K
) {
  let promise: Promise<{ default: ComponentType }> | undefined
  const loadDefault = () => {
    if (!promise) {
      promise = load().then((mod) => ({
        default: mod[exportName] as ComponentType,
      }))
    }
    return promise
  }
  return {
    Component: lazy(loadDefault),
    preload: loadDefault,
  }
}

const mintEligibility = lazyPage(() => import('@/pages/mint/eligibility'), 'MintEligibilityPage')
const pnlCard = lazyPage(() => import('@/pages/pnl/card'), 'PnlCardPage')
const pnlMonthly = lazyPage(() => import('@/pages/pnl/monthly'), 'PnlMonthlyPage')
const pnlLifetime = lazyPage(() => import('@/pages/pnl/lifetime'), 'PnlLifetimePage')
const portfolio = lazyPage(() => import('@/pages/portfolio'), 'PortfolioPage')
const bulkSell = lazyPage(() => import('@/pages/bulk-sell'), 'BulkSellPage')
const instantSell = lazyPage(() => import('@/pages/instant-sell'), 'InstantSellPage')
const transfer = lazyPage(() => import('@/pages/transfer'), 'TransferPage')
const swap = lazyPage(() => import('@/pages/swap'), 'SwapPage')
const walletProfiles = lazyPage(() => import('@/pages/wallet-profiles'), 'WalletProfilesPage')
const settings = lazyPage(() => import('@/pages/settings'), 'SettingsPage')

// The single route table. `router.tsx` derives its children from it and
// `config/nav.ts` derives the sidebar groups, so a path or a title is written
// once and cannot disagree with itself.
export type RouteLeaf = {
  path: string
  title: string
  icon: LucideIcon
  element: ReactElement
  preload?: () => Promise<unknown>
}

export type RouteBranch = {
  title: string
  icon: LucideIcon
  children: RouteLeaf[]
}

type RouteEntry = RouteLeaf | RouteBranch

export type RouteGroup = {
  label: string
  items: RouteEntry[]
}

export const routeTable: RouteGroup[] = [
  {
    label: 'Platform',
    items: [
      {
        title: 'Mint',
        icon: Gem,
        children: [
          {
            path: '/mint/tasks',
            title: 'Tasks',
            icon: ListChecks,
            element: <MintTasksPage />,
          },
          {
            path: '/mint/eligibility',
            title: 'Eligibility',
            icon: BadgeCheck,
            element: <mintEligibility.Component />,
            preload: mintEligibility.preload,
          },
        ],
      },
      {
        title: 'PnL',
        icon: TrendingUp,
        children: [
          {
            path: '/pnl/card',
            title: 'PnL Card',
            icon: CreditCard,
            element: <pnlCard.Component />,
            preload: pnlCard.preload,
          },
          {
            path: '/pnl/monthly',
            title: 'Monthly PnL',
            icon: CalendarDays,
            element: <pnlMonthly.Component />,
            preload: pnlMonthly.preload,
          },
          {
            path: '/pnl/lifetime',
            title: 'Lifetime PnL',
            icon: Infinity,
            element: <pnlLifetime.Component />,
            preload: pnlLifetime.preload,
          },
        ],
      },
      {
        path: '/portfolio',
        title: 'Portfolio',
        icon: Briefcase,
        element: <portfolio.Component />,
        preload: portfolio.preload,
      },
      {
        path: '/bulk-sell',
        title: 'Bulk Sell',
        icon: PackageMinus,
        element: <bulkSell.Component />,
        preload: bulkSell.preload,
      },
      {
        path: '/instant-sell',
        title: 'Instant Sell',
        icon: Zap,
        element: <instantSell.Component />,
        preload: instantSell.preload,
      },
      {
        path: '/transfer',
        title: 'Transfer',
        icon: ArrowLeftRight,
        element: <transfer.Component />,
        preload: transfer.preload,
      },
      {
        path: '/swap',
        title: 'Swap',
        icon: Wallet,
        element: <swap.Component />,
        preload: swap.preload,
      },
      {
        path: '/wallet-profiles',
        title: 'Wallet Profiles',
        icon: Users,
        element: <walletProfiles.Component />,
        preload: walletProfiles.preload,
      },
      {
        path: '/settings',
        title: 'Settings',
        icon: Settings,
        element: <settings.Component />,
        preload: settings.preload,
      },
    ],
  },
]

const routePreloaders = new Map<string, () => Promise<unknown>>(
  routeTable.flatMap((group) =>
    group.items
      .flatMap((item) => ('children' in item ? item.children : [item]))
      .flatMap((leaf) => (leaf.preload ? [[leaf.path, leaf.preload] as const] : []))
  )
)

export function preloadRoute(path: string): void {
  const preload = routePreloaders.get(path)
  if (preload) {
    void preload()
  }
}

export function preloadAllRoutes(): void {
  for (const preload of routePreloaders.values()) {
    void preload()
  }
}
