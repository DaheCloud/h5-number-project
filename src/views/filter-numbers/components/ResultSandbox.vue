<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { DistributionGroup, MissReason, ViewMode, WorkbenchNumber } from '../useFilterWorkbench'

const props = defineProps<{
  numbers: WorkbenchNumber[]
  matchedNumbers: WorkbenchNumber[]
  matchedIds: Set<number>
  manualKill: number[]
  manualLock: number[]
  pool: number[] | null
  missReasons: Map<number, MissReason[]>
  viewMode: ViewMode
  collapsed: boolean
  showAttr: boolean
  addedIds: Set<number>
  removedIds: Set<number>
  distributions: DistributionGroup[]
}>()

const emit = defineEmits<{
  kill: [id: number]
  lock: [id: number]
  expand: []
  inspect: [id: number]
}>()

const LONG_PRESS_MS = 420

let pressTimer: ReturnType<typeof setTimeout> | null = null
let longPressed = false
const pressedId = ref<number | null>(null)

function clearPress() {
  if (pressTimer) {
    clearTimeout(pressTimer)
    pressTimer = null
  }
  pressedId.value = null
}

function onPressStart(id: number) {
  longPressed = false
  clearPress()
  pressedId.value = id
  pressTimer = setTimeout(() => {
    longPressed = true
    pressedId.value = null
    emit('lock', id)
  }, LONG_PRESS_MS)
}

function onPressEnd() {
  clearPress()
}

function onCellClick(id: number) {
  if (longPressed) {
    longPressed = false
    return
  }
  emit('kill', id)
}

function onContextMenu(id: number) {
  clearPress()
  emit('lock', id)
}

onBeforeUnmount(clearPress)

const previewText = computed(() => {
  if (props.matchedNumbers.length === 0) return '无命中号码'
  const preview = props.matchedNumbers.slice(0, 8).map(number => number.label).join(' ')
  return props.matchedNumbers.length > 8 ? `${preview} ...` : preview
})

function isKill(id: number): boolean {
  return props.manualKill.includes(id)
}

function isLock(id: number): boolean {
  return props.manualLock.includes(id)
}

function isOutOfPool(id: number): boolean {
  return !!props.pool && !props.pool.includes(id)
}

function cellClass(number: WorkbenchNumber) {
  const classes: string[] = []
  if (isKill(number.id)) classes.push('wb-manual-kill')
  else if (props.matchedIds.has(number.id)) classes.push(`wb-hit-${number.wave.key}`)
  else classes.push('wb-dimmed')

  if (isOutOfPool(number.id)) classes.push('wb-out-pool')
  if (isLock(number.id)) classes.push('wb-manual-lock')
  if (props.addedIds.has(number.id)) classes.push('wb-just-added')
  if (props.removedIds.has(number.id)) classes.push('wb-just-removed')
  return classes
}

function attrText(number: WorkbenchNumber): string {
  return `${number.zodiac.label}${number.wuxing.label}`
}

function cellTitle(number: WorkbenchNumber): string {
  const reasons = props.missReasons.get(number.id)
  const base = `${number.label} ${number.waveLabel} ${number.zodiac.label} ${number.wuxing.label}`
  if (!reasons || reasons.length === 0) return base
  return `${base}｜落选：${reasons.map(describeReason).join('；')}`
}

/** 把落选原因转成一句话 */
function describeReason(reason: MissReason): string {
  if (reason.kind === 'kill') return '手动杀号'
  if (reason.kind === 'pool') return '不在号码池内'
  if (reason.kind === 'include') return `未满足${reason.dimLabel}（${reason.values?.join('/')}）`
  return `被${reason.dimLabel}排除（${reason.values?.join('/')}）`
}

function reasonText(id: number): string {
  const reasons = props.missReasons.get(id)
  if (!reasons || reasons.length === 0) return ''
  return reasons.map(describeReason).join('；')
}

