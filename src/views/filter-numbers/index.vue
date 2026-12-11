<script setup lang="ts">
defineOptions({ name: 'FilterNumbersPage' })
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from '@/utils/feedback'
import {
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

/** 选择记录的时间戳：只显示时分秒，记录按天回溯不超过 100 条 */
function formatLogTime(at: number): string {
  return new Date(at).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatSelectionIds(ids: number[], separator: string = ' '): string {
  return ids.map(id => String(id).padStart(2, '0')).join(separator)
}

/** 按天归组：一天只出现一个「第 N 组」，当天每次确认是组内的一个子组 */
interface SelectionGroupView {
  key: string
  name: string
  label: string
  dateLabel: string
  items: { id: string; at: number; ids: number[]; subLabel: string }[]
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
      const items = asc
        .map((pick, pickIndex) => ({ id: pick.id, at: pick.at, ids: pick.ids, subLabel: `子组${pickIndex + 1}` }))
        .reverse()
      const key = dateKeyOf(group.at)
      const [, month, day] = key.split('-')
      const suffix = key === todayKey ? '今天' : key === yesterdayKey ? '昨天' : ''
      return {
        key: group.id,
        name: group.name,
        label: group.name || `第${index + 1}组`,
        dateLabel: `${month}-${day}${suffix ? ` · ${suffix}` : ''}`,
        items,
      }
    })
    .reverse()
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
        <div class="wb-pick-confirm" role="dialog" aria-label="加入选择记录" @click.stop>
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
                @click="clearSelections"
              >清空</button>
              <button type="button" class="wb-sheet__close" aria-label="关闭" @click="showLogs = false">
                <span class="icon-[tabler--x] size-4"></span>
              </button>
            </div>
          </div>

          <div class="wb-sheet__body">
            <p v-if="selectionGroupsView.length === 0" class="wb-sheet__empty">
              还没有选择记录。点结果栏的「选号」，确认把当前命中号码加入后，就会按天分组记录在这里。
            </p>

            <div v-else class="wb-log-list">
              <section v-for="group in selectionGroupsView" :key="group.key" class="wb-group-card">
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
                  <span class="wb-group-card__count u-tabular">{{ group.items.length }} 个子组</span>
                </header>

                <ul class="wb-subgroup-list">
                  <li v-for="item in group.items" :key="item.id" class="wb-selection">
                    <div class="wb-selection__head">
                      <span class="wb-selection__sub">{{ item.subLabel }}</span>
                      <span class="wb-selection__time u-tabular">{{ formatLogTime(item.at) }}</span>
                      <span class="wb-selection__count u-tabular">{{ item.ids.length }} 码</span>
                      <button
                        type="button"
                        class="wb-selection__del"
                        aria-label="删除该条选择"
                        @click="deleteSelection(group.key, item.id)"
                      >
                        <span class="icon-[tabler--trash] size-3.5"></span>
                      </button>
                    </div>
                    <p class="wb-selection__nums u-tabular">{{ formatSelectionIds(item.ids, outputSeparator) }}</p>
                  </li>
                </ul>
              </section>
            </div>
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
.wb-page {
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
  --wb-rose-soft: color-mix(in srgb, var(--wb-rose) 16%, transparent);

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
  border-bottom: 1px solid var(--color-base-300);
  background: var(--page-bg);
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
  border-radius: 8px;
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.1s ease;
}

.wb-icon-btn {
  width: 28px;
  height: 28px;
  border-color: var(--color-base-300);
  background: var(--color-base-100);
}

.wb-icon-btn.is-on {
  border-color: color-mix(in srgb, var(--wb-accent) 58%, transparent);
  background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
  color: var(--wb-accent);
}

.wb-back:active,
.wb-icon-btn:active {
  transform: scale(0.94);
}

.wb-back:hover,
.wb-icon-btn:hover {
  background: var(--color-base-200);
  color: var(--color-base-content);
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
  letter-spacing: -0.01em;
}

.wb-view-pills {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--color-base-300);
  border-radius: 8px;
  background: var(--color-base-200);
}

