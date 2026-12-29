import { skillInstallJournalPath } from '../install/skill-install-recovery'
import {
  skillRemovalJournalPath,
  skillRemovalPathExists
} from '../managed-remove/skill-remove-recovery'
import { skillPlacementJournalPath } from '../provider-placement/skill-placement-recovery-journal'
import { skillDeleteJournalPath } from '../skill-delete/skill-delete-recovery'

// Delete has no ordering relationship with the managed journals. Never guess which came first.
export async function guardSkillJournals(
  stateDirectory: string,
  canonicalPath: string,
  operation: 'managed' | 'delete' | 'startup'
): Promise<void> {
  const deleting = await skillRemovalPathExists(
    skillDeleteJournalPath(stateDirectory, canonicalPath)
  )
  if (operation !== 'delete' && !deleting) {
    return
  }
  if (
    operation === 'managed' ||
    (
      await Promise.all(
        [skillInstallJournalPath, skillRemovalJournalPath, skillPlacementJournalPath].map((path) =>
          skillRemovalPathExists(path(stateDirectory, canonicalPath))
        )
      )
    ).some(Boolean)
  ) {
    throw new Error('skill-transaction-journal-conflict')
  }
}
