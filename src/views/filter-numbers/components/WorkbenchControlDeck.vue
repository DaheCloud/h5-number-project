<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  ActionMode,
  ConditionState,
  FilterDimension,
  FilterGroup,
  FilterTab,
  QuickCombo,
  TabKey,
} from '../useFilterWorkbench'
import FilterButton from './FilterButton.vue'

const props = defineProps<{
  groups: FilterGroup[]
  tabs: FilterTab[]
  activeTab: TabKey
  actionMode: ActionMode
  usedCount: number
  tabCounts: Record<TabKey, { include: number; exclude: number }>
  stateOf: (dim: FilterDimension, value: string) => ConditionState
  quickCombos: QuickCombo[]
  /** 每个常用组合的使用次数（用于显示徽标） */
  comboUsage?: Record<string, number>
}>()

const emit = defineEmits<{
  'tab-change': [tab: TabKey]
  'mode-change': [mode: ActionMode]
  toggle: [dim: FilterDimension, value: string]
  exclude: [dim: FilterDimension, value: string]
  'quick-combo': [combo: QuickCombo]
}>()

/** 仅看已选：隐藏当前 Tab 下没有任何生效条件的分组 */
const onlyActive = ref(false)

const visibleGroups = computed(() => {
  if (!onlyActive.value) return props.groups
  return props.groups
    .map(group => ({
      ...group,
      options: group.options.filter(option => props.stateOf(option.dim, option.val) !== null),
    }))
    .filter(group => group.options.length > 0)
})

const activeInTab = computed(() => {
  const counts = props.tabCounts[props.activeTab]
  return counts.include + counts.exclude
})

function onToggle(dim: FilterDimension, value: string) {
  emit('toggle', dim, value)
}

function onExclude(dim: FilterDimension, value: string) {
  emit('exclude', dim, value)
}
</script>

<template>
  <section class="wb-control-deck">
    <div class="wb-mode-bar">
      <div class="wb-mode-switch">
        <button
          type="button"
          class="wb-mode-btn"
          :class="{ 'is-include': actionMode === 'include' }"
          @click="emit('mode-change', 'include')"
        >+ 正选</button>
        <button
          type="button"
          class="wb-mode-btn"
          :class="{ 'is-exclude': actionMode === 'exclude' }"
          @click="emit('mode-change', 'exclude')"
        >− 反过滤</button>
      </div>

      <div class="wb-mode-meta">
        <span
          class="wb-mode-hint"
          :class="{ 'is-exclude': actionMode === 'exclude' }"
        >{{ actionMode === 'include' ? '点按正选 · 长按反过滤' : '点按即排除 · 长按恢复正选' }}</span>
        <span class="wb-used-badge u-tabular">已用 {{ usedCount }} 项</span>
        <button
          type="button"
          class="wb-only-active"
          :class="{ 'is-on': onlyActive }"
          :disabled="activeInTab === 0"
          :title="onlyActive ? '显示全部条件' : '只看当前分类下已选的条件'"
          @click="onlyActive = !onlyActive"
        >已选</button>
      </div>
    </div>

    <!-- 常用组合：按使用频次动态排序，点得多的排在前面 -->
    <div class="wb-quick-row scrollbar-hide">
      <button
        v-for="combo in quickCombos"
        :key="combo.key"
        type="button"
        class="wb-quick-chip"
        :title="comboUsage?.[combo.key] ? `${combo.desc} · 已用 ${comboUsage[combo.key]} 次` : combo.desc"
        @click="emit('quick-combo', combo)"
      >
        <span>{{ combo.label }}</span>
        <span v-if="comboUsage?.[combo.key]" class="wb-quick-chip__count u-tabular">{{ comboUsage[combo.key] }}</span>
      </button>
    </div>

    <div class="wb-tabs">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        class="wb-tab"
        :class="{ 'is-active': activeTab === tab.key }"
        @click="emit('tab-change', tab.key)"
      >
        <span class="wb-tab__label">{{ tab.label }}</span>
        <span v-if="tabCounts[tab.key].include > 0" class="wb-tab-count is-include u-tabular">
          +{{ tabCounts[tab.key].include }}
        </span>
        <span v-if="tabCounts[tab.key].exclude > 0" class="wb-tab-count is-exclude u-tabular">
          −{{ tabCounts[tab.key].exclude }}
        </span>
      </button>
    </div>

    <div class="wb-control-pad scrollbar-hide">
      <div
        v-for="(group, index) in visibleGroups"
        :key="group.title"
        class="wb-group"
        :class="{ 'is-first': index === 0 }"
      >
        <div class="wb-group-title">{{ group.title }}</div>
        <div
          class="wb-group-grid"
          :style="{ gridTemplateColumns: `repeat(${group.cols}, minmax(0, 1fr))` }"
        >
          <FilterButton
            v-for="item in group.options"
            :key="`${item.dim}-${item.val}`"
            :label="item.label"
            :sub="item.sub"
            :hint="item.hint"
            :size="group.size"
            :dim="item.dim"
            :value="item.val"
            :state="stateOf(item.dim, item.val)"
            @toggle="onToggle"
            @exclude="onExclude"
          />
        </div>
      </div>
      <p v-if="visibleGroups.length === 0" class="wb-pad-empty">
        当前分类下还没有已选条件
      </p>
    </div>
  </section>