.wb-view-tab {
  height: 24px;
  padding: 0 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.wb-view-tab.is-active {
  background: var(--color-base-300);
  color: var(--wb-accent, var(--color-primary));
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
  border: 1px solid var(--color-base-300);
  border-radius: 10px;
  background: var(--color-base-100);
  box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
}

.wb-more-menu button {
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-base-content);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.wb-more-menu button:hover {
  background: var(--color-base-200);
}

.wb-more-count {
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--color-base-300);
  color: var(--color-secondary);
  font-size: 9.5px;
  font-weight: 700;
}

/* 整页滚动：结果栏随页面一起滚走，把剩余高度让给条件区 */
.wb-toolbar {
  padding: 8px 10px 6px;
  border-top: 1px solid var(--color-base-300);
  border-bottom: 1px solid var(--color-base-300);
  background: var(--color-base-100);
}

.wb-toolbar-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.wb-stats {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.wb-collapse-btn {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-base-300);
  border-radius: 6px;
  background: var(--color-base-200);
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

.wb-hit-count strong {
  font-size: 18px;
  line-height: 1;
  font-weight: 700;
  color: var(--color-base-content);
}

.wb-wave-row {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 4px;
}

.wb-wave-bar {
  width: 48px;
  height: 6px;
  flex-shrink: 0;
  display: flex;
  overflow: hidden;
  border-radius: 999px;
  background: var(--color-base-200);
}

.wb-wave-seg {
  height: 100%;
  transition: width 0.2s ease;
}

.wb-wave-seg.is-red { background: var(--wb-rose); }
.wb-wave-seg.is-blue { background: var(--wb-blue); }
.wb-wave-seg.is-green { background: var(--wb-green); }

.wb-wave-legend {
  display: flex;
  align-items: center;
  gap: 4px;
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
}

.wb-action-btn {
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 0 7px;
  border: 1px solid var(--color-base-300);
  border-radius: 8px;
  background: var(--color-base-200);
  color: var(--color-base-content);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 0.1s ease, background-color 0.14s ease;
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
  box-shadow: 0 0 12px -3px color-mix(in srgb, var(--wb-accent) 65%, transparent);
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
  border: 1px solid var(--color-base-300);
  border-radius: 14px;
  background: var(--color-base-100);
  box-shadow: 0 18px 40px rgba(0, 0, 0, 0.4);
}

.wb-pick-confirm__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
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
  border: 1px solid var(--color-base-300);
  border-radius: 7px;
  background: var(--color-base-200);
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.wb-sep-option.is-on {
  border-color: color-mix(in srgb, var(--wb-accent) 58%, transparent);
  background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
  color: var(--wb-accent);
}

.wb-sep-input {
  flex: 1;
  min-width: 0;
  max-width: 150px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--color-base-300);
  border-radius: 7px;
  background: var(--color-base-200);
  color: var(--color-base-content);
  font-size: 11.5px;
  outline: none;
}

.wb-sep-input:focus {
  border-color: color-mix(in srgb, var(--wb-accent) 60%, transparent);
}

.wb-pick-confirm__nums {
  margin: 10px 0 0;
  max-height: 120px;
  overflow: auto;
  padding: 8px 9px;
  border: 1px solid var(--color-base-300);
  border-radius: 8px;
  background: var(--color-base-200);
  font-family: inherit;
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

/* ── 冲突提示 ── */
.wb-conflict {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
  padding: 5px 7px;
  border: 1px solid color-mix(in srgb, var(--wb-rose) 40%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--wb-rose) 10%, transparent);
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
  border-radius: 999px;
  background: color-mix(in srgb, var(--wb-rose) 16%, transparent);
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
  border: 1px solid var(--color-base-300);
  border-radius: 6px;
  background: var(--color-base-100);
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

.wb-chip {
  flex-shrink: 0;
  height: 22px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

.wb-chip.is-include {
  border-color: color-mix(in srgb, var(--wb-accent) 45%, transparent);
  background: color-mix(in srgb, var(--wb-accent) 15%, transparent);
  color: var(--wb-accent);
}

/* 反过滤条件：玫瑰色（表示"被规则排除"） */
.wb-chip.is-exclude {
  border-color: color-mix(in srgb, var(--wb-rose) 55%, transparent);
  background: color-mix(in srgb, var(--wb-rose) 15%, transparent);
  color: var(--wb-rose-text);
}

/* 手动杀号：中性灰，与反过滤和红波都区分开 */
.wb-chip.is-kill {
  border: 1px dashed color-mix(in srgb, var(--color-base-content) 30%, transparent);
  background: var(--color-base-200);
  color: var(--color-secondary);
  text-decoration: line-through;
}

.wb-chip.is-lock {
  border-color: color-mix(in srgb, var(--wb-gold) 50%, transparent);
  background: color-mix(in srgb, var(--wb-gold) 15%, transparent);
  color: var(--wb-gold-text);
}

.wb-chip.is-pool {
  border-color: color-mix(in srgb, var(--wb-blue) 50%, transparent);
  background: color-mix(in srgb, var(--wb-blue) 15%, transparent);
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
  border-top: 1px solid var(--color-base-300);
  border-radius: 16px 16px 0 0;
  background: var(--color-base-100);
  padding-bottom: env(safe-area-inset-bottom);
}

.wb-sheet__header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--color-base-300);
}

