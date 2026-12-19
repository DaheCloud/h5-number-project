<script setup lang="ts">
defineOptions({ name: 'FilterNumbersPage' })
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from '@/utils/feedback'
import type { SelectionGroup, Snapshot } from '@/stores/workbench'
import {
  DIM_LABELS,
  FILTER_TABS,
  useFilterWorkbench,
  type ActionMode,
  type ActiveChip,
  type QuickCombo,
  type TabKey,
  type ViewMode,
} from './useFilterWorkbench'
import ResultSandbox from './components/ResultSandbox.vue'
import WorkbenchControlDeck from './components/WorkbenchControlDeck.vue'

const router = useRouter()
const {
  numbers,
  matchedNumbers,
  matchedIds,
  missReasons,
  waveStats,
  usedCount,
  tabCounts,
  chipGroups,
  conflicts,
  distributions,
  activeGroups,
  activeTab,
  actionMode,
  viewMode,
  stageCollapsed,
  showAttr,
  manualKill,
  manualLock,
  pool,
  undoDisabled,
  redoDisabled,
  addedIds,
  removedIds,
  schemes,
  selectionGroups,
  selectionGroupLabels,
  groupHitNumbers,
  setGroupHitNumber,
  clearGroupHitNumber,
  stateOf,
  toggleCondition,
  toggleExclude,
  setManual,
  removeChip,
  clearAll,
  undo,
  redo,
  applyQuickCombo,
  quickCombos,
  comboUsage,
  toggleStage,
  expandStage,
  saveScheme,
  loadScheme,
  deleteScheme,
  buildOutput,
  addSelection,
  deleteSelection,
  deleteSelectionGroup,
  cloneSelections,
  restoreSelections,
  applyRecordSnapshot,
  clearSelections,
  renameGroup,
} = useFilterWorkbench()

const views: { key: ViewMode; label: string }[] = [
  { key: 'sandbox', label: '沙盘' },
  { key: 'matched', label: '仅命中' },
  { key: 'dist', label: '分布' },
]

const showMore = ref(false)
const showSchemes = ref(false)
const showOutput = ref(false)
const showLogs = ref(false)
const showPickConfirm = ref(false)
const schemeName = ref('')

/** 条件标签是否展开：条件多时默认只露两行，避免首屏被条件占满 */
const chipsExpanded = ref(false)
/** 超过该数量才提供展开/收起，避免少量条件时出现无意义的按钮 */
const CHIPS_COLLAPSE_THRESHOLD = 8

/** 分隔符：空格 / 逗号 / 换行 / 自定义，选号与输出设置共用并持久化 */
/** 分隔符：空格 / 逗号 / 自定义（换行已移除，需要时用自定义） */
type SeparatorMode = 'space' | 'comma' | 'custom'

const SEPARATOR_KEY = 'workbench-output-separator-v2'
const LEGACY_SEPARATOR_KEY = 'workbench-output-separator'

function isSeparatorMode(value: unknown): value is SeparatorMode {
  return value === 'space' || value === 'comma' || value === 'custom'
}

function readSeparatorPrefs(): { mode: SeparatorMode; custom: string } {
  try {
    const raw = localStorage.getItem(SEPARATOR_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>
        if (isSeparatorMode(record.mode)) {
          return {
            mode: record.mode,
            custom: typeof record.custom === 'string' ? record.custom : '',
          }
        }
      }
    }
    const legacy = localStorage.getItem(LEGACY_SEPARATOR_KEY)
    if (legacy === ',') return { mode: 'comma', custom: '' }
    if (legacy === ' ') return { mode: 'space', custom: '' }
  } catch {
    // 隐私模式下不可读，回退空格
  }
  return { mode: 'space', custom: '' }
}

const initialSeparator = readSeparatorPrefs()
const separatorMode = ref<SeparatorMode>(initialSeparator.mode)
const customSeparator = ref(initialSeparator.custom)

/** 实际用于拼接号码的分隔符；自定义为空时回退空格 */
const outputSeparator = computed(() => {
  if (separatorMode.value === 'comma') return ','
  if (separatorMode.value === 'custom') return customSeparator.value || ' '
  return ' '
})

const outputWithConditions = ref(false)

watch([separatorMode, customSeparator], () => {
  try {
    localStorage.setItem(SEPARATOR_KEY, JSON.stringify({
      mode: separatorMode.value,
      custom: customSeparator.value,
    }))
  } catch {
    // 同上
  }
})

const outputPreview = computed(() => buildOutput(outputSeparator.value, outputWithConditions.value))

/** 当前生效条件总数（含手动微调与号码池） */
const totalChipCount = computed(() => chipGroups.value.reduce(
  (total, group) => total + group.chips.length,
  0,
))

const separatorOptions: { mode: SeparatorMode; label: string }[] = [
  { mode: 'space', label: '空格' },
  { mode: 'comma', label: '逗号' },
  { mode: 'custom', label: '自定义' },
]

function onClickLeft() {
  router.back()
}

function selectView(mode: ViewMode) {
  viewMode.value = mode
  if (stageCollapsed.value) expandStage()
}

function setActiveTab(tab: TabKey) {
  activeTab.value = tab
}

function setActionMode(mode: ActionMode) {
  actionMode.value = mode
}

function onQuickCombo(combo: QuickCombo) {
  applyQuickCombo(combo)
}

function onSaveScheme() {
  const name = schemeName.value.trim()
  saveScheme(name || `方案 ${schemes.value.length + 1}`)
  schemeName.value = ''
}
function onLoadScheme(id: string) {
  loadScheme(id)
  showSchemes.value = false
}

async function copyText(text: string, okMessage: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      toast(okMessage, 'success')
      return
    }
  } catch {
    // 非安全上下文或权限被拒绝时走降级复制
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  try {
    document.execCommand('copy')
    toast(okMessage, 'success')
  } catch {
    toast('复制失败，请手动复制', 'error')
  } finally {
    document.body.removeChild(textarea)
  }
}

function copyMatched() {
  if (matchedNumbers.value.length === 0) {
    toast('当前没有可复制的号码', 'error')
    return
  }
  copyText(buildOutput(outputSeparator.value, outputWithConditions.value), `已复制 ${matchedNumbers.value.length} 个号码`)
}

function copyFromPanel() {
  if (matchedNumbers.value.length === 0) {
    toast('当前没有可复制的号码', 'error')
    return
  }
  copyText(outputPreview.value, `已复制 ${matchedNumbers.value.length} 个号码`)
  showOutput.value = false
}

function chipImpactText(chip: ActiveChip): string {
  if (chip.impact > 0) return `+${chip.impact}`
  return ''
}

