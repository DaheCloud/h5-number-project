<script setup lang="ts">
defineOptions({ name: 'FilterCenterPage' })
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HeadTailFilter from './components/HeadTailFilter.vue'
import ZodiacFilter from './components/ZodiacFilter.vue'
import ConditionFilter from './components/ConditionFilter.vue'

type FilterTab = 'head-tail' | 'zodiac' | 'condition'

const route = useRoute()
const router = useRouter()

const tabs: { name: FilterTab; label: string }[] = [
  { name: 'head-tail', label: '头尾筛选' },
  { name: 'zodiac', label: '生肖筛选' },
  { name: 'condition', label: '条件筛选' },
]

function tabFromQuery(value: unknown): FilterTab {
  return value === 'zodiac' || value === 'condition' ? value : 'head-tail'
}

const activeTab = ref<FilterTab>(tabFromQuery(route.query.tab))

const headTailRef = ref<InstanceType<typeof HeadTailFilter> | null>(null)
const zodiacRef = ref<InstanceType<typeof ZodiacFilter> | null>(null)
const conditionRef = ref<InstanceType<typeof ConditionFilter> | null>(null)

// 首页入口通过 /zodiac-filter、/head-tail-filter 重定向进来时，同步 Tab
watch(
  () => route.query.tab,
  (tab) => {
    const next = tabFromQuery(tab)
    if (next !== activeTab.value) activeTab.value = next
  }
)

watch(activeTab, (newVal) => {
  if (route.query.tab === newVal) return
  router.replace({ query: { ...route.query, tab: newVal } })
})

function onRefresh() {
  if (activeTab.value === 'head-tail') headTailRef.value?.refresh?.()
  else if (activeTab.value === 'condition') conditionRef.value?.refresh?.()
  else zodiacRef.value?.refresh?.()
}
</script>

<template>
  <div class="flex flex-col min-h-full" style="background-color: var(--page-bg)">
    <!-- Navbar -->
    <div class="sticky top-0 z-50 bg-base-100 border-b border-base-300 shadow-sm flex items-center justify-between pl-4 pr-14 h-12">
      <h1 class="text-base font-bold text-base-content">筛选中心</h1>
      <button type="button" class="btn btn-text btn-circle btn-sm" @click="onRefresh" aria-label="刷新">
        <span class="icon-[tabler--reload] size-4.5"></span>
      </button>
    </div>

    <!-- Custom Tabs -->
    <div class="sticky top-12 z-40 bg-base-100 border-b border-base-300 px-2">
      <div class="flex gap-1 py-2">
        <button
          v-for="tab in tabs" :key="tab.name"
          type="button"
          class="flex-1 py-2 text-sm font-medium rounded-lg transition-colors"
          :class="activeTab === tab.name ? 'bg-primary text-primary-content' : 'text-secondary hover:bg-base-200'"
          @click="activeTab = tab.name"
        >{{ tab.label }}</button>
      </div>
    </div>

    <!-- Content -->
    <div class="flex-1">
      <KeepAlive>
        <HeadTailFilter v-if="activeTab === 'head-tail'" ref="headTailRef" />
        <ZodiacFilter v-else-if="activeTab === 'zodiac'" ref="zodiacRef" />
        <ConditionFilter v-else-if="activeTab === 'condition'" ref="conditionRef" />
      </KeepAlive>
    </div>
  </div>
</template>