.wb-sheet__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.wb-sheet__close {
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
}

.wb-sheet__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 14px;
}

.wb-sheet__empty {
  margin: 12px 0;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--color-secondary);
}

/* ── 选择记录 ── */
.wb-log-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wb-log-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 组：一天只有一个组，组内是当天多次确认的子组 */
.wb-group-card {
  border: 1px solid var(--color-base-300);
  border-radius: 12px;
  background: color-mix(in srgb, var(--color-base-200) 60%, transparent);
  overflow: hidden;
}

.wb-group-card__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-bottom: 1px solid var(--color-base-300);
  background: var(--color-base-200);
}

.wb-group-card__title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  margin-left: -6px;
  border: 1px dashed transparent;
  border-radius: 6px;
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
  border: 1px solid color-mix(in srgb, var(--wb-accent) 60%, transparent);
  border-radius: 6px;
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
  margin-left: auto;
  font-size: 10px;
  color: var(--color-secondary);
  opacity: 0.85;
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
  border: 1px solid var(--color-base-300);
  border-radius: 9px;
  background: var(--color-base-100);
}

.wb-selection__head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.wb-selection__sub {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--color-base-300);
  color: var(--color-base-content);
  font-size: 9.5px;
  font-weight: 700;
}

.wb-selection__time {
  font-size: 10.5px;
  color: var(--color-secondary);
}

.wb-selection__count {
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--wb-accent) 16%, transparent);
  color: var(--wb-accent);
  font-size: 10px;
  font-weight: 700;
}

.wb-selection__del {
  margin-left: auto;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--color-secondary);
  cursor: pointer;
}

.wb-selection__del:active {
  background: var(--color-base-300);
}

.wb-selection__nums {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-base-content);
  white-space: pre-wrap;
  word-break: break-all;
  user-select: text;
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
  border: 1px solid var(--color-base-300);
  border-radius: 8px;
  background: var(--color-base-200);
  color: var(--color-base-content);
  font-size: 12px;
  outline: none;
}

.wb-scheme-input:focus {
  border-color: color-mix(in srgb, var(--wb-accent) 60%, transparent);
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
  border: 1px solid var(--color-base-300);
  border-radius: 10px;
  background: var(--color-base-200);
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
  border: 1px solid var(--color-base-300);
  border-radius: 7px;
  background: var(--color-base-200);
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.wb-output-option.is-on {
  border-color: color-mix(in srgb, var(--wb-accent) 58%, transparent);
  background: color-mix(in srgb, var(--wb-accent) 14%, transparent);
  color: var(--wb-accent);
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
  border: 1px solid var(--color-base-300);
  border-radius: 10px;
  background: var(--color-base-200);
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
  font-family: inherit;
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

@media (max-width: 360px) {
  .wb-view-tab {
    padding: 0 5px;
    font-size: 10.5px;
  }

  .wb-wave-legend {
    display: none;
  }

  .wb-action-btn {
    padding: 0 6px;
    font-size: 10.5px;
  }
}
</style>