/** 选择记录的时间：列表里只到分钟，秒放在 title 里备查 */
function formatLogTime(at: number): string {
  return new Date(at).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatLogTimeFull(at: number): string {
  return new Date(at).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function pad2(id: number): string {
  return String(id).padStart(2, '0')
}

function formatSelectionIds(ids: number[], separator: string = ' '): string {
  return ids.map(pad2).join(separator)
}

/** 按天归组：一天只出现一个「第 N 组」，当天每次确认是组内的一次筛选 */
interface SelectionItemView {
  id: string
  at: number
  ids: number[]
  conditions: string[]
  /** 组内序号：筛选1、筛选2… */
  subLabel: string
  /** 组内最新的一条 */
  isLatest: boolean
  /** 与组内更早的某条记录号码完全相同时，记录那条的时间 */
  duplicateOf: string | null
  /** 保存时的条件快照；旧记录没有，不能「套用条件」 */
  snapshot?: Snapshot
}

interface SelectionGroupView {
  key: string
  name: string
  label: string
  dateLabel: string
  /** 组内去重后的号码总数 */
  distinctCount: number
  items: SelectionItemView[]
  /** 搜索时为组内记录总数（items 已被过滤）；未搜索时不设置 */
  totalCount?: number
}

function dateKeyOf(at: number): string {
  const date = new Date(at)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/** 分组重命名：点组名进入编辑，留空恢复自动「第N组」 */
const editingGroupKey = ref<string | null>(null)
const groupNameDraft = ref('')

function startEditGroup(group: SelectionGroupView) {
  editingGroupKey.value = group.key
  groupNameDraft.value = group.name
  nextTick(() => {
    const input = document.querySelector<HTMLInputElement>('.wb-group-name-input')
    input?.focus()
    input?.select()
  })
}

function saveGroupName() {
  if (!editingGroupKey.value) return
  renameGroup(editingGroupKey.value, groupNameDraft.value)
  editingGroupKey.value = null
  groupNameDraft.value = ''
}

function cancelEditGroup() {
  editingGroupKey.value = null
  groupNameDraft.value = ''
}

const selectionGroupsView = computed<SelectionGroupView[]>(() => {
  const todayKey = dateKeyOf(Date.now())
  const yesterdayKey = dateKeyOf(Date.now() - 86_400_000)

  return [...selectionGroups.value]
    .sort((a, b) => a.at - b.at)
    .map((group, index) => {
      const asc = [...group.picks].sort((a, b) => a.at - b.at)
      // 按时间正序找出每条记录是否是更早记录的重复
      const firstSeenAt = new Map<string, number>()
      const items: SelectionItemView[] = asc.map((pick, pickIndex) => {
        const idsKey = pick.ids.join(',')
        const earlier = firstSeenAt.get(idsKey)
        if (earlier === undefined) firstSeenAt.set(idsKey, pick.at)
        return {
          id: pick.id,
          at: pick.at,
          ids: pick.ids,
          conditions: pick.conditions ?? [],
          subLabel: `筛选${pickIndex + 1}`,
          isLatest: pickIndex === asc.length - 1,
          duplicateOf: earlier === undefined ? null : formatLogTime(earlier),
          snapshot: pick.snapshot,
        }
      })
      const key = dateKeyOf(group.at)
      const [, month, day] = key.split('-')
      const suffix = key === todayKey ? '今天' : key === yesterdayKey ? '昨天' : ''
      return {
        key: group.id,
        name: group.name,
        label: selectionGroupLabels.value.get(group.id) ?? `第${index + 1}组`,
        dateLabel: `${month}-${day}${suffix ? ` · ${suffix}` : ''}`,
        distinctCount: new Set(asc.flatMap(pick => pick.ids)).size,
        items: items.reverse(),
      }
    })
    .reverse()
})

// ── 记录面板：搜索、号码波色、条件折叠、单条操作、删除撤销 ──

/** 号码 -> 波色，用于号码胶囊着色 */
const waveKeyById = computed(() => new Map(numbers.map(number => [number.id, number.wave.key])))

const logQuery = ref('')

// ── 组内自定义号码：从每天的组头进入，标记后组内含该号码的记录高亮 ──
// 号码标记由 store 持久化（groupHitNumbers），刷新或换页后仍在

const hitDialogGroupId = ref<string | null>(null)
const hitDialogGroupLabel = ref('')
const hitDialogInput = ref('')

function groupHitNumber(groupId: string): number | null {
  return groupHitNumbers.value[groupId] ?? null
}

function isHitItem(item: SelectionItemView, groupId: string): boolean {
  const id = groupHitNumbers.value[groupId]
  return id !== undefined && item.ids.includes(id)
}

function hitTextOf(groupId: string): string {
  const id = groupHitNumbers.value[groupId]
  return id === undefined ? '' : `命中 ${pad2(id)}`
}

/** 组头标记按钮的文案：未标记为「标记自定义号码」，已标记带上号码 */
function hitButtonTitle(groupId: string): string {
  const id = groupHitNumber(groupId)
  return id === null ? '标记自定义号码' : `已标记号码 ${pad2(id)}，点击修改`
}

function onHitDialogInput(event: Event) {
  const target = event.target as HTMLInputElement
  hitDialogInput.value = target.value.replace(/\D/g, '').slice(0, 2)
}

function openHitDialog(group: SelectionGroupView) {
  hitDialogGroupId.value = group.key
  hitDialogGroupLabel.value = group.label
  const current = groupHitNumbers.value[group.key]
  hitDialogInput.value = current === undefined ? '' : pad2(current)
}

function closeHitDialog() {
  hitDialogGroupId.value = null
  hitDialogGroupLabel.value = ''
  hitDialogInput.value = ''
}

function confirmHitDialog() {
  const groupId = hitDialogGroupId.value
  if (groupId === null) return
  const value = Number(hitDialogInput.value)
  if (!Number.isInteger(value) || value < 1 || value > 49) {
    toast('请输入 01-49 的号码', 'error')
    return
  }
  setGroupHitNumber(groupId, value)
  toast(`已标记号码 ${pad2(value)}`)
  closeHitDialog()
}

function clearHitNumber() {
  const groupId = hitDialogGroupId.value
  if (groupId === null) return
  clearGroupHitNumber(groupId)
  toast('已清除号码标记')
  closeHitDialog()
}

function recordMatches(group: SelectionGroupView, item: SelectionItemView, query: string): boolean {
  if (item.ids.some(id => pad2(id).includes(query))) return true
  if (item.conditions.some(cond => cond.toLowerCase().includes(query))) return true
  if (formatLogTime(item.at).includes(query)) return true
  return group.label.toLowerCase().includes(query) || group.dateLabel.toLowerCase().includes(query)
}

const filteredGroups = computed<SelectionGroupView[]>(() => {
  const query = logQuery.value.trim().toLowerCase()
  if (!query) return selectionGroupsView.value
  return selectionGroupsView.value
    .map(group => ({
      ...group,
      totalCount: group.items.length,
      items: group.items.filter(item => recordMatches(group, item, query)),
    }))
    .filter(group => group.items.length > 0)
})

/** 条件超过该数量时，收起后只留前几项；默认全量展开 */
const COND_PREVIEW = 4
const collapsedConds = ref<Set<string>>(new Set())

function isCondsExpanded(id: string): boolean {
  return !collapsedConds.value.has(id)
}

function visibleConditions(item: SelectionItemView): string[] {
  return isCondsExpanded(item.id) ? item.conditions : item.conditions.slice(0, COND_PREVIEW)
}

/** 条件标签只展示值：记录里存的是「生肖 +龙」这类带维度名的格式，这里裁掉维度名 */
const COND_TITLES = new Set<string>([...Object.values(DIM_LABELS), '手动微调'])

function condText(cond: string): string {
  const space = cond.indexOf(' ')
  if (space < 0) return cond
  const title = cond.slice(0, space)
  const rest = cond.slice(space + 1)
  if (!COND_TITLES.has(title) || !/^[+−★×]/.test(rest)) return cond
  return rest.startsWith('+') ? rest.slice(1) : rest
}

function hiddenCondCount(item: SelectionItemView): number {
  return item.conditions.length - COND_PREVIEW
}

function toggleConds(id: string) {
  const next = new Set(collapsedConds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsedConds.value = next
}

function copyRecord(item: SelectionItemView) {
  copyText(formatSelectionIds(item.ids, outputSeparator.value), `已复制 ${item.ids.length} 个号码`)
}

// ── 组复制：点组头的复制先弹窗，二选一「共同存在号码」或「去重后号码」 ──

type GroupCopyScope = 'common' | 'distinct'

const copyDialogGroup = ref<SelectionGroupView | null>(null)
const copyScope = ref<GroupCopyScope>('distinct')

/** 去重后号码：组内所有记录的号码合并去重，升序 */
function distinctIdsOf(group: SelectionGroupView | null): number[] {
  if (!group) return []
  return [...new Set(group.items.flatMap(item => item.ids))].sort((a, b) => a - b)
}

/** 共同存在号码：组内每条记录都包含的号码，升序 */
function commonIdsOf(group: SelectionGroupView | null): number[] {
  if (!group || group.items.length === 0) return []
  return [...new Set(group.items.flatMap(item => item.ids))]
    .filter(id => group.items.every(item => item.ids.includes(id)))
    .sort((a, b) => a - b)
}

const copyDistinctIds = computed(() => distinctIdsOf(copyDialogGroup.value))
const copyCommonIds = computed(() => commonIdsOf(copyDialogGroup.value))
const copyDialogIds = computed(() => (copyScope.value === 'common' ? copyCommonIds.value : copyDistinctIds.value))
const copyDialogPreview = computed(() => formatSelectionIds(copyDialogIds.value, outputSeparator.value))

function openCopyDialog(group: SelectionGroupView) {
  // 复制范围始终按整组计算：搜索只影响列表显示，不改变弹窗里「本组」的语义
  copyDialogGroup.value = selectionGroupsView.value.find(item => item.key === group.key) ?? group
  copyScope.value = 'distinct'
}

function closeCopyDialog() {
  copyDialogGroup.value = null
}

function confirmCopyGroup() {
  if (copyDialogIds.value.length === 0) {
    toast(copyScope.value === 'common' ? '本组没有共同存在的号码' : '当前没有可复制的号码', 'error')
    return
  }
  const scopeLabel = copyScope.value === 'common' ? '共同存在' : '去重后'
  copyText(copyDialogPreview.value, `已复制本组${scopeLabel} ${copyDialogIds.value.length} 个号码`)
  closeCopyDialog()
}

function applyRecord(item: SelectionItemView) {
  if (!item.snapshot) return
  if (!applyRecordSnapshot(item.snapshot)) {
    toast('这条记录没有可套用的条件', 'error')
    return
  }
  showLogs.value = false
  toast('已套用该记录的条件，可点撤销退回')
}

/** 导出：按组输出「组名 / 时间 号码 / 条件」，复制为文本 */
function exportRecords() {
  if (selectionGroupsView.value.length === 0) return
  const text = selectionGroupsView.value.map((group) => {
    const head = `【${group.label}】${group.dateLabel}（${group.items.length} 次筛选，共 ${group.distinctCount} 码）`
    const lines = group.items.map((item) => {
      const body = `${formatLogTime(item.at)}  ${item.ids.length} 码  ${formatSelectionIds(item.ids, outputSeparator.value)}`
      return item.conditions.length > 0 ? `${body}\n  条件：${item.conditions.join('；')}` : body
    })
    return [head, ...lines].join('\n')
  }).join('\n\n')
  const count = selectionGroupsView.value.reduce((total, group) => total + group.items.length, 0)
  copyText(text, `已导出 ${count} 条记录`)
}

/** 删除 / 清空后提供一次撤销，8 秒后自动消失 */
interface RecordUndo {
  message: string
  restore: () => void
}

const recordUndo = ref<RecordUndo | null>(null)
let recordUndoTimer: ReturnType<typeof setTimeout> | null = null

function pushRecordUndo(message: string, backup: SelectionGroup[]) {
  if (recordUndoTimer) clearTimeout(recordUndoTimer)
  recordUndo.value = {
    message,
    restore: () => {
      restoreSelections(backup)
      recordUndo.value = null
      if (recordUndoTimer) clearTimeout(recordUndoTimer)
      toast('已撤销')
    },
  }
  recordUndoTimer = setTimeout(() => { recordUndo.value = null }, 8000)
}

function removeRecord(groupKey: string, itemId: string) {
  const backup = cloneSelections()
  deleteSelection(groupKey, itemId)
  pushRecordUndo('已删除 1 条记录', backup)
}

function removeGroup(group: SelectionGroupView) {
  const backup = cloneSelections()
  deleteSelectionGroup(group.key)
  pushRecordUndo(`已删除「${group.label}」`, backup)
}

/** 清空需要点两次：第一次只是进入确认态，3 秒内再点一次才执行 */
const confirmClear = ref(false)
let clearTimer: ReturnType<typeof setTimeout> | null = null

function onClearRecords() {
  if (!confirmClear.value) {
    confirmClear.value = true
    if (clearTimer) clearTimeout(clearTimer)
    clearTimer = setTimeout(() => { confirmClear.value = false }, 3000)
    return
  }
  confirmClear.value = false
  if (clearTimer) clearTimeout(clearTimer)
  const backup = cloneSelections()
  clearSelections()
  pushRecordUndo(`已清空 ${backup.length} 组记录`, backup)
}

watch(showLogs, (open) => {
  if (open) return
  logQuery.value = ''
  confirmClear.value = false
  editingGroupKey.value = null
})

const pickPreview = computed(() => matchedNumbers.value.map(number => number.label).join(outputSeparator.value))

function openPickConfirm() {
  if (matchedNumbers.value.length === 0) {
    toast('当前没有命中号码，无法加入记录', 'error')
    return
  }
  showPickConfirm.value = true
}

function confirmPick() {
  addSelection()
  showPickConfirm.value = false
  showLogs.value = true
}
</script>

<template>
  <div class="wb-page">
    <header class="wb-header">
      <button type="button" class="wb-back" aria-label="返回" @click="onClickLeft">
        <span class="icon-[tabler--arrow-left] size-5"></span>
      </button>

      <h1 class="wb-title">高级号码筛选</h1>

      <div class="wb-view-pills">
        <button
          v-for="view in views"
          :key="view.key"
          type="button"
          class="wb-view-tab"
          :class="{ 'is-active': viewMode === view.key }"
          @click="selectView(view.key)"
        >{{ view.label }}</button>
      </div>

      <button
        type="button"
        class="wb-icon-btn"
        :class="{ 'is-on': showAttr }"
        aria-label="显示生肖五行"
        :aria-pressed="showAttr"
        @click="showAttr = !showAttr"
      >
        <span class="icon-[tabler--tag] size-4"></span>
      </button>

      <div class="wb-more-wrap">
        <button
          type="button"
          class="wb-icon-btn"
          aria-label="更多操作"
          aria-haspopup="menu"
          :aria-expanded="showMore"
          @click="showMore = !showMore"
        >
          <span class="icon-[tabler--dots] size-4"></span>
        </button>

        <Teleport to="body">
          <div v-if="showMore" class="fixed inset-0 z-40" @click="showMore = false"></div>
        </Teleport>

        <div v-if="showMore" class="wb-more-menu" role="menu">
          <button type="button" role="menuitem" @click="showMore = false; showLogs = true">
            选择记录<span v-if="selectionGroupsView.length" class="wb-more-count u-tabular">{{ selectionGroupsView.length }}</span>
          </button>
          <button type="button" role="menuitem" @click="showMore = false; showSchemes = true">方案管理</button>
          <button type="button" role="menuitem" @click="showMore = false; showOutput = true">输出设置</button>
        </div>
      </div>
    </header>

    <ResultSandbox
      :numbers="numbers"
      :matched-numbers="matchedNumbers"
      :matched-ids="matchedIds"
      :manual-kill="manualKill"
      :manual-lock="manualLock"
      :pool="pool"
      :miss-reasons="missReasons"
      :view-mode="viewMode"
      :collapsed="stageCollapsed"
      :show-attr="showAttr"
      :added-ids="addedIds"
      :removed-ids="removedIds"
      :distributions="distributions"
      @kill="setManual($event, 'kill')"
      @lock="setManual($event, 'lock')"
      @expand="expandStage"
    />

    <section class="wb-toolbar">
      <div class="wb-toolbar-top">
        <div class="wb-stats">
          <button
            type="button"
            class="wb-collapse-btn"
            :aria-label="stageCollapsed ? '展开结果区' : '收起结果区'"
            @click="toggleStage"
          >
            <span
              class="icon-[tabler--chevron-up] size-3.5 transition-transform duration-200"
              :class="{ 'rotate-180': stageCollapsed }"
            ></span>
          </button>

          <div class="wb-stat-body">
            <div class="wb-hit-count">
              <span>命中</span>
              <strong class="u-tabular">{{ matchedNumbers.length }}</strong>
              <span>码</span>
            </div>
          </div>
        </div>

        <div class="wb-actions">
          <button
            type="button"
            class="wb-action-btn"
            :disabled="undoDisabled"
            aria-label="撤销"
            @click="undo"
          >
            <span class="icon-[tabler--arrow-back-up] size-3.5"></span>
          </button>
          <button
            type="button"
            class="wb-action-btn"
            :disabled="redoDisabled"
            aria-label="重做"
            @click="redo"
          >
            <span class="icon-[tabler--arrow-forward-up] size-3.5"></span>
          </button>
          <button type="button" class="wb-action-btn" @click="clearAll">清空</button>
          <button type="button" class="wb-action-btn wb-action-btn--lg" @click="openPickConfirm">选号</button>
          <button type="button" class="wb-action-btn wb-action-btn--primary" @click="copyMatched">
            复制号码
          </button>
        </div>
      </div>

      <!-- 波色分布：单独一整行，不挤占命中数与操作按钮所在的首行 -->
      <div class="wb-wave-row">
        <div class="wb-wave-bar">
          <span class="wb-wave-seg is-red" :style="{ width: `${waveStats.redPct}%` }"></span>
          <span class="wb-wave-seg is-blue" :style="{ width: `${waveStats.bluePct}%` }"></span>
          <span class="wb-wave-seg is-green" :style="{ width: `${waveStats.greenPct}%` }"></span>
        </div>
        <div class="wb-wave-legend u-tabular">
          <span class="is-red">红{{ waveStats.red }}</span>
          <span class="is-blue">蓝{{ waveStats.blue }}</span>
          <span class="is-green">绿{{ waveStats.green }}</span>
        </div>
      </div>

      <!-- 零结果时直接指出冲突条件 -->
      <div v-if="conflicts.length > 0" class="wb-conflict">
        <span class="wb-conflict__title">无命中，移除以下条件可恢复：</span>
        <button
          v-for="chip in conflicts"
          :key="chip.key"
          type="button"
          class="wb-conflict__chip"
          @click="removeChip(chip)"
        >{{ chip.label }}（+{{ chip.impact }} 码）</button>
      </div>

      <!-- 生效条件：按维度归组；条件多时默认只露两行，可一键展开 -->
      <div
        class="wb-chips scrollbar-hide"
        :class="{ 'is-collapsed': !chipsExpanded && totalChipCount > CHIPS_COLLAPSE_THRESHOLD }"
      >
        <template v-if="chipGroups.length > 0">
          <div
            v-for="group in chipGroups"
            :key="String(group.dim)"
            class="wb-chip-group"
          >
            <span class="wb-chip-group__title">{{ group.title }}</span>
            <button
              v-for="chip in group.chips"
              :key="chip.key"
              type="button"
              class="wb-chip"
              :class="`is-${chip.kind}`"
              :title="chip.impact > 0 ? `移除后多出 ${chip.impact} 码` : ''"
              @click="removeChip(chip)"
            >
              {{ chip.label }}
              <span v-if="chipImpactText(chip)" class="wb-chip__impact u-tabular">{{ chipImpactText(chip) }}</span>
              <span class="wb-chip__x">×</span>
            </button>
          </div>
        </template>
        <span v-else class="wb-chips-empty">
          点沙盘号码杀号 · 长按锁号 · 下方点按正选、长按反过滤
        </span>
      </div>

      <button
        v-if="totalChipCount > CHIPS_COLLAPSE_THRESHOLD"
        type="button"
        class="wb-chips-toggle"
        :aria-expanded="chipsExpanded"
        @click="chipsExpanded = !chipsExpanded"
      >
        <span>{{ chipsExpanded ? '收起条件' : `展开全部 ${totalChipCount} 项` }}</span>
        <span
          class="icon-[tabler--chevron-down] size-3 transition-transform duration-200"
          :class="{ 'rotate-180': chipsExpanded }"
        ></span>
      </button>
    </section>

    <WorkbenchControlDeck
      :groups="activeGroups"
      :tabs="FILTER_TABS"
      :active-tab="activeTab"
      :action-mode="actionMode"
      :used-count="usedCount"
      :tab-counts="tabCounts"
      :state-of="stateOf"
      :quick-combos="quickCombos"
      :combo-usage="comboUsage"
      @tab-change="setActiveTab"
      @mode-change="setActionMode"
      @toggle="toggleCondition"
      @exclude="toggleExclude"
      @quick-combo="onQuickCombo"
    />

    <!-- 选号确认：默认把当前命中结果整批加入 -->
    <Teleport to="body">
      <div v-if="showPickConfirm" class="wb-confirm-backdrop" @click="showPickConfirm = false">
        <div class="wb-pick-confirm wb-frame" role="dialog" aria-label="加入选择记录" @click.stop>
          <h2 class="wb-pick-confirm__title">加入选择记录</h2>
          <p class="wb-pick-confirm__text">
            当前命中 <strong class="u-tabular">{{ matchedNumbers.length }}</strong> 码，确认后加入今天的选择记录。
          </p>

          <div class="wb-pick-confirm__row">
            <span class="wb-pick-confirm__label">分隔符</span>
            <div class="wb-sep-options">
              <button
                v-for="option in separatorOptions"
                :key="option.mode"
                type="button"
                class="wb-sep-option"
                :class="{ 'is-on': separatorMode === option.mode }"
                @click="separatorMode = option.mode"
              >{{ option.label }}</button>
            </div>
          </div>

          <div v-if="separatorMode === 'custom'" class="wb-pick-confirm__row">
            <span class="wb-pick-confirm__label">自定义</span>
            <input
              v-model="customSeparator"
              type="text"
              class="wb-sep-input"
              placeholder="如 - 或 / ，留空用空格"
              maxlength="4"
            />
          </div>

          <pre class="wb-pick-confirm__nums u-tabular">{{ pickPreview }}</pre>
          <div class="wb-pick-confirm__actions">
            <button type="button" class="wb-action-btn" @click="showPickConfirm = false">取消</button>
            <button type="button" class="wb-action-btn wb-action-btn--primary" @click="confirmPick">
              确认添加
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 选择记录 -->
    <Teleport to="body">
      <div v-if="showLogs" class="wb-sheet-backdrop" @click="showLogs = false">
        <div class="wb-sheet" role="dialog" aria-label="选择记录" @click.stop>
          <div class="wb-sheet__header">
            <h2 class="wb-sheet__title">选择记录</h2>
            <div class="wb-log-header">
              <button
                v-if="selectionGroupsView.length > 0"
                type="button"
                class="wb-action-btn"
                @click="exportRecords"
              >导出</button>
              <button
                v-if="selectionGroupsView.length > 0"
                type="button"
                class="wb-action-btn"
                :class="{ 'is-danger': confirmClear }"
                @click="onClearRecords"
              >{{ confirmClear ? '确认清空？' : '清空' }}</button>
              <button type="button" class="wb-sheet__close" aria-label="关闭" @click="showLogs = false">
                <span class="icon-[tabler--x] size-4"></span>
              </button>
            </div>
          </div>

          <div class="wb-sheet__body">
            <p v-if="selectionGroupsView.length === 0" class="wb-sheet__empty">
              还没有选择记录。点结果栏的「选号」，确认把当前命中号码加入后，就会按天分组记录在这里。
            </p>

            <template v-else>
              <div class="wb-log-search">
                <span class="icon-[tabler--search] size-3.5"></span>
                <input
                  v-model="logQuery"
                  class="wb-log-search__input"
                  placeholder="搜索号码 / 条件 / 时间 / 组名"
                />
                <button
                  v-if="logQuery"
                  type="button"
                  class="wb-log-search__clear"
                  aria-label="清除搜索"
                  @click="logQuery = ''"
                >×</button>
              </div>

              <p v-if="filteredGroups.length === 0" class="wb-sheet__empty">
                没有匹配的记录，换个号码或条件试试。
              </p>

              <div v-else class="wb-log-list">
                <section v-for="group in filteredGroups" :key="group.key" class="wb-group-card">
                  <header class="wb-group-card__head">
                    <input
                      v-if="editingGroupKey === group.key"
                      v-model="groupNameDraft"
                      class="wb-group-name-input"
                      maxlength="12"
                      placeholder="组名，留空用自动编号"
                      @keyup.enter="saveGroupName"
                      @keyup.esc="cancelEditGroup"
                      @blur="saveGroupName"
                    />
                    <button
                      v-else
                      type="button"
                      class="wb-group-card__title"
                      title="点击修改组名"
                      @click="startEditGroup(group)"
                    >
                      {{ group.label }}
                      <span class="icon-[tabler--pencil] size-3"></span>
                    </button>
                    <span class="wb-group-card__date u-tabular">{{ group.dateLabel }}</span>
                    <span class="wb-group-card__count u-tabular">
                      <template v-if="group.totalCount && group.totalCount !== group.items.length">
                        匹配 {{ group.items.length }}/{{ group.totalCount }} 次筛选 · 共 {{ group.distinctCount }} 码
                      </template>
                      <template v-else>{{ group.items.length }} 次筛选 · 共 {{ group.distinctCount }} 码</template>
                    </span>
                    <button
                      type="button"
                      class="wb-group-card__act"
                      :class="{ 'is-active': groupHitNumber(group.key) !== null }"
                      :title="hitButtonTitle(group.key)"
                      :aria-label="hitButtonTitle(group.key)"
                      @click="openHitDialog(group)"
                    >
                      <span class="icon-[tabler--target-arrow] size-3.5"></span>
                      <span v-if="groupHitNumber(group.key) !== null" class="wb-group-card__hit-num u-tabular">
                        {{ pad2(groupHitNumber(group.key) ?? 0) }}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="wb-group-card__act"
                      title="复制本组号码"
                      aria-label="复制本组号码"
                      @click="openCopyDialog(group)"
                    >
                      <span class="icon-[tabler--copy] size-3.5"></span>
                    </button>
                    <button
                      type="button"
                      class="wb-group-card__act is-danger"
                      title="删除本组"
                      aria-label="删除本组记录"
                      @click="removeGroup(group)"
                    >
                      <span class="icon-[tabler--trash] size-3.5"></span>
                    </button>
                  </header>

                  <ul class="wb-subgroup-list">
                    <li
                      v-for="item in group.items"
                      :key="item.id"
                      class="wb-selection"
                      :class="{ 'is-hit': isHitItem(item, group.key) }"
                    >
                      <div class="wb-selection__head">
                        <span v-if="item.isLatest" class="wb-selection__sub is-latest">最新</span>
                        <span class="wb-selection__time u-tabular" :title="formatLogTimeFull(item.at)">
                          {{ formatLogTime(item.at) }}
                        </span>
                        <span class="wb-selection__count u-tabular">{{ item.ids.length }} 码</span>
                        <span v-if="isHitItem(item, group.key)" class="wb-selection__hit" :title="hitTextOf(group.key)">
                          <span class="icon-[tabler--target-arrow] size-3"></span>
                          {{ hitTextOf(group.key) }}
                        </span>
                        <span v-if="item.duplicateOf" class="wb-selection__dup" title="与组内更早的一条记录号码完全相同">
                          与 {{ item.duplicateOf }} 相同
                        </span>
                        <span class="wb-selection__actions">
                          <button
                            type="button"
                            class="wb-selection__act"
                            title="复制这批号码"
                            aria-label="复制该条号码"
                            @click="copyRecord(item)"
                          >
                            <span class="icon-[tabler--copy] size-3.5"></span>
                          </button>
                          <button
                            v-if="item.snapshot"
                            type="button"
                            class="wb-selection__act"
                            title="把这批号码当时的筛选条件套回工作台"
                            aria-label="套用该条条件"
                            @click="applyRecord(item)"
                          >
                            <span class="icon-[tabler--filter] size-3.5"></span>
                          </button>
                          <button
                            type="button"
                            class="wb-selection__act is-danger"
                            aria-label="删除该条选择"
                            @click="removeRecord(group.key, item.id)"
                          >
                            <span class="icon-[tabler--trash] size-3.5"></span>
                          </button>
                        </span>
                      </div>
                      <p class="wb-selection__nums u-tabular">
                        <span
                          v-for="id in item.ids"
                          :key="id"
                          class="wb-rec-num"
                          :class="[`is-${waveKeyById.get(id)}`, { 'is-hit': groupHitNumber(group.key) === id }]"
                        >{{ pad2(id) }}</span>
                      </p>
                      <div v-if="item.conditions.length" class="wb-selection__conditions">
                        <span class="wb-selection__cond-index">{{ item.subLabel }}</span>
                        <span class="wb-selection__conditions-title">筛选条件</span>
                        <span v-for="cond in visibleConditions(item)" :key="cond" class="wb-selection__cond">{{ condText(cond) }}</span>
                        <button
                          v-if="item.conditions.length > COND_PREVIEW"
                          type="button"
                          class="wb-selection__cond-more"
                          @click="toggleConds(item.id)"
                        >{{ isCondsExpanded(item.id) ? '收起' : `+${hiddenCondCount(item)}` }}</button>
                      </div>
                    </li>
                  </ul>
                </section>
              </div>
            </template>
          </div>

          <!-- 删除 / 清空后的一次性撤销条 -->
          <div v-if="recordUndo" class="wb-sheet__undo">
            <span class="wb-sheet__undo-text">{{ recordUndo.message }}</span>
            <button type="button" class="wb-action-btn" @click="recordUndo.restore()">撤销</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 组内标记自定义号码：命中的筛选记录高亮 -->
    <Teleport to="body">
      <div v-if="hitDialogGroupId" class="wb-confirm-backdrop" @click="closeHitDialog">
        <div class="wb-pick-confirm wb-frame" role="dialog" aria-label="标记自定义号码" @click.stop>
          <h2 class="wb-pick-confirm__title">标记号码 · {{ hitDialogGroupLabel }}</h2>
          <p class="wb-pick-confirm__text">
            输入 01-49 的号码，本组包含该号码的筛选记录会高亮显示。
          </p>
          <input
            :value="hitDialogInput"
            class="wb-hit-input u-tabular"
            inputmode="numeric"
            maxlength="2"
            placeholder="01-49"
            aria-label="自定义号码"
            @input="onHitDialogInput"
            @keyup.enter="confirmHitDialog"
          />
          <div class="wb-pick-confirm__actions">
            <button
              v-if="hitDialogGroupId && groupHitNumber(hitDialogGroupId) !== null"
              type="button"
              class="wb-action-btn"
              @click="clearHitNumber"
            >清除标记</button>
            <button type="button" class="wb-action-btn" @click="closeHitDialog">取消</button>
            <button type="button" class="wb-action-btn wb-action-btn--primary" @click="confirmHitDialog">确定</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 组复制：选择复制「共同存在号码」或「去重后号码」 -->
    <Teleport to="body">
      <div v-if="copyDialogGroup" class="wb-confirm-backdrop" @click="closeCopyDialog">
        <div class="wb-pick-confirm wb-frame" role="dialog" aria-label="复制本组号码" @click.stop>
          <h2 class="wb-pick-confirm__title">复制本组号码 · {{ copyDialogGroup.label }}</h2>
          <p class="wb-pick-confirm__text">
            本组共 <strong class="u-tabular">{{ copyDialogGroup.items.length }}</strong> 次筛选，选择要复制的范围。
          </p>

          <div class="wb-copy-scopes">
            <button
              type="button"
              class="wb-copy-scope"
              :class="{ 'is-on': copyScope === 'distinct' }"
              :aria-pressed="copyScope === 'distinct'"
              @click="copyScope = 'distinct'"
            >
              <span class="wb-copy-scope__name">去重后号码</span>
              <span class="wb-copy-scope__count u-tabular">{{ copyDistinctIds.length }} 码</span>
            </button>
            <button
              type="button"
              class="wb-copy-scope"
              :class="{ 'is-on': copyScope === 'common' }"
              :aria-pressed="copyScope === 'common'"
              @click="copyScope = 'common'"
            >
              <span class="wb-copy-scope__name">共同存在号码</span>
              <span class="wb-copy-scope__count u-tabular">{{ copyCommonIds.length }} 码</span>
            </button>
          </div>

          <pre class="wb-pick-confirm__nums u-tabular">{{ copyDialogPreview || '（无号码）' }}</pre>

          <div class="wb-pick-confirm__actions">
            <button type="button" class="wb-action-btn" @click="closeCopyDialog">取消</button>
            <button type="button" class="wb-action-btn wb-action-btn--primary" @click="confirmCopyGroup">复制</button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 方案管理 -->
    <Teleport to="body">
      <div v-if="showSchemes" class="wb-sheet-backdrop" @click="showSchemes = false">
        <div class="wb-sheet" role="dialog" aria-label="方案管理" @click.stop>
          <div class="wb-sheet__header">
            <h2 class="wb-sheet__title">方案管理</h2>
            <button type="button" class="wb-sheet__close" aria-label="关闭" @click="showSchemes = false">
              <span class="icon-[tabler--x] size-4"></span>
            </button>
          </div>

          <div class="wb-sheet__body">
            <div class="wb-scheme-save">
              <input
                v-model="schemeName"
                type="text"
                class="wb-scheme-input"
                placeholder="方案名称（可留空自动命名）"
                maxlength="20"
                @keyup.enter="onSaveScheme"
              />
              <button type="button" class="wb-action-btn wb-action-btn--primary" @click="onSaveScheme">
                保存当前
              </button>
            </div>

            <p v-if="schemes.length === 0" class="wb-sheet__empty">
              还没有保存的方案。保存后可随时一键载入，便于对比不同组合。
            </p>

            <ul v-else class="wb-scheme-list">
              <li v-for="scheme in schemes" :key="scheme.id" class="wb-scheme-item">
                <div class="wb-scheme-item__meta">
                  <span class="wb-scheme-item__name">{{ scheme.name }}</span>
                  <span class="wb-scheme-item__time u-tabular">
                    {{ new Date(scheme.savedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }}
                  </span>
                </div>
                <div class="wb-scheme-item__actions">
                  <button type="button" class="wb-action-btn" @click="onLoadScheme(scheme.id)">载入</button>
                  <button type="button" class="wb-action-btn" aria-label="删除方案" @click="deleteScheme(scheme.id)">
                    <span class="icon-[tabler--trash] size-3.5"></span>
                  </button>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 输出设置 -->
    <Teleport to="body">
      <div v-if="showOutput" class="wb-sheet-backdrop" @click="showOutput = false">
        <div class="wb-sheet" role="dialog" aria-label="输出设置" @click.stop>
          <div class="wb-sheet__header">
            <h2 class="wb-sheet__title">输出设置</h2>
            <button type="button" class="wb-sheet__close" aria-label="关闭" @click="showOutput = false">
              <span class="icon-[tabler--x] size-4"></span>
            </button>
          </div>

          <div class="wb-sheet__body">
            <div class="wb-output-row">
              <span class="wb-output-label">分隔符</span>
              <div class="wb-output-options">
                <button
                  v-for="option in separatorOptions"
                  :key="option.mode"
                  type="button"
                  class="wb-output-option"
                  :class="{ 'is-on': separatorMode === option.mode }"
                  @click="separatorMode = option.mode"
                >{{ option.label }}</button>
              </div>
            </div>

            <div v-if="separatorMode === 'custom'" class="wb-output-row wb-output-row--custom">
              <span class="wb-output-label">自定义</span>
              <input
                v-model="customSeparator"
                type="text"
                class="wb-sep-input"
                placeholder="如 - 或 / ，留空用空格"
                maxlength="4"
              />
            </div>

            <label class="wb-output-check">
              <input v-model="outputWithConditions" type="checkbox" />
              <span>附带条件说明</span>
            </label>

            <div class="wb-output-preview">
              <div class="wb-output-preview__title">预览</div>
              <pre class="wb-output-preview__body">{{ outputPreview || '（无命中号码）' }}</pre>
            </div>

            <button type="button" class="wb-action-btn wb-action-btn--primary wb-output-copy" @click="copyFromPanel">
              复制
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/*
 * 工作台变量：Teleport 到 body 的浮层（底部面板、确认弹窗）不在 .wb-page 内，
 * 拿不到这组变量，强调色会静默失效，所以三处一起声明。
 */
.wb-page,
.wb-sheet-backdrop,
.wb-confirm-backdrop {
  --wb-accent: var(--color-primary);
  --wb-accent-ink: var(--color-primary-content);
  --wb-rose: #f43f5e;
  --wb-green: #10b981;
  --wb-blue: #3b82f6;
  --wb-gold: #f59e0b;
  --wb-rose-text: color-mix(in srgb, var(--wb-rose) 60%, var(--color-base-content));
  --wb-green-text: color-mix(in srgb, var(--wb-green) 60%, var(--color-base-content));
  --wb-blue-text: color-mix(in srgb, var(--wb-blue) 60%, var(--color-base-content));
  --wb-gold-text: color-mix(in srgb, var(--wb-gold) 65%, var(--color-base-content));
  /* 命中色：跟随主题的 --color-hit，不写死色值，换主题时自动跟着变 */
  --wb-hit: var(--color-hit);
  --wb-hit-text: color-mix(in srgb, var(--wb-hit) 70%, var(--color-base-content));

  /* ── 科技感材质层：半透明面板 + 发丝描边，颜色全部由主题变量派生 ── */
  --wb-panel: color-mix(in srgb, var(--color-base-100) 88%, transparent);
  --wb-panel-2: color-mix(in srgb, var(--color-base-200) 70%, transparent);
  --wb-line: color-mix(in srgb, var(--color-base-content) 14%, transparent);
  --wb-line-strong: color-mix(in srgb, var(--color-base-content) 28%, transparent);
  --wb-grid: color-mix(in srgb, var(--color-base-content) 6%, transparent);
  /* 强调只留主色一条线，派生两级透明度 */
  --wb-edge: color-mix(in srgb, var(--wb-accent) 70%, transparent);
  --wb-edge-soft: color-mix(in srgb, var(--wb-accent) 26%, transparent);
  /* 发光强度由主题的 --wb-glow 控制：深色 42%，浅色 0%（浅底发光会显脏） */
  --wb-glow-edge: color-mix(in srgb, var(--wb-accent) var(--wb-glow, 0%), transparent);

  /* 形状：圆角整体收小，是科技感最明显的一条 */
  --wb-r-sm: 4px;
  --wb-r-md: 6px;
  --wb-r-lg: 10px;

  /* 数字等宽：中文回落到页面字体，避免中文掉进系统等宽字体 */
  --wb-font-num:
    ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas,
    "PingFang SC", "HarmonyOS Sans SC", "Noto Sans SC", system-ui, sans-serif;
}

/* 号码、时间、计数统一等宽，数字列天然对齐 */
.wb-page .u-tabular,
.wb-sheet-backdrop .u-tabular,
.wb-confirm-backdrop .u-tabular {
  font-family: var(--wb-font-num);
}

/* 四角角标框：沿圆角画一圈强调色边，再用遮罩只保留四个角 */
.wb-frame {
  position: relative;
}

.wb-frame::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border: 1px solid var(--wb-edge);
  border-radius: inherit;
  pointer-events: none;
  -webkit-mask:
    linear-gradient(#000 0 0) top left / 10px 10px no-repeat,
    linear-gradient(#000 0 0) top right / 10px 10px no-repeat,
    linear-gradient(#000 0 0) bottom left / 10px 10px no-repeat,
    linear-gradient(#000 0 0) bottom right / 10px 10px no-repeat;
  mask:
    linear-gradient(#000 0 0) top left / 10px 10px no-repeat,
    linear-gradient(#000 0 0) top right / 10px 10px no-repeat,
    linear-gradient(#000 0 0) bottom left / 10px 10px no-repeat,
    linear-gradient(#000 0 0) bottom right / 10px 10px no-repeat;
}

.wb-page {
  width: 100%;
  max-width: 560px;
  /* 整页滚动：页面随内容自然增长，由文档统一滚动 */
  min-height: 100%;
  margin: 0 auto;
  padding-bottom: 12px;
  background: var(--page-bg);
  color: var(--color-base-content);
  -webkit-tap-highlight-color: transparent;
  user-select: none;
}

.wb-header {
  position: sticky;
  top: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  gap: 5px;
  height: 46px;
  padding: 0 52px 0 8px;
  border-bottom: 1px solid var(--wb-line);
  /* 只有吸顶栏用毛玻璃：全页 backdrop-filter 在移动端会掉帧 */
  background: color-mix(in srgb, var(--page-bg) 86%, transparent);
  backdrop-filter: blur(10px);
}

.wb-back,
.wb-icon-btn {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
}

.wb-icon-btn {
  width: 28px;
  height: 28px;
  border-color: var(--wb-line);
  background: var(--wb-panel-2);
}

.wb-icon-btn.is-on {
  border-color: var(--wb-edge);
  background: color-mix(in srgb, var(--wb-accent) 12%, transparent);
  color: var(--wb-accent);
}

.wb-back:active,
.wb-icon-btn:active {
  transform: scale(0.94);
}

.wb-back:hover,
.wb-icon-btn:hover {
  background: var(--wb-panel-2);
  color: var(--color-base-content);
}

/* 已点亮（is-on）的图标按钮 hover 时保住强调底色，不退回普通底 */
.wb-icon-btn.is-on:hover {
  border-color: var(--wb-edge);
  background: color-mix(in srgb, var(--wb-accent) 18%, transparent);
  color: var(--wb-accent);
}

.wb-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.wb-view-pills {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: var(--wb-panel-2);
}

.wb-view-tab {
  height: 24px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

/* 选中态：透明底 + 底部光条，不做实心填充 */
.wb-view-tab.is-active {
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
  color: var(--wb-accent);
  box-shadow: inset 0 -2px 0 var(--wb-accent);
}

.wb-more-wrap {
  position: relative;
  flex-shrink: 0;
}

.wb-more-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 60;
  min-width: 112px;
  padding: 4px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-lg);
  background: var(--color-base-100);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
}

.wb-more-menu button {
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-base-content);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.wb-more-menu button:hover {
  background: var(--wb-panel-2);
}

.wb-more-count {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: var(--wb-r-sm);
  border: 1px solid var(--wb-line);
  color: var(--color-secondary);
  font-size: 9.5px;
  font-weight: 700;
}

/* 整页滚动：结果栏随页面一起滚走，把剩余高度让给条件区 */
.wb-toolbar {
  padding: 8px 10px 6px;
  border-top: 1px solid var(--wb-line);
  border-bottom: 1px solid var(--wb-line);
  background: var(--wb-panel);
}

/* 首行永不换行：命中数与操作按钮同处一行，省下一整行高度 */
.wb-toolbar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: nowrap;
  gap: 6px;
}

.wb-stats {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 0 1 auto;
}

.wb-collapse-btn {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-sm);
  background: var(--wb-panel-2);
  color: var(--color-secondary);
  cursor: pointer;
}

.wb-collapse-btn:active {
  transform: scale(0.94);
}

.wb-stat-body {
  min-width: 0;
}

.wb-hit-count {
  display: flex;
  align-items: baseline;
  gap: 3px;
  font-size: 11px;
  color: var(--color-secondary);
}

/* 命中数是工具栏唯一的主数字：等宽大字 + 强调色 */
.wb-hit-count strong {
  font-size: 18px;
  line-height: 1;
  font-weight: 700;
  color: var(--wb-accent);
}

/* 波色分布独占一行：条形铺满剩余宽度，右侧接数量图例 */
.wb-wave-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.wb-wave-bar {
  flex: 1;
  min-width: 24px;
  height: 6px;
  display: flex;
  overflow: hidden;
  border-radius: 2px;
  background: var(--wb-line);
}

.wb-wave-seg {
  height: 100%;
  transition: width 0.2s ease;
}

.wb-wave-seg.is-red { background: var(--wb-rose); }
.wb-wave-seg.is-blue { background: var(--wb-blue); }
.wb-wave-seg.is-green { background: var(--wb-green); }

.wb-wave-legend {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 10px;
  font-weight: 500;
}

.wb-wave-legend .is-red { color: var(--wb-rose-text); }
.wb-wave-legend .is-blue { color: var(--wb-blue-text); }
.wb-wave-legend .is-green { color: var(--wb-green-text); }

.wb-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  /* 统计区可收缩，按钮组始终贴右 */
  margin-left: auto;
}

/* 次要按钮：透明底 + 发丝线框，只有主操作才允许实心 */
.wb-action-btn {
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 0 7px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-base-content);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.1s ease, background-color 0.14s ease, border-color 0.14s ease;
}

/* 通用 hover 只作用于线框按钮：主操作与危险态要保住各自的填充，否则深色字会糊在深色底上 */
.wb-action-btn:not(.wb-action-btn--primary):not(.is-danger):hover {
  background: var(--wb-panel-2);
  border-color: var(--wb-line-strong);
}

.wb-action-btn:active {
  transform: scale(0.95);
}

.wb-action-btn:disabled {
  opacity: 0.35;
  pointer-events: none;
}

.wb-action-btn--primary {
  border-color: var(--wb-accent);
  background: var(--wb-accent);
  color: var(--wb-accent-ink);
  font-weight: 700;
  /* 内侧一圈亮边 + 外发光：发光强度跟随主题的 --wb-glow，浅色主题自动为 0 */
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, #fff 26%, transparent),
    0 0 12px -3px var(--wb-glow-edge);
}

/* 主操作 hover：保持实心填充，只提亮一档并加强内亮边与外发光 */
.wb-action-btn--primary:hover {
  border-color: var(--wb-accent);
  background: color-mix(in srgb, var(--wb-accent) 88%, #fff);
  color: var(--wb-accent-ink);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, #fff 38%, transparent),
    0 0 14px -2px var(--wb-glow-edge);
}

/* 危险操作进入确认态（如「清空」的第二次点击） */
.wb-action-btn.is-danger {
  border-color: color-mix(in srgb, var(--wb-rose) 60%, transparent);
  background: color-mix(in srgb, var(--wb-rose) 16%, transparent);
  color: var(--wb-rose-text);
  font-weight: 700;
}

.wb-action-btn.is-danger:hover {
  border-color: var(--wb-rose);
  background: color-mix(in srgb, var(--wb-rose) 24%, transparent);
  color: var(--wb-rose-text);
}

/* 选号只加宽，高度和其他工具栏按钮保持一致 */
.wb-actions .wb-action-btn--lg {
  padding: 0 16px;
}

/* ── 选号确认弹窗 ── */
.wb-confirm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.55);
}

.wb-pick-confirm {
  width: 100%;
  max-width: 400px;
  padding: 16px;
  border: 1px solid var(--wb-line);
  border-top: 1px solid var(--wb-edge);
  border-radius: var(--wb-r-lg);
  background: var(--color-base-100);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.4);
}

.wb-pick-confirm__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.wb-pick-confirm__text {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-secondary);
}

.wb-pick-confirm__text strong {
  color: var(--wb-accent);
  font-weight: 700;
}

.wb-pick-confirm__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}

.wb-pick-confirm__label {
  font-size: 11.5px;
  color: var(--color-secondary);
}

.wb-sep-options {
  display: flex;
  gap: 4px;
}

.wb-sep-option {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.wb-sep-option.is-on {
  border-color: var(--wb-edge);
  background: color-mix(in srgb, var(--wb-accent) 12%, transparent);
  color: var(--wb-accent);
  box-shadow: inset 0 -2px 0 var(--wb-accent);
}

.wb-sep-input {
  flex: 1;
  min-width: 0;
  max-width: 150px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-base-content);
  font-size: 11.5px;
  outline: none;
}

.wb-sep-input:focus {
  border-color: var(--wb-edge);
}

.wb-pick-confirm__nums {
  margin: 10px 0 0;
  max-height: 120px;
  overflow: auto;
  padding: 8px 9px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: var(--wb-panel-2);
  font-family: var(--wb-font-num);
  font-size: 11.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
}

.wb-pick-confirm__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

/* 自定义号码输入：弹窗里居中大字 */
.wb-hit-input {
  width: 100%;
  height: 36px;
  margin-top: 10px;
  padding: 0 12px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-base-content);
  font-family: var(--wb-font-num);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 3px;
  text-align: center;
  outline: none;
}

.wb-hit-input:focus {
  border-color: var(--wb-edge);
}

/* ── 组复制弹窗：范围二选一 ── */
.wb-copy-scopes {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.wb-copy-scope {
  flex: 1;
  min-width: 0;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.wb-copy-scope.is-on {
  border-color: var(--wb-edge);
  background: color-mix(in srgb, var(--wb-accent) 12%, transparent);
  color: var(--wb-accent);
  box-shadow: inset 0 -2px 0 var(--wb-accent);
}

.wb-copy-scope__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wb-copy-scope__count {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 700;
  opacity: 0.85;
}

/* ── 冲突提示 ── */
.wb-conflict {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
  padding: 5px 7px;
  border: 1px solid color-mix(in srgb, var(--wb-rose) 40%, transparent);
  border-left: 2px solid var(--wb-rose);
  border-radius: var(--wb-r-md);
  background: color-mix(in srgb, var(--wb-rose) 8%, transparent);
}

.wb-conflict__title {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--wb-rose-text);
}

.wb-conflict__chip {
  height: 22px;
  padding: 0 7px;
  border: 1px solid color-mix(in srgb, var(--wb-rose) 55%, transparent);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--wb-rose-text);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

/* ── 条件标签：按维度归组、换行完整展示 ── */
/* 整页滚动：条件标签完整展示，不再内部滚动 */
.wb-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 4px 8px;
  margin-top: 6px;
}

/* 条件较多时默认只露两行，避免首屏被条件占满；用裁剪而非内部滚动 */
.wb-chips.is-collapsed {
  max-height: 52px;
  overflow: hidden;
}

.wb-chips-toggle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  margin-top: 4px;
  padding: 0 8px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

.wb-chips-toggle:hover {
  color: var(--color-base-content);
}

.wb-chip-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
}

.wb-chip-group__title {
  font-size: 10px;
  font-weight: 600;
  color: var(--color-secondary);
  opacity: 0.75;
}

/*
 * 条件标签：方标 + 左侧 2px 色条表示类型，底色统一压到 10%，
 * 靠色条和描边区分类型，而不是靠大面积填充。
 */
.wb-chip {
  flex-shrink: 0;
  height: 22px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-left-width: 2px;
  border-radius: var(--wb-r-sm);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

.wb-chip.is-include {
  border-color: color-mix(in srgb, var(--wb-accent) 40%, transparent);
  border-left-color: var(--wb-accent);
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
  color: var(--wb-accent);
}

/* 反过滤条件：玫瑰色（表示"被规则排除"） */
.wb-chip.is-exclude {
  border-color: color-mix(in srgb, var(--wb-rose) 45%, transparent);
  border-left-color: var(--wb-rose);
  background: color-mix(in srgb, var(--wb-rose) 10%, transparent);
  color: var(--wb-rose-text);
}

/* 手动杀号：中性灰，与反过滤和红波都区分开 */
.wb-chip.is-kill {
  border: 1px dashed color-mix(in srgb, var(--color-base-content) 30%, transparent);
  border-left: 2px solid color-mix(in srgb, var(--color-base-content) 40%, transparent);
  background: transparent;
  color: var(--color-secondary);
  text-decoration: line-through;
}

.wb-chip.is-lock {
  border-color: color-mix(in srgb, var(--wb-gold) 45%, transparent);
  border-left-color: var(--wb-gold);
  background: color-mix(in srgb, var(--wb-gold) 10%, transparent);
  color: var(--wb-gold-text);
}

.wb-chip.is-pool {
  border-color: color-mix(in srgb, var(--wb-blue) 45%, transparent);
  border-left-color: var(--wb-blue);
  background: color-mix(in srgb, var(--wb-blue) 10%, transparent);
  color: var(--wb-blue-text);
}

.wb-chip__impact {
  font-size: 9.5px;
  font-weight: 700;
  opacity: 0.8;
}

.wb-chip__x {
  font-size: 11px;
  line-height: 1;
  opacity: 0.65;
}

.wb-chips-empty {
  font-size: 10.5px;
  color: var(--color-secondary);
  opacity: 0.75;
}

/* ── 底部面板 ── */
.wb-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}

.wb-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 72vh;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--wb-edge);
  border-radius: 12px 12px 0 0;
  background: var(--color-base-100);
  padding-bottom: env(safe-area-inset-bottom);
}