const visibleDistributions = computed(() => props.distributions
  // 数量为 0 的分类不占位：既无号码可看，条形也是空的
  .map(group => ({ ...group, items: group.items.filter(item => item.count > 0) }))
  .filter(group => group.items.length > 0))

// ── 分组折叠：默认展开生肖与波色，其余收起；折叠状态跨刷新保留 ──

const COLLAPSE_KEY = 'workbench-dist-collapsed-v1'
const DEFAULT_OPEN = new Set(['zodiac', 'wave'])
const SUMMARY_LIMIT = 6

function loadCollapseOverrides(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed as Record<string, boolean> : {}
  } catch {
    return {}
  }
}

const collapseOverrides = ref<Record<string, boolean>>(loadCollapseOverrides())

function saveCollapseOverrides() {
  try {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapseOverrides.value))
  } catch {
    // 隐私模式等场景下 localStorage 不可用，忽略即可
  }
}

function isCollapsed(key: string): boolean {
  return collapseOverrides.value[key] ?? !DEFAULT_OPEN.has(key)
}

function toggleGroup(key: string) {
  collapseOverrides.value = { ...collapseOverrides.value, [key]: !isCollapsed(key) }
  saveCollapseOverrides()
}

const allCollapsed = computed(() => visibleDistributions.value.every(group => isCollapsed(group.key)))

function toggleAll() {
  const collapse = !allCollapsed.value
  const next = { ...collapseOverrides.value }
  for (const group of visibleDistributions.value) next[group.key] = collapse
  collapseOverrides.value = next
  saveCollapseOverrides()
}

/** 收起时标题行只展示前几项的数量摘要，避免精确合数这类长列表撑爆标题 */
function summaryItems(group: DistributionGroup) {
  return group.items.slice(0, SUMMARY_LIMIT)
}

const numberById = computed(() => new Map(props.numbers.map(number => [number.id, number])))

function numberTitle(id: number): string {
  const number = numberById.value.get(id)
  return number ? cellTitle(number) : String(id).padStart(2, '0')
}
</script>

