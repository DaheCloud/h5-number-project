<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { ConditionState, FilterDimension, HintColor } from '../useFilterWorkbench'

const props = withDefaults(defineProps<{
  label: string
  sub?: string
  state?: ConditionState
  hint?: HintColor
  size?: 'sm' | 'md' | 'lg'
  dim: FilterDimension
  value: string
}>(), {
  state: null,
  size: 'md',
})

const emit = defineEmits<{
  toggle: [dim: FilterDimension, value: string]
  exclude: [dim: FilterDimension, value: string]
}>()

let timer: ReturnType<typeof setTimeout> | null = null
let suppressClick = false
/** 长按进度 0-1，用于给出可见的"即将反过滤"反馈 */
const pressProgress = ref(0)
let progressTimer: ReturnType<typeof setInterval> | null = null

const LONG_PRESS_MS = 380

function clearTimer() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (progressTimer) {
    clearInterval(progressTimer)
    progressTimer = null
  }
  pressProgress.value = 0
}

function onTouchStart() {
  suppressClick = false
  clearTimer()
  const startedAt = Date.now()
  progressTimer = setInterval(() => {
    pressProgress.value = Math.min(1, (Date.now() - startedAt) / LONG_PRESS_MS)
  }, 30)
  timer = setTimeout(() => {
    suppressClick = true
    pressProgress.value = 0
    if (progressTimer) {
      clearInterval(progressTimer)
      progressTimer = null
    }
    emit('exclude', props.dim, props.value)
  }, LONG_PRESS_MS)
}

function onClick() {
  if (suppressClick) {
    suppressClick = false
    return
  }
  emit('toggle', props.dim, props.value)
}

function onContextMenu() {
  clearTimer()
  if (suppressClick) return
  emit('exclude', props.dim, props.value)
}

onBeforeUnmount(clearTimer)
</script>

<template>
  <button
    type="button"
    class="wb-filter-btn"
    :class="[
      `wb-size-${size}`,
      state ? `wb-is-${state}` : '',
      hint ? `wb-hint-${hint}` : '',
      pressProgress > 0 ? 'is-pressing' : '',
    ]"
    :style="pressProgress > 0 ? { '--wb-press': pressProgress } : undefined"
    :aria-pressed="state === 'include'"
    @click="onClick"
    @contextmenu.prevent="onContextMenu"
    @touchstart.passive="onTouchStart"
    @touchend="clearTimer"
    @touchmove.passive="clearTimer"
    @touchcancel="clearTimer"
    @mousedown="onTouchStart"
    @mouseup="clearTimer"
    @mouseleave="clearTimer"
  >
    <span class="wb-filter-btn__label">{{ label }}</span>
    <span v-if="sub" class="wb-filter-btn__sub">{{ sub }}</span>
    <span class="wb-filter-btn__press" aria-hidden="true"></span>
  </button>
</template>

<style scoped>
.wb-filter-btn {
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0 2px;
  border-radius: var(--wb-r-md, 6px);
  border: 1px solid var(--wb-line, var(--color-base-300));
  background: var(--wb-panel-2, var(--color-base-200));
  color: var(--color-base-content);
  font-weight: 500;
  line-height: 1.1;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.1s ease, background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.wb-filter-btn:active {
  transform: scale(0.94);
}

/* 条件按钮统一尺寸：不再区分 sm/md/lg，四列与六列行高一致 */
.wb-size-sm,
.wb-size-md,
.wb-size-lg {
  height: 34px;
  font-size: 12px;
}

.wb-filter-btn__label {
  white-space: nowrap;
}

.wb-filter-btn__sub {
  font-size: 9.5px;
  font-weight: 500;
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 长按进度：底部逐渐填充的玫瑰色条，提示"继续按住将反过滤" */
.wb-filter-btn__press {
  position: absolute;
  left: 0;
  bottom: 0;
  height: 2px;
  width: 100%;
  border-radius: 0 0 4px 4px;
  background: var(--wb-rose, #f43f5e);
  transform-origin: left center;
  transform: scaleX(var(--wb-press, 0));
  pointer-events: none;
}

.wb-filter-btn.is-pressing {
  border-color: color-mix(in srgb, var(--wb-rose, #f43f5e) 55%, transparent);
}

/* 未选中时保留波色提示：只给描边，不给底色 */
.wb-hint-red {
  border-color: color-mix(in srgb, var(--wb-rose, #f43f5e) 32%, transparent);
  color: var(--wb-rose-text, #fda4af);
}
.wb-hint-green {
  border-color: color-mix(in srgb, var(--wb-green, #10b981) 32%, transparent);
  color: var(--wb-green-text, #6ee7b7);
}
.wb-hint-blue {
  border-color: color-mix(in srgb, var(--wb-blue, #3b82f6) 32%, transparent);
  color: var(--wb-blue-text, #93c5fd);
}

/*
 * 正选：强调描边 + 内发光，不做实底填充。
 * 内发光强度跟随主题的 --wb-glow，浅色主题下自动退化为纯描边。
 */
.wb-is-include {
  background: color-mix(in srgb, var(--wb-accent, var(--color-primary)) 12%, transparent);
  border-color: var(--wb-accent, var(--color-primary));
  color: var(--wb-accent, var(--color-primary));
  font-weight: 600;
  box-shadow: inset 0 0 10px -3px var(--wb-glow-edge, transparent);
}

/* 正选：波色按钮用波色描边与内发光 */
.wb-is-include.wb-hint-red {
  background: color-mix(in srgb, var(--wb-rose, #f43f5e) 12%, transparent);
  border-color: var(--wb-rose, #f43f5e);
  color: var(--wb-rose-text, #ffe4e6);
  box-shadow: inset 0 0 10px -3px color-mix(in srgb, var(--wb-rose, #f43f5e) var(--wb-glow, 0%), transparent);
}
.wb-is-include.wb-hint-green {
  background: color-mix(in srgb, var(--wb-green, #10b981) 12%, transparent);
  border-color: var(--wb-green, #10b981);
  color: var(--wb-green-text, #d1fae5);
  box-shadow: inset 0 0 10px -3px color-mix(in srgb, var(--wb-green, #10b981) var(--wb-glow, 0%), transparent);
}
.wb-is-include.wb-hint-blue {
  background: color-mix(in srgb, var(--wb-blue, #3b82f6) 12%, transparent);
  border-color: var(--wb-blue, #3b82f6);
  color: var(--wb-blue-text, #dbeafe);
  box-shadow: inset 0 0 10px -3px color-mix(in srgb, var(--wb-blue, #3b82f6) var(--wb-glow, 0%), transparent);
}

/* 反过滤：玫瑰红 + 删除线 + 右上角 − 角标 */
.wb-is-exclude {
  background: color-mix(in srgb, var(--wb-rose, #f43f5e) 12%, transparent) !important;
  border-color: var(--wb-rose, #f43f5e) !important;
  color: var(--wb-rose-text, #fda4af) !important;
  font-weight: 600;
}

.wb-is-exclude .wb-filter-btn__label {
  text-decoration: line-through;
  text-decoration-thickness: 1.5px;
}

.wb-is-exclude::after {
  content: "−";
  position: absolute;
  top: -4px;
  right: -4px;
  z-index: 1;
  width: 14px;
  height: 14px;
  border-radius: var(--wb-r-sm, 4px);
  background: var(--wb-rose, #f43f5e);
  color: #fff;
  font-size: 11px;
  font-weight: 800;
  line-height: 13px;
  text-align: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}
</style>