.wb-sheet__header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--wb-line);
}

.wb-sheet__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.wb-sheet__close {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
}

.wb-sheet__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* 顶部不留内边距：组头才能吸在面板最上沿，不留一条缝透出内容 */
  padding: 0 12px 14px;
}

.wb-sheet__empty {
  margin: 12px 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--color-secondary);
}

/* 删除 / 清空后的一次性撤销条 */
.wb-sheet__undo {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-top: 1px solid var(--wb-line);
  background: var(--wb-panel-2);
}

.wb-sheet__undo-text {
  font-size: 11px;
  color: var(--color-base-content);
}

/* ── 选择记录 ── */
.wb-log-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wb-log-search {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  margin-top: 10px;
  padding: 0 9px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-secondary);
}.wb-log-search__input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--color-base-content);
  font-family: inherit;
  font-size: 11.5px;
  outline: none;
}

.wb-log-search__input::placeholder {
  color: var(--color-secondary);
}

.wb-log-search__clear {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}

.wb-log-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
}

/* 组：一天只有一个组，组内是当天多次确认的筛选记录 */
.wb-group-card {
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-lg);
  background: color-mix(in srgb, var(--color-base-200) 45%, transparent);
}

/* 组头吸顶：长组滚动时始终能看到组名与统计（父级不能有 overflow: hidden，否则吸顶失效） */
.wb-group-card__head {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--wb-line);
  border-radius: 9px 9px 0 0;
  background: var(--color-base-200);
}

