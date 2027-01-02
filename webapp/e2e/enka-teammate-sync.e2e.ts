import { expect, test, type Page } from '@playwright/test'
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from './default-agent-helper'
import { createEmptyInventoryStore } from '../../core/inventory-model.js'

const special = 'yaojiayin.special_aria_buff'
const core = 'yaojiayin.core_andante_atk'

async function saved(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('zzz-calculator.webapp.build.v1')!).byOwner.default.byAgent.ye_shunguang)
}

async function setImportedLevel(page: Page, level: number, cinemaLevel = 2) {
  await page.evaluate(value => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('zzz-calculator-user-store', 1)
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction('state', 'readwrite')
      transaction.oncomplete = () => { db.close(); resolve() }
      transaction.onerror = () => { db.close(); reject(transaction.error) }
      transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error('Seed transaction aborted')) }
      const state = transaction.objectStore('state')
      const get = state.get('userDriveDiscStore')
      get.onsuccess = () => {
        const store = get.result ?? value.emptyStore
        store.driveDiscLoadouts = [{
          id: 'manual-yao', name: '手选方案', agentId: 'yaojiayin', ownerId: 'default', driveDiscIdsBySlot: {},
        }]
        store.enkaImportState ??= { version: 1, byOwner: {} }
        store.enkaImportState.byOwner.default = {
          binding: { uid: '123456789', boundAt: '2026-10-02T00:00:00Z', lastImportedAt: '2026-10-02T00:00:00Z' },
          history: { version: 1, byAgent: { yaojiayin: {
            agentId: 'yaojiayin', agentName: '耀嘉音', uid: '123456789', completeness: 'full',
            firstImportedAt: '2026-10-02T00:00:00Z', lastImportedAt: '2026-10-02T00:00:00Z',
            snapshot: { coreSkillLevel: 6, cinemaLevel: value.cinemaLevel, skillLevels: { special: value.level }, driveDiscCount: 0, driveDiscSourceCount: 0, wEngine: null },
          } } },
        }
        state.put(store, 'userDriveDiscStore')
      }
    }
  }), { level, cinemaLevel, emptyStore: createEmptyInventoryStore() })
}

async function seed(page: Page, origin: 'adminDefault' | 'legacyUser' = 'adminDefault') {
  await page.goto('/')
  await expect(page.getByTestId('open-buff-picker')).toBeEnabled()
  await setImportedLevel(page, 12)
  await page.addInitScript(({ special, core, origin, defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem('enka-teammate-sync-seeded')) return
    sessionStorage.setItem('enka-teammate-sync-seeded', '1')
    const config = {
      agentLevel: 60,
      buffPickerState: {
        origin,
        manualKeys: [`enabled:${core}`],
        teammateSlots: [{ teammateId: 'yaojiayin', cinemaLevel: 0 }, null],
      },
      combat: { activeBuffIds: [special], addedBuffs: [], runtimeInputs: {
        [special]: { effects: { yaojiayin_special_aria_dmg_bonus: { sourceValue: 16, coverage: 0.5 } } },
        [core]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2900 } } },
      } },
    }
    const document = { version: 2, currentOwnerId: 'default', byOwner: { default: { currentAgentId: 'ye_shunguang', byAgent: { ye_shunguang: config } } } }
    for (const key of ['zzz-calculator.webapp.build.v1', 'zzz-calculator.homeSelection.v1']) localStorage.setItem(key, JSON.stringify(document))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { special, core, origin, defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })
  await page.reload()
  await expect(page.getByTestId('open-buff-picker')).toBeEnabled()
}

async function openPicker(page: Page) {
  await page.getByTestId('open-buff-picker').click()
  await expect(page.locator(`[data-buff-id="${special}"]`)).toBeVisible()
}

