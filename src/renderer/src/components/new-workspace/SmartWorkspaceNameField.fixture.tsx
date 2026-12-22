import { useState } from 'react'
import { useAppStore } from '@/store'
import { defineFixture } from '../../component-fixtures/component-fixture'
import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import SmartWorkspaceNameField from './SmartWorkspaceNameField'
import type { SmartWorkspaceNameFieldProps } from './name-field/smart-workspace-name-field-model'

const repo: Repo = {
  id: 'repo-orca',
  path: '/Users/dev/orca',
  displayName: 'orca',
  badgeColor: '#64748b',
  addedAt: 0
}

function item(type: GitHubWorkItem['type'], number: number, title: string): GitHubWorkItem {
  return {
    id: `${type}:${number}`,
    type,
    number,
    title,
    state: 'open',
    url: `https://github.com/acme/orca/${type === 'pr' ? 'pull' : 'issues'}/${number}`,
    labels: [],
    updatedAt: '2026-11-12T00:00:00.000Z',
    author: 'dev',
    repoId: repo.id
  }
}

const items = [
  item('issue', 412, 'Align scope pickers inside the workspace source results popover'),
  item('pr', 389, 'Keep the composer search input stationary across source tabs')
]

function Preview() {
  const [value, setValue] = useState('')
  const [selectedSource, setSelectedSource] =
    useState<SmartWorkspaceNameFieldProps['selectedSource']>(null)
  return (
    <div className="h-60 rounded-xl border border-border bg-background p-4">
      <SmartWorkspaceNameField
        repos={[repo]}
        selectedRepo={repo}
        repoId={repo.id}
        onRepoChange={() => {}}
        value={value}
        onValueChange={setValue}
        onGitHubItemSelect={(selected) =>
          setSelectedSource({
            kind: selected.type === 'pr' ? 'github-pr' : 'github-issue',
            label: `#${selected.number} ${selected.title}`,
            url: selected.url
          })
        }
        onBranchSelect={(refName) => setSelectedSource({ kind: 'branch', label: refName })}
        selectedSource={selectedSource}
        onClearSelectedSource={() => setSelectedSource(null)}
      />
    </div>
  )
}

export const github = defineFixture({
  width: 480,
  setup: () =>
    useAppStore.setState({
      repos: [repo],
      fetchWorkItems: async () => items,
      getCachedWorkItems: () => items
    }),
  render: () => <Preview />,
  interact: async (frame) => {
    await new Promise((resolve) => setTimeout(resolve, 60))
    const tab = frame.querySelector<HTMLElement>('[data-smart-name-mode="github"]')
    if (!tab) {
      throw new Error('Missing GitHub source tab')
    }
    tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    tab.click()
    await new Promise((resolve) => setTimeout(resolve, 260))
  }
})
