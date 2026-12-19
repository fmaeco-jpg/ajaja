// Check scenarios for `orca plugin check` and `orca plugin shot --scenario <name>`.

import { defineCheck } from 'orca/testing'

export default defineCheck({
  empty: {
    locale: 'de'
  },
  'pending approval': {
    locale: 'de',
    storage: {
      extensions: [
        {
          id: 'git-guard-abc123',
          name: 'Git Review Guard',
          kind: 'rule',
          status: 'pending_approval',
          description: 'Prüft Diffs und Tests vor jedem Commit.',
          sourceIdeaId: null,
          projectName: 'ajaja',
          projectPath: null,
          version: '0.1.0',
          hash: 'deadbeef01234567',
          files: [{ path: 'rules/git-review-guard.md', content: '# Git Review Guard\n' }],
          targetPath: null,
          automationId: null,
          validation: { ok: true, score: 100, findings: [] },
          revisions: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
          approvedAt: null,
          lastError: null
        }
      ],
      ideas: [
        {
          id: 'idea-1',
          title: 'PR Review Workflow',
          instruction: 'Automatische Checkliste für PR-Reviews generieren.',
          kind: 'skill',
          projectId: null,
          projectName: 'ajaja',
          projectPath: null,
          source: 'panel',
          status: 'open',
          linkedExtensionId: null,
          createdAt: Date.now(),
          updatedAt: Date.now()
        }
      ]
    }
  }
})