test('imported teammate adoption, three refresh saves, retry and concurrent source rejection', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await seed(page)
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await page.reload()
    await openPicker(page)
    await expect(page.locator(`[data-buff-id="${core}"]`)).not.toHaveClass(/is-selected/)
    await page.getByRole('button', { name: '应用选择', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  const adopted = await saved(page)
  expect(adopted.buffPickerState.origin).toBe('adminDefault')
  expect(adopted.buffPickerState.manualKeys).toContain(`enabled:${core}`)
  expect(adopted.buffPickerState.teammateSlots[0].cinemaLevel).toBe(2)
  expect(adopted.combat.runtimeInputs[special].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ enabled: true, coverage: 0.5 })
  await openPicker(page)
  await page.locator(`[data-buff-id="${core}"] .buff-row-toggle`).click()
  await page.evaluate(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === 'zzz-calculator.homeSelection.v1') {
        Storage.prototype.setItem = original
        throw new Error('e2e-one-shot-save-failure')
      }
      return original.call(this, key, value)
    }
  })
  await page.getByRole('button', { name: '应用选择', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'e2e-one-shot-save-failure' })).toBeVisible()
  expect((await saved(page)).combat.activeBuffIds).not.toContain(core)
  await expect(page.locator(`[data-buff-id="${core}"]`)).toHaveClass(/is-selected/)
  await page.getByRole('button', { name: '应用选择', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect((await saved(page)).combat.activeBuffIds).toContain(core)

  await openPicker(page)
  const other = await page.context().newPage()
  await other.goto('/')
  await expect(other.getByTestId('open-buff-picker')).toBeEnabled()
  await setImportedLevel(other, 9, 6)
  await page.getByRole('button', { name: '应用选择', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '账号、配装或导入资料已变化' })).toBeVisible()
  await expect(page.locator(`[data-buff-id="${core}"]`)).toHaveClass(/is-selected/)
  await other.close()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.reload()
  await expect(page.getByTestId('open-buff-picker')).toBeEnabled()
  await openPicker(page)
  const card = page.locator(`[data-buff-id="${special}"]`)
  await expect(card.locator('.buff-row-toggle')).toHaveText('特殊技（16级）')
  await expect(card.locator('.runtime-grid input')).toHaveCount(0)
  await expect(card.locator('.buff-effect-row-copy')).toHaveText([/\+12%/, /\+31%/])
  expect((await saved(page)).combat.runtimeInputs[special].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ enabled: true, coverage: 0.5 })
  expect(errors).toEqual([])
})

test('legacy teammate state keeps manual facts on refresh until explicit resync', async ({ page }) => {
  await seed(page, 'legacyUser')
  await openPicker(page)
  await expect(page.locator(`[data-buff-id="${core}"]`)).not.toHaveClass(/is-selected/)
  await page.getByRole('button', { name: '应用选择', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const preserved = await saved(page)
  expect(preserved.buffPickerState.origin).toBe('legacyUser')
  expect(preserved.buffPickerState.teammateSlots[0].cinemaLevel).toBe(0)
  expect(preserved.combat.runtimeInputs[special].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ enabled: true, coverage: 0.5 })

  await page.reload()
  await expect(page.getByTestId('open-buff-picker')).toBeEnabled()
  await openPicker(page)
  const resyncBtn = page.getByRole('button', { name: '重置为导入配置' })
  if (!(await resyncBtn.isVisible())) {
    await page.getByTestId('team-more-trigger-0').click()
  }
  // 下拉选项与重置按钮位置重叠时，鼠标必须能直接选中方案。
  const loadout = page.getByTestId('teammate-loadout-0')
  await loadout.click()
  await page.locator('.n-base-select-option:visible').filter({ hasText: '手选方案' }).click()
  await expect(loadout).toContainText('手选方案')
  await resyncBtn.click()
  await expect(page.getByTestId('buff-picker-resync-notice')).toContainText('已重置为导入配置')
  if (!(await resyncBtn.isVisible())) {
    await page.getByTestId('team-more-trigger-0').click()
  }
  await expect(resyncBtn).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.locator(`[data-buff-id="${core}"]`)).toHaveClass(/is-selected/)
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect((await saved(page)).buffPickerState).toEqual(preserved.buffPickerState)
  expect((await saved(page)).combat).toEqual(preserved.combat)

  await openPicker(page)
  await expect(page.locator(`[data-buff-id="${core}"]`)).not.toHaveClass(/is-selected/)
  if (!(await resyncBtn.isVisible())) {
    await page.getByTestId('team-more-trigger-0').click()
  }
  await resyncBtn.click()
  await expect(page.getByTestId('buff-picker-resync-notice')).toContainText('已重置为导入配置')
  await page.getByRole('button', { name: '应用选择', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  const resynced = await saved(page)
  expect(resynced.combat.activeBuffIds).toContain(core)
  expect(resynced.buffPickerState.teammateSlots[0].cinemaLevel).toBe(2)
  expect(resynced.combat.runtimeInputs[special].effects.yaojiayin_special_aria_dmg_bonus).not.toHaveProperty('sourceValue')
  expect(resynced.combat.runtimeInputs[special].effects.yaojiayin_special_aria_dmg_bonus.coverage).toBe(0.5)
  expect(resynced.combat.runtimeInputs[core].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2900)
  expect(resynced.buffPickerState.manualKeys ?? []).not.toContain(`enabled:${core}`)
  await page.reload()
  await expect(page.getByTestId('open-buff-picker')).toBeEnabled()
  expect((await saved(page)).buffPickerState).toEqual(resynced.buffPickerState)
  expect((await saved(page)).combat).toEqual(resynced.combat)
})