</template>

<style scoped>
/* 整页滚动：面板随内容自然展开，不再内部滚动 */
.wb-control-deck {
  display: flex;
  flex-direction: column;
}

.wb-mode-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px 6px;
}

.wb-mode-switch {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-md, 6px);
  background: var(--wb-panel, var(--color-base-100));
}

.wb-mode-btn {
  flex-shrink: 0;
  height: 28px;
  padding: 0 11px;
  border: 0;
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

/* 选中态：透明底 + 底部光条 + 极淡外发光，不做实心填充 */
.wb-mode-btn.is-include {
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 12%, transparent);
  color: var(--wb-accent, var(--color-primary));
  box-shadow:
    inset 0 -2px 0 var(--wb-accent, var(--color-primary)),
    0 0 10px -3px var(--wb-glow-edge, transparent);
}

.wb-mode-btn.is-exclude {
  background: color-mix(in srgb, var(--wb-rose, #f43f5e) 14%, transparent);
  color: var(--wb-rose-text, #fda4af);
  box-shadow:
    inset 0 -2px 0 var(--wb-rose, #f43f5e),
    0 0 10px -3px color-mix(in srgb, var(--wb-rose, #f43f5e) var(--wb-glow, 0%), transparent);
}

.wb-mode-meta {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
}

.wb-mode-hint {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  color: var(--color-secondary);
  opacity: 0.8;
}

.wb-mode-hint.is-exclude {
  color: var(--wb-rose-text, #fda4af);
  opacity: 1;
}

.wb-used-badge {
  flex-shrink: 0;
  padding: 2px 6px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-secondary);
  font-size: 10.5px;
  font-weight: 600;
}

.wb-tabs {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
  padding: 0 10px 6px;
}

.wb-tab {
  position: relative;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 0 2px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-md, 6px);
  background: var(--wb-panel, var(--color-base-100));
  color: var(--color-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

/* 选中态：透明底 + 强调描边 + 底部光条 */
.wb-tab.is-active {
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 10%, transparent);
  border-color: var(--wb-edge, color-mix(in srgb, var(--wb-accent, var(--color-primary)) 58%, transparent));
  color: var(--color-base-content);
  box-shadow: inset 0 -2px 0 var(--wb-accent, var(--color-primary));
}

.wb-tab__label {
  white-space: nowrap;
}

.wb-tab-count {
  padding: 0 3px;
  border-radius: 3px;
  font-size: 9.5px;
  font-weight: 700;
}

.wb-tab-count.is-include {
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 20%, transparent);
  color: var(--wb-accent, var(--color-primary));
}

.wb-tab-count.is-exclude {
  background: color-mix(in srgb, var(--wb-rose, #f43f5e) 20%, transparent);
  color: var(--wb-rose-text, #fda4af);
}

/* 整页滚动：面板不再内部滚动，全部条件一次展开 */
.wb-control-pad {
  padding: 0 10px 16px;
}

/* ── 常用组合 ── */
.wb-quick-row {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 10px 6px;
  overflow-x: auto;
}

.wb-quick-chip {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 9px;
  border: 1px dashed var(--wb-line-strong, var(--color-base-300));
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-secondary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}

.wb-quick-chip__count {
  padding: 0 4px;
  border-radius: var(--wb-r-sm, 4px);
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 12%, transparent);
  color: var(--wb-accent, var(--color-primary));
  font-size: 9px;
  font-weight: 700;
  line-height: 1.5;
}

.wb-quick-chip:hover,
.wb-quick-chip:active {
  border-style: solid;
  border-color: var(--wb-edge, color-mix(in srgb, var(--wb-accent, var(--color-primary)) 55%, transparent));
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 10%, transparent);
  color: var(--wb-accent, var(--color-primary));
}

/* ── 面板工具条 ── */
.wb-only-active {
  flex-shrink: 0;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-secondary);
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
}

.wb-only-active.is-on {
  border-color: var(--wb-edge, color-mix(in srgb, var(--wb-accent, var(--color-primary)) 58%, transparent));
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 10%, transparent);
  color: var(--wb-accent, var(--color-primary));
  box-shadow: inset 0 -2px 0 var(--wb-accent, var(--color-primary));
}

.wb-only-active:disabled {
  opacity: 0.4;
  pointer-events: none;
}

.wb-pad-empty {
  padding: 18px 0;
  text-align: center;
  font-size: 11.5px;
  color: var(--color-secondary);
}

.wb-group {
  margin-top: 12px;
}

.wb-group.is-first {
  margin-top: 2px;
}

.wb-group-title {
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 500;
  color: var(--color-secondary);
}

.wb-group-grid {
  display: grid;
  gap: 6px;
}

@media (max-width: 360px) {
  .wb-mode-hint {
    display: none;
  }
}

/* 计数统一等宽 */
.u-tabular {
  font-family: var(--wb-font-num, inherit);
}
</style>