.wb-group-card__title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  margin-left: -6px;
  border: 1px dashed transparent;
  border-radius: var(--wb-r-sm);
  background: transparent;
  font-size: 12px;
  font-weight: 700;
  color: var(--wb-accent);
  cursor: pointer;
}

.wb-group-card__title span {
  opacity: 0.6;
}

.wb-group-card__title:hover {
  border-color: color-mix(in srgb, var(--wb-accent) 40%, transparent);
}

.wb-group-name-input {
  width: 120px;
  height: 24px;
  padding: 0 7px;
  margin-left: -6px;
  border: 1px solid var(--wb-edge);
  border-radius: var(--wb-r-sm);
  background: var(--color-base-100);
  color: var(--color-base-content);
  font-size: 12px;
  font-weight: 700;
  outline: none;
}

.wb-group-name-input::placeholder {
  font-weight: 500;
  color: var(--color-secondary);
}

.wb-group-card__date {
  font-size: 10.5px;
  color: var(--color-secondary);
}

.wb-group-card__count {
  flex: 1;
  min-width: 0;
  /* 搜索时文案变长，放不下就截断，不把组头撑成两行 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
  font-size: 10px;
  color: var(--color-secondary);
  opacity: 0.85;
}

.wb-group-card__act,
.wb-selection__act {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid transparent;
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
}

.wb-group-card__act:active,
.wb-selection__act:active {
  background: var(--wb-panel-2);
}

/* 组内已标记自定义号码时，图标按钮点亮并显示号码 */
.wb-group-card__act.is-active {
  width: auto;
  padding: 0 6px;
  gap: 3px;
  border-color: var(--wb-edge-soft);
  color: var(--wb-accent);
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
}

.wb-group-card__hit-num {
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}

.wb-group-card__act.is-danger:hover,
.wb-selection__act.is-danger:hover {
  color: var(--wb-rose-text);
}

.wb-subgroup-list {
  margin: 0;
  padding: 6px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wb-selection {
  padding: 7px 9px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: var(--color-base-100);
}

/* 包含自定义号码：整条记录不再加粗、不发光，只在四个角画命中色定位角标 */
.wb-selection.is-hit {
  position: relative;
}

/*
 * 四角角标：沿卡片圆角画一圈 2px 命中色边，再用遮罩只保留四个角，
 * 这样角标跟着圆角走，不会像直角线那样戳出卡片。
 */
.wb-selection.is-hit::before {
  content: "";
  position: absolute;
  inset: -1px;
  border: 2px solid var(--wb-hit);
  border-radius: inherit;
  pointer-events: none;
  -webkit-mask:
    linear-gradient(#000 0 0) top left / 12px 12px no-repeat,
    linear-gradient(#000 0 0) top right / 12px 12px no-repeat,
    linear-gradient(#000 0 0) bottom left / 12px 12px no-repeat,
    linear-gradient(#000 0 0) bottom right / 12px 12px no-repeat;
  mask:
    linear-gradient(#000 0 0) top left / 12px 12px no-repeat,
    linear-gradient(#000 0 0) top right / 12px 12px no-repeat,
    linear-gradient(#000 0 0) bottom left / 12px 12px no-repeat,
    linear-gradient(#000 0 0) bottom right / 12px 12px no-repeat;
}

.wb-selection__head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wb-selection__sub {
  flex-shrink: 0;
  padding: 1px 6px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-sm);
  color: var(--color-secondary);
  font-size: 9.5px;
  font-weight: 700;
}

.wb-selection__sub.is-latest {
  border-color: var(--wb-edge-soft);
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
  color: var(--wb-accent);
}

.wb-selection__time {
  font-size: 10.5px;
  color: var(--color-secondary);
}

.wb-selection__count {
  flex-shrink: 0;
  padding: 1px 6px;
  border: 1px solid var(--wb-edge-soft);
  border-radius: var(--wb-r-sm);
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
  color: var(--wb-accent);
  font-size: 10px;
  font-weight: 700;
}

/* 命中自定义号码的标记 */
.wb-selection__hit {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 7px;
  border: 1px solid color-mix(in srgb, var(--wb-hit) 55%, transparent);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--wb-hit-text);
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
}

/* 与组内更早记录号码完全相同时的提醒 */
.wb-selection__dup {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--wb-r-sm);
  border: 1px dashed color-mix(in srgb, var(--wb-gold) 55%, transparent);
  color: var(--wb-gold-text);
  font-size: 9.5px;
  font-weight: 600;
  white-space: nowrap;
}

.wb-selection__actions {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

/* 号码改成按波色着色的胶囊：只在胶囊之间换行，不会把两位数从中间断开 */
.wb-selection__nums {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  margin: 6px 0 0;
  user-select: text;
}

.wb-rec-num {
  min-width: 23px;
  padding: 0 3px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-base-content);
  font-family: var(--wb-font-num);
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
  text-align: center;
}

.wb-rec-num.is-red {
  border-color: color-mix(in srgb, var(--wb-rose) 50%, transparent);
  background: color-mix(in srgb, var(--wb-rose) 10%, transparent);
  color: var(--wb-rose-text);
}

.wb-rec-num.is-blue {
  border-color: color-mix(in srgb, var(--wb-blue) 50%, transparent);
  background: color-mix(in srgb, var(--wb-blue) 10%, transparent);
  color: var(--wb-blue-text);
}

.wb-rec-num.is-green {
  border-color: color-mix(in srgb, var(--wb-green) 50%, transparent);
  background: color-mix(in srgb, var(--wb-green) 10%, transparent);
  color: var(--wb-green-text);
}

/*
 * 被标记的号码：去掉底色、保留波色描边，不加粗，只把号码字染成命中色，
 * 正上方挂一个往下指的命中色光束三角，再沿边框跑一圈命中色流光。
 */
.wb-rec-num.is-hit {
  position: relative;
  background: transparent;
  color: var(--wb-hit-text);
}

/*
 * 命中指示：从上往下指的光束三角，尖端落在号码顶边，轻微上下点动。
 * 三角用边框画（不用 clip-path），这样 drop-shadow 的辉光不会被裁掉；
 * 顶部用遮罩淡出，压到上一行号码时不会显得粘连。
 */
.wb-rec-num.is-hit::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: calc(100% + 1px);
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 7px solid var(--wb-hit);
  transform: translate(-50%, 0);
  filter: drop-shadow(0 0 3px color-mix(in srgb, var(--wb-hit) 80%, transparent));
  -webkit-mask: linear-gradient(to bottom, transparent 0%, #000 85%);
  mask: linear-gradient(to bottom, transparent 0%, #000 85%);
  pointer-events: none;
  animation: wb-hit-point 1.2s ease-in-out infinite;
}

@keyframes wb-hit-point {
  0%,
  100% {
    transform: translate(-50%, 0);
  }

  50% {
    transform: translate(-50%, -2px);
  }
}

/* 注册角度属性，conic-gradient 的起始角才能做插值，流光才是连续转动 */
@property --wb-hit-angle {
  syntax: "<angle>";
  inherits: false;
  initial-value: 0deg;
}

.wb-rec-num.is-hit::before {
  content: "";
  position: absolute;
  inset: -1px;
  border-radius: inherit;
  padding: 2px;
  background: conic-gradient(
    from var(--wb-hit-angle),
    transparent 0deg 200deg,
    color-mix(in srgb, var(--wb-hit) 55%, #fff) 345deg 360deg
  );
  /* 挖掉中间内容区，只留描边那一圈 */
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  pointer-events: none;
  animation: wb-hit-orbit 1.4s linear infinite;
}

@keyframes wb-hit-orbit {
  to {
    --wb-hit-angle: 360deg;
  }
}

/* 用户关闭动效时只留命中色号码字和静态三角，不转流光、不点动 */
@media (prefers-reduced-motion: reduce) {
  .wb-rec-num.is-hit::before {
    animation: none;
    content: none;
  }

  .wb-rec-num.is-hit::after {
    animation: none;
  }
}

/* 筛选条件回显：底部一行小标签，说明这批号码由哪些条件筛出 */
.wb-selection__conditions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 6px 0 0;
  padding-top: 6px;
  border-top: 1px dashed var(--wb-line);
}

.wb-selection__conditions-title {
  flex-shrink: 0;
  font-size: 9.5px;
  color: var(--color-secondary);
  opacity: 0.85;
}

/* 条件行开头的组内序号：筛选1、筛选2… */
.wb-selection__cond-index {
  flex-shrink: 0;
  padding: 1px 6px;
  border: 1px solid var(--wb-edge-soft);
  border-radius: var(--wb-r-sm);
  background: color-mix(in srgb, var(--wb-accent) 10%, transparent);
  color: var(--wb-accent);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1.6;
}

.wb-selection__cond {
  padding: 1px 6px;
  border-radius: var(--wb-r-sm);
  background: color-mix(in srgb, var(--wb-accent) 8%, transparent);
  color: color-mix(in srgb, var(--wb-accent) 75%, var(--color-base-content));
  font-size: 9.5px;
  line-height: 1.6;
  white-space: nowrap;
}

.wb-selection__cond-more {
  padding: 1px 6px;
  border: 1px dashed var(--wb-line-strong);
  border-radius: var(--wb-r-sm);
  background: transparent;
  color: var(--color-secondary);
  font-family: inherit;
  font-size: 9.5px;
  line-height: 1.5;
  cursor: pointer;
}

.wb-scheme-save {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wb-scheme-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-base-content);
  font-size: 12px;
  outline: none;
}

.wb-scheme-input:focus {
  border-color: var(--wb-edge);
}

.wb-scheme-list {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wb-scheme-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: var(--wb-panel-2);
}

.wb-scheme-item__meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.wb-scheme-item__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
}

.wb-scheme-item__time {
  font-size: 10px;
  color: var(--color-secondary);
}

.wb-scheme-item__actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
}

/* ── 输出设置 ── */
.wb-output-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wb-output-row--custom {
  margin-top: 8px;
}

.wb-output-label {
  font-size: 12px;
  font-weight: 600;
}

.wb-output-options {
  display: flex;
  gap: 4px;
}

.wb-output-option {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.wb-output-option.is-on {
  border-color: var(--wb-edge);
  background: color-mix(in srgb, var(--wb-accent) 12%, transparent);
  color: var(--wb-accent);
  box-shadow: inset 0 -2px 0 var(--wb-accent);
}

.wb-output-check {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 12px;
  cursor: pointer;
}

.wb-output-preview {
  margin-top: 10px;
  border: 1px solid var(--wb-line);
  border-radius: var(--wb-r-md);
  background: var(--wb-panel-2);
  padding: 7px 9px;
}

.wb-output-preview__title {
  margin-bottom: 4px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--color-secondary);
}

.wb-output-preview__body {
  margin: 0;
  max-height: 140px;
  overflow: auto;
  font-family: var(--wb-font-num);
  font-size: 11.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
}

.wb-output-copy {
  width: 100%;
  height: 34px;
  margin-top: 12px;
}

@media (min-width: 680px) {
  .wb-header {
    padding-right: 8px;
  }
}

/* 400 及以下：收紧操作按钮，保证首行在窄屏也不换行 */
@media (max-width: 400px) {
  .wb-action-btn {
    padding: 0 5px;
    font-size: 10.5px;
  }

  .wb-actions .wb-action-btn--lg {
    padding: 0 12px;
  }
}

/* 340 及以下：再压一档按钮间距与内边距，320 宽也能一行放下 */
@media (max-width: 340px) {
  .wb-actions {
    gap: 3px;
  }

  .wb-action-btn {
    padding: 0 4px;
  }

  .wb-actions .wb-action-btn--lg {
    padding: 0 8px;
  }
}

@media (max-width: 360px) {
  .wb-view-tab {
    padding: 0 5px;
    font-size: 10.5px;
  }
}
</style>