<template>
  <section class="wb-result-stage" :class="{ 'is-collapsed': collapsed }">
    <button
      v-if="collapsed"
      type="button"
      class="wb-collapsed-bar"
      @click="emit('expand')"
    >
      <span class="wb-collapsed-summary">
        <span class="wb-collapsed-title">结果已收起</span>
        <span class="wb-collapsed-preview u-tabular">{{ previewText }}</span>
      </span>
      <span class="wb-collapsed-action">
        <span>点此展开</span>
        <span class="icon-[tabler--chevron-down] size-3.5"></span>
      </span>
    </button>

    <div v-else class="wb-result-panel scrollbar-hide" :class="`wb-view-${viewMode}`">
      <!-- 视图标识：沙盘与仅命中用不同的密度和标注，避免看成同一个界面 -->
      <p v-if="viewMode !== 'dist'" class="wb-panel-caption">
        <span class="wb-panel-caption__dot" :class="`is-${viewMode}`"></span>
        <span v-if="viewMode === 'sandbox'">沙盘 · 全部 {{ numbers.length }} 码</span>
        <span v-else>仅命中 · {{ matchedNumbers.length }} 码</span>
      </p>

      <!-- 沙盘：7×7 全量号码 -->
      <div v-if="viewMode === 'sandbox'" class="wb-sandbox">
        <button
          v-for="number in numbers"
          :key="number.id"
          type="button"
          class="wb-sand-cell u-tabular"
          :class="cellClass(number)"
          :title="cellTitle(number)"
          @click="onCellClick(number.id)"
          @contextmenu.prevent="onContextMenu(number.id)"
          @touchstart.passive="onPressStart(number.id)"
          @touchend="onPressEnd"
          @touchmove.passive="onPressEnd"
          @touchcancel="onPressEnd"
          @mousedown="onPressStart(number.id)"
          @mouseup="onPressEnd"
          @mouseleave="onPressEnd"
        >
          <span class="wb-sand-cell__num">{{ number.label }}</span>
          <span v-if="showAttr" class="wb-sand-cell__attr">{{ attrText(number) }}</span>
        </button>
      </div>

      <!-- 仅命中 -->
      <div v-else-if="viewMode === 'matched'" class="wb-matched">
        <template v-if="matchedNumbers.length > 0">
          <button
            v-for="number in matchedNumbers"
            :key="number.id"
            type="button"
            class="wb-hit-ball u-tabular"
            :class="[
              `wb-wave-${number.wave.key}`,
              { 'wb-is-lock': isLock(number.id), 'wb-just-added': addedIds.has(number.id) },
            ]"
            :title="cellTitle(number)"
            @click="onCellClick(number.id)"
            @contextmenu.prevent="onContextMenu(number.id)"
            @touchstart.passive="onPressStart(number.id)"
            @touchend="onPressEnd"
            @touchmove.passive="onPressEnd"
            @touchcancel="onPressEnd"
            @mousedown="onPressStart(number.id)"
            @mouseup="onPressEnd"
            @mouseleave="onPressEnd"
          >
            <span class="wb-hit-ball__num">{{ number.label }}</span>
            <span v-if="showAttr" class="wb-hit-ball__attr">{{ attrText(number) }}</span>
          </button>
        </template>
        <div v-else class="wb-result-empty">
          <p class="wb-result-empty__title">当前无命中号码</p>
          <p class="wb-result-empty__hint">下方会指出冲突条件，移除其一即可恢复</p>
        </div>

        <!-- 手动微调在任何视图下都可见可改 -->
        <div v-if="manualKill.length > 0 || manualLock.length > 0" class="wb-manual-strip">
          <span class="wb-manual-strip__title">手动微调</span>
          <button
            v-for="id in manualLock"
            :key="`lock-${id}`"
            type="button"
            class="wb-manual-pill is-lock u-tabular"
            @click="emit('lock', id)"
          >★ {{ String(id).padStart(2, '0') }}</button>
          <button
            v-for="id in manualKill"
            :key="`kill-${id}`"
            type="button"
            class="wb-manual-pill is-kill u-tabular"
            @click="emit('kill', id)"
          >× {{ String(id).padStart(2, '0') }}</button>
        </div>
      </div>

      <!-- 分布 -->
      <div v-else class="wb-dist">
        <div v-if="matchedNumbers.length === 0" class="wb-result-empty">
          <p class="wb-result-empty__title">当前无命中号码</p>
          <p class="wb-result-empty__hint">下方会指出冲突条件，移除其一即可恢复</p>
        </div>
        <template v-else>
          <div class="wb-dist-toolbar">
            <span class="wb-dist-toolbar__info">分布 · 命中 {{ matchedNumbers.length }} 码</span>
            <button type="button" class="wb-dist-toolbar__btn" @click="toggleAll">
              {{ allCollapsed ? '全部展开' : '全部收起' }}
            </button>
          </div>

          <div
            v-for="group in visibleDistributions"
            :key="group.key"
            class="wb-dist-group"
          >
            <button
              type="button"
              class="wb-dist-group__head"
              :aria-expanded="!isCollapsed(group.key)"
              @click="toggleGroup(group.key)"
            >
              <span class="wb-dist-group__title">{{ group.title }}</span>
              <span v-if="isCollapsed(group.key)" class="wb-dist-group__summary u-tabular">
                <span
                  v-for="item in summaryItems(group)"
                  :key="item.key"
                  class="wb-dist-group__summary-item"
                  :class="item.hint ? `wb-text-${item.hint}` : ''"
                >{{ item.label }} {{ item.count }}</span>
                <span v-if="group.items.length > SUMMARY_LIMIT" class="wb-dist-group__summary-more">
                  +{{ group.items.length - SUMMARY_LIMIT }}
                </span>
              </span>
              <span
                class="wb-dist-group__chevron icon-[tabler--chevron-down] size-3.5"
                :class="{ 'is-collapsed': isCollapsed(group.key) }"
              ></span>
            </button>

            <div
              v-show="!isCollapsed(group.key)"
              class="wb-dist-rows"
              :class="{ 'is-grid': group.layout === 'grid' }"
            >
              <div
                v-for="item in group.items"
                :key="item.key"
                class="wb-dist-row"
              >
                <span
                  class="wb-dist-row__label"
                  :class="item.hint ? `wb-text-${item.hint}` : ''"
                >{{ item.label }}</span>
                <span class="wb-dist-row__count u-tabular">{{ item.count }}</span>
                <span class="wb-dist-row__bar">
                  <span
                    class="wb-dist-row__fill"
                    :class="item.hint ? `wb-dot-${item.hint}` : 'is-neutral'"
                    :style="{ width: `${item.pct}%` }"
                  ></span>
                </span>
                <span class="wb-dist-row__nums">
                  <button
                    v-for="number in item.numbers"
                    :key="number.id"
                    type="button"
                    class="wb-dist-num u-tabular"
                    :class="[
                      group.colorize ? `is-${number.hint}` : '',
                      { 'wb-manual-lock': isLock(number.id), 'wb-just-added': addedIds.has(number.id) },
                    ]"
                    :title="numberTitle(number.id)"
                    @click="onCellClick(number.id)"
                    @contextmenu.prevent="onContextMenu(number.id)"
                    @touchstart.passive="onPressStart(number.id)"
                    @touchend="onPressEnd"
                    @touchmove.passive="onPressEnd"
                    @touchcancel="onPressEnd"
                    @mousedown="onPressStart(number.id)"
                    @mouseup="onPressEnd"
                    @mouseleave="onPressEnd"
                  >{{ number.label }}</button>
                </span>
              </div>
            </div>
          </div>
        </template>

        <div v-if="manualKill.length > 0 || manualLock.length > 0" class="wb-manual-strip">
          <span class="wb-manual-strip__title">手动微调</span>
          <button
            v-for="id in manualLock"
            :key="`lock-${id}`"
            type="button"
            class="wb-manual-pill is-lock u-tabular"
            @click="emit('lock', id)"
          >★ {{ String(id).padStart(2, '0') }}</button>
          <button
            v-for="id in manualKill"
            :key="`kill-${id}`"
            type="button"
            class="wb-manual-pill is-kill u-tabular"
            @click="emit('kill', id)"
          >× {{ String(id).padStart(2, '0') }}</button>
        </div>
      </div>
    </div>

    <!-- 落选原因提示条：点按号码时显示 -->
    <p v-if="pressedId !== null && reasonText(pressedId)" class="wb-reason-bar">
      {{ String(pressedId).padStart(2, '0') }}：{{ reasonText(pressedId) }}
    </p>
  </section>
