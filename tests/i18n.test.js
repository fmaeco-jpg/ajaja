import assert from 'node:assert/strict'
import test from 'node:test'
import { kindLabel, localeOf, statusLabel, t } from '../src/shared/i18n.js'

test('localeOf resolves German and English BCP-47 tags', () => {
  assert.equal(localeOf('de'), 'de')
  assert.equal(localeOf('de-DE'), 'de')
  assert.equal(localeOf('DE-AT'), 'de')
  assert.equal(localeOf('en-US'), 'en')
  assert.equal(localeOf('fr-FR'), 'en')
  assert.equal(localeOf(null), 'en')
})

test('t returns localized labels and falls back to key', () => {
  assert.equal(t('de', 'tabCockpit'), 'Cockpit')
  assert.equal(t('de', 'extApprove'), 'Freigeben & aktivieren')
  assert.equal(t('en', 'extApprove'), 'Approve & activate')
  assert.equal(t('de', 'nonExistentKey'), 'nonExistentKey')
  assert.equal(kindLabel('de', 'dsh-plugin'), 'DSH Cordis-Plugin')
  assert.equal(statusLabel('en', 'pending_approval'), 'Pending approval')
})
