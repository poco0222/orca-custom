import { useState } from 'react'
import { createPortal } from 'react-dom'
import { defineFixture } from '@/component-fixtures/component-fixture'
import SidebarHeader from '../../chrome/SidebarHeader'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ProjectsCollapseAllButton } from './ProjectsCollapseAllButton'
import { useProjectsCollapseShortcut } from './use-projects-collapse-shortcut'

function CollapseControl() {
  const [collapsed, setCollapsed] = useState(false)
  const toggle = () => setCollapsed((value) => !value)
  useProjectsCollapseShortcut(true, toggle)
  return <ProjectsCollapseAllButton allCollapsed={collapsed} onToggle={toggle} />
}

function ProjectsHeader() {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  const sidebarBody = useAppStoreKey('sidebarBody')
  return (
    <div className="h-80 w-80 bg-worktree-sidebar">
      <SidebarHeader onWorkspaceBoardMenuOpenChange={() => {}} projectsCollapseTarget={setTarget} />
      {target && sidebarBody !== 'agents' ? createPortal(<CollapseControl />, target) : null}
    </div>
  )
}

export const header = defineFixture({
  width: 760,
  store: {
    persistedUIReady: true,
    groupBy: 'repo',
    sidebarBody: 'workspaces'
  },
  render: () => <ProjectsHeader />
})
