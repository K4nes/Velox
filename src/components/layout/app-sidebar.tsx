import { NavLink, useLocation } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { navGroups } from '@/config/nav'
import { preloadRoute } from '@/config/routes'

export function AppSidebar() {
  const { pathname } = useLocation()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex h-12 w-full items-center gap-2 p-2">
          <img
            src="/velox-logo.png"
            alt="Velox logo"
            className="size-8 shrink-0 object-contain"
          />
          <div className="flex flex-col group-data-[collapsible=icon]:hidden">
            <p className="font-heading text-sm font-semibold">Velox</p>
            <p className="text-xs text-sidebar-foreground/70">
              {`v${__APP_VERSION__}`}
            </p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {navGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) =>
                  'children' in item ? (
                    <Collapsible
                      key={item.title}
                      asChild
                      defaultOpen={pathname.startsWith(item.prefix)}
                      className="group/collapsible"
                    >
                      <SidebarMenuItem>
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            isActive={pathname.startsWith(item.prefix)}
                            tooltip={item.title}
                            onPointerEnter={() => {
                              for (const child of item.children) {
                                preloadRoute(child.to)
                              }
                            }}
                            onFocus={() => {
                              for (const child of item.children) {
                                preloadRoute(child.to)
                              }
                            }}
                          >
                            <item.icon />
                            <span>{item.title}</span>
                            <ChevronRight
                              aria-hidden="true"
                              className="ms-auto motion-safe:transition-transform motion-safe:duration-150 ease-[var(--ease-out)] group-data-open/collapsible:rotate-90"
                            />
                          </SidebarMenuButton>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <SidebarMenuSub>
                            {item.children.map((child) => (
                              <SidebarMenuSubItem key={child.title}>
                                <SidebarMenuSubButton
                                  asChild
                                  isActive={pathname.startsWith(child.to)}
                                >
                                  <NavLink
                                    to={child.to}
                                    onPointerEnter={() => preloadRoute(child.to)}
                                    onFocus={() => preloadRoute(child.to)}
                                  >
                                    <child.icon />
                                    <span>{child.title}</span>
                                  </NavLink>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            ))}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </SidebarMenuItem>
                    </Collapsible>
                  ) : (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        asChild
                        isActive={pathname.startsWith(item.to)}
                        tooltip={item.title}
                      >
                        <NavLink
                          to={item.to}
                          onPointerEnter={() => preloadRoute(item.to)}
                          onFocus={() => preloadRoute(item.to)}
                        >
                          <item.icon />
                          <span>{item.title}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