</template>

<style scoped>
.wb-result-stage {
  display: flex;
  flex-direction: column;
  padding: 8px 10px 6px;
}

/* 收起时只占一条摘要栏的高度 */
.wb-result-stage.is-collapsed {
  height: 52px;
}

.wb-collapsed-bar {
  width: 100%;
  height: 100%;
  min-height: 38px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-lg, 10px);
  background: var(--wb-panel, var(--color-base-100));
  color: var(--color-base-content);
  cursor: pointer;
}

.wb-collapsed-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wb-collapsed-title {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-secondary);
}

.wb-collapsed-preview {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--color-secondary);
}

.wb-collapsed-action {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  color: var(--color-base-content);
}

/* 整页滚动：结果区不再内部滚动，随页面展开 */
.wb-result-panel {
  position: relative;
  padding: 6px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-lg, 10px);
  /* 极淡网格底纹：只铺在沙盘面板，透明度 ≤ 6% */
  background:
    linear-gradient(var(--wb-grid, transparent) 1px, transparent 1px) 0 0 / 100% 14px,
    linear-gradient(90deg, var(--wb-grid, transparent) 1px, transparent 1px) 0 0 / 14px 100%,
    var(--wb-panel, var(--color-base-100));
}

/* 四角角标：面板本身 overflow: hidden，角标画在内沿才不会被裁掉 */
.wb-result-panel::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 1;
  border: 1px solid var(--wb-edge, transparent);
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

.wb-view-sandbox {
  overflow: hidden;
}

/* 整页滚动：7×7 网格按内容自然撑开，行高不再被外部固定高度压缩 */
.wb-sandbox {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-auto-rows: minmax(32px, auto);
  gap: 4px;
}

.wb-sand-cell {
  position: relative;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-sm, 4px);
  background: var(--wb-panel-2, var(--color-base-200));
  color: var(--color-base-content);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.1s ease, opacity 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
}

.wb-sand-cell:active {
  transform: scale(0.91);
}

.wb-sand-cell__num {
  line-height: 1;
}

.wb-sand-cell__attr {
  font-size: 8.5px;
  font-weight: 500;
  line-height: 1;
  opacity: 0.72;
}

/*
 * 命中格：填充压淡、描边提亮，靠亮边而不是实底表达"命中"。
 * 外圈再叠一层模糊光晕（外发光 + 极淡内发光），让选中格像在发光；
 * 强度跟随主题的 --wb-glow，浅色主题下自动消失，只留描边。
 */
.wb-hit-red {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--wb-rose, #f43f5e) 16%, transparent),
    color-mix(in srgb, var(--wb-rose, #f43f5e) 5%, transparent)
  );
  border-color: color-mix(in srgb, var(--wb-rose, #f43f5e) 92%, transparent);
  color: var(--wb-rose-text, #ffe4e6);
  box-shadow:
    0 0 10px -1px color-mix(in srgb, var(--wb-rose, #f43f5e) var(--wb-glow, 0%), transparent),
    inset 0 0 8px -2px color-mix(in srgb, var(--wb-rose, #f43f5e) var(--wb-glow, 0%), transparent);
}

.wb-hit-blue {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--wb-blue, #3b82f6) 16%, transparent),
    color-mix(in srgb, var(--wb-blue, #3b82f6) 5%, transparent)
  );
  border-color: color-mix(in srgb, var(--wb-blue, #3b82f6) 92%, transparent);
  color: var(--wb-blue-text, #dbeafe);
  box-shadow:
    0 0 10px -1px color-mix(in srgb, var(--wb-blue, #3b82f6) var(--wb-glow, 0%), transparent),
    inset 0 0 8px -2px color-mix(in srgb, var(--wb-blue, #3b82f6) var(--wb-glow, 0%), transparent);
}

.wb-hit-green {
  background: linear-gradient(
    155deg,
    color-mix(in srgb, var(--wb-green, #10b981) 16%, transparent),
    color-mix(in srgb, var(--wb-green, #10b981) 5%, transparent)
  );
  border-color: color-mix(in srgb, var(--wb-green, #10b981) 92%, transparent);
  color: var(--wb-green-text, #d1fae5);
  box-shadow:
    0 0 10px -1px color-mix(in srgb, var(--wb-green, #10b981) var(--wb-glow, 0%), transparent),
    inset 0 0 8px -2px color-mix(in srgb, var(--wb-green, #10b981) var(--wb-glow, 0%), transparent);
}

/* 落选格：只留发丝描边和淡数字，不再整体压到几乎看不见 */
.wb-dimmed {
  background: color-mix(in srgb, var(--color-base-100) 60%, transparent);
  border-color: var(--wb-line, var(--color-base-300));
  color: color-mix(in srgb, var(--color-secondary) 55%, transparent);
}

/* 号码池之外的号码：额外加虚线描边，和"被条件排除"区分开 */
.wb-out-pool {
  border-style: dashed;
}

/*
 * 手动杀号：刻意不使用红/绿/蓝，避免与波色命中混淆。
 * 改用中性灰 + 斜纹 + 虚线边 + 删除线 + 右上角 ✕ 角标，
 * 与「红波命中」（彩色实底）和「被条件排除」（极淡）都能一眼区分。
 */
.wb-manual-kill {
  opacity: 1;
  background:
    repeating-linear-gradient(
      135deg,
      color-mix(in srgb, var(--color-base-content) 7%, transparent) 0 2px,
      transparent 2px 5px
    ),
    var(--color-base-200);
  border: 1px dashed color-mix(in srgb, var(--color-base-content) 30%, transparent);
  color: var(--color-secondary);
  text-decoration: line-through;
  text-decoration-thickness: 1.6px;
}

.wb-manual-kill::after {
  content: "✕";
  position: absolute;
  top: 1px;
  right: 2px;
  z-index: 1;
  font-size: 8px;
  font-weight: 700;
  line-height: 1;
  color: var(--color-secondary);
  pointer-events: none;
}

.wb-manual-lock {
  opacity: 1 !important;
  border: 1.5px solid var(--wb-gold, #f59e0b) !important;
  /* 外发光跟随主题的 --wb-glow：浅色主题下只留描边和内发光 */
  box-shadow: 0 0 9px color-mix(in srgb, var(--wb-gold, #f59e0b) var(--wb-glow, 0%), transparent),
    inset 0 0 6px color-mix(in srgb, var(--wb-gold, #f59e0b) 22%, transparent) !important;
}

.wb-manual-lock::before {
  content: "";
  position: absolute;
  top: 2px;
  right: 2px;
  width: 4.5px;
  height: 4.5px;
  border-radius: 999px;
  background: var(--wb-gold, #f59e0b);
}

/* 本次操作新增：短暂高亮 */
.wb-just-added {
  animation: wb-flash-add 1.2s ease-out;
}

/* 本次操作移出：短暂高亮 */
.wb-just-removed {
  animation: wb-flash-remove 1.2s ease-out;
}

@keyframes wb-flash-add {
  0% { box-shadow: 0 0 0 2px var(--wb-green, #10b981); transform: scale(1.12); }
  100% { box-shadow: 0 0 0 0 transparent; transform: scale(1); }
}

@keyframes wb-flash-remove {
  0% { box-shadow: 0 0 0 2px var(--wb-rose, #f43f5e); opacity: 0.9; }
  100% { box-shadow: 0 0 0 0 transparent; }
}

/* 视图标识：让沙盘与仅命中一眼能区分 */
.wb-panel-caption {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 0 0 5px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  color: var(--color-secondary);
}

/* 标识用短竖条而不是圆点，和整体的线框语言一致 */
.wb-panel-caption__dot {
  width: 3px;
  height: 10px;
  background: color-mix(in srgb, var(--color-base-content) 38%, transparent);
}

.wb-panel-caption__dot.is-matched {
  background: var(--wb-accent, var(--color-primary));
  box-shadow: 0 0 6px var(--wb-glow-edge, transparent);
}

/* 仅命中：只列命中号码，用圆球和沙盘的方块网格拉开区别 */
.wb-matched {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px 4px;
  justify-items: center;
  align-items: center;
  padding: 2px 0;
}

.wb-hit-ball {
  width: 100%;
  max-width: 36px;
  aspect-ratio: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: transform 0.1s ease;
}

.wb-hit-ball:active {
  transform: scale(0.91);
}

.wb-hit-ball__num {
  line-height: 1;
}

.wb-hit-ball__attr {
  font-size: 7.5px;
  font-weight: 500;
  line-height: 1;
  opacity: 0.72;
}

.wb-wave-red {
  background: radial-gradient(
    circle at 32% 26%,
    color-mix(in srgb, var(--wb-rose, #f43f5e) 22%, var(--color-base-100)),
    var(--color-base-100)
  );
  border-color: color-mix(in srgb, var(--wb-rose, #f43f5e) 92%, transparent);
  color: var(--wb-rose-text, #ffe4e6);
}

.wb-wave-blue {
  background: radial-gradient(
    circle at 32% 26%,
    color-mix(in srgb, var(--wb-blue, #3b82f6) 22%, var(--color-base-100)),
    var(--color-base-100)
  );
  border-color: color-mix(in srgb, var(--wb-blue, #3b82f6) 92%, transparent);
  color: var(--wb-blue-text, #dbeafe);
}

.wb-wave-green {
  background: radial-gradient(
    circle at 32% 26%,
    color-mix(in srgb, var(--wb-green, #10b981) 22%, var(--color-base-100)),
    var(--color-base-100)
  );
  border-color: color-mix(in srgb, var(--wb-green, #10b981) 92%, transparent);
  color: var(--wb-green-text, #d1fae5);
}

.wb-is-lock {
  border-color: var(--wb-gold, #f59e0b) !important;
  box-shadow: 0 0 10px color-mix(in srgb, var(--wb-gold, #f59e0b) var(--wb-glow, 0%), transparent);
}

.wb-result-empty {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 150px;
  text-align: center;
}

.wb-result-empty__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-secondary);
}

.wb-result-empty__hint {
  font-size: 11px;
  color: var(--color-secondary);
  opacity: 0.7;
}

/* ── 分布视图 ── */
.wb-dist {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.wb-dist-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 2px;
}

.wb-dist-toolbar__info {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--color-secondary);
}

.wb-dist-toolbar__btn {
  height: 20px;
  padding: 0 9px;
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-secondary);
  font-family: inherit;
  font-size: 10px;
  font-weight: 600;
  cursor: pointer;
}

.wb-dist-group {
  border: 1px solid var(--wb-line, var(--color-base-300));
  border-radius: var(--wb-r-md, 6px);
  background: var(--wb-panel-2, var(--color-base-200));
  padding: 4px 8px 6px;
}

.wb-dist-group__head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 22px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.wb-dist-group__title {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--color-secondary);
}

/* 收起时的数量摘要：只留「标签 数量」，一眼看出分布 */
.wb-dist-group__summary {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 1px 7px;
  font-size: 9.5px;
  font-weight: 600;
  color: var(--color-secondary);
}

.wb-dist-group__summary-item {
  white-space: nowrap;
  opacity: 0.85;
}

.wb-dist-group__summary-more {
  white-space: nowrap;
  opacity: 0.6;
}

.wb-dist-group__chevron {
  flex-shrink: 0;
  margin-left: auto;
  color: var(--color-secondary);
  transition: transform 0.15s ease;
}

.wb-dist-group__chevron.is-collapsed {
  transform: rotate(-90deg);
}

.wb-dist-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 3px;
}

/* 标签 + 数量 + 条形一行，号码另起一行 */
.wb-dist-row {
  display: grid;
  grid-template-columns: 34px 16px 1fr;
  align-items: center;
  column-gap: 5px;
  row-gap: 3px;
}

.wb-dist-row__label {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--color-base-content);
}

.wb-dist-row__count {
  font-size: 10px;
  font-weight: 700;
  color: var(--color-secondary);
}

.wb-dist-row__bar {
  height: 5px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--wb-line, var(--color-base-300));
}

.wb-dist-row__fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width 0.2s ease;
}

.wb-dist-row__fill.is-neutral {
  background: var(--wb-accent, var(--color-primary));
}

/* 分布明细：直接列出该分类下的号码，可点按杀号、长按锁号 */
.wb-dist-row__nums {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.wb-dist-num {
  position: relative;
  min-width: 22px;
  padding: 0 3px;
  border: 1px solid var(--wb-line, color-mix(in srgb, var(--color-base-content) 14%, transparent));
  border-radius: var(--wb-r-sm, 4px);
  background: transparent;
  color: var(--color-base-content);
  font-family: var(--wb-font-num, inherit);
  font-size: 10px;
  font-weight: 600;
  line-height: 15px;
  text-align: center;
  cursor: pointer;
  transition: transform 0.1s ease, border-color 0.15s ease, background-color 0.15s ease;
}

.wb-dist-num:active {
  transform: scale(0.92);
}

/* 两列紧凑网格（生肖）：去掉条形，号码与标签同行 */
.wb-dist-rows.is-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 8px;
}

.wb-dist-rows.is-grid .wb-dist-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.wb-dist-rows.is-grid .wb-dist-row__bar {
  display: none;
}

.wb-dist-rows.is-grid .wb-dist-row__label {
  flex-shrink: 0;
  width: 13px;
}

.wb-dist-rows.is-grid .wb-dist-row__count {
  flex-shrink: 0;
  width: 10px;
}

.wb-dist-rows.is-grid .wb-dist-row__nums {
  flex: 1;
  min-width: 0;
  gap: 2px;
}

.wb-dist-rows.is-grid .wb-dist-num {
  min-width: 20px;
  padding: 0 2px;
  font-size: 9.5px;
  line-height: 14px;
}

.wb-dist-num.is-red {
  border-color: color-mix(in srgb, var(--wb-rose, #f43f5e) 55%, transparent);
  background: color-mix(in srgb, var(--wb-rose, #f43f5e) 10%, transparent);
  color: var(--wb-rose-text, #fda4af);
}

.wb-dist-num.is-blue {
  border-color: color-mix(in srgb, var(--wb-blue, #3b82f6) 55%, transparent);
  background: color-mix(in srgb, var(--wb-blue, #3b82f6) 10%, transparent);
  color: var(--wb-blue-text, #93c5fd);
}

.wb-dist-num.is-green {
  border-color: color-mix(in srgb, var(--wb-green, #10b981) 55%, transparent);
  background: color-mix(in srgb, var(--wb-green, #10b981) 10%, transparent);
  color: var(--wb-green-text, #6ee7b7);
}

.wb-dot-red { background: var(--wb-rose, #f43f5e); }
.wb-dot-blue { background: var(--wb-blue, #3b82f6); }
.wb-dot-green { background: var(--wb-green, #10b981); }

.wb-text-red { color: var(--wb-rose-text, #fda4af); }
.wb-text-blue { color: var(--wb-blue-text, #93c5fd); }
.wb-text-green { color: var(--wb-green-text, #6ee7b7); }

/* ── 手动微调条：任何视图下都可见 ── */
.wb-manual-strip {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--wb-line, var(--color-base-300));
}

.wb-manual-strip__title {
  font-size: 10px;
  font-weight: 600;
  color: var(--color-secondary);
}

.wb-manual-pill {
  height: 20px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: var(--wb-r-sm, 4px);
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}

.wb-manual-pill.is-lock {
  border-color: color-mix(in srgb, var(--wb-gold, #f59e0b) 55%, transparent);
  background: color-mix(in srgb, var(--wb-gold, #f59e0b) 10%, transparent);
  color: var(--wb-gold-text, #fcd34d);
}

.wb-manual-pill.is-kill {
  border: 1px dashed color-mix(in srgb, var(--color-base-content) 30%, transparent);
  background: transparent;
  color: var(--color-secondary);
  text-decoration: line-through;
}

/* ── 落选原因提示条 ── */
.wb-reason-bar {
  margin: 4px 2px 0;
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--color-secondary);
}

/* 号码统一等宽：数字列在网格里天然对齐 */
.u-tabular {
  font-family: var(--wb-font-num, inherit);
}
</style>
