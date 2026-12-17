import { computed, getCurrentScope, onScopeDispose, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { lotteryDataService, type LotteryNumber } from '@/services/lotteryData'
import { matchesFilter } from '@/utils/numberMatcher'
import { toast } from '@/utils/feedback'
import {
  DIMENSIONS,
  SELECTION_LIMIT,
  useWorkbenchStore,
  type ConditionMap,
  type FilterDimension,
  type SelectionGroup,
  type Snapshot,
} from '@/stores/workbench'

export type { FilterDimension, ConditionMap }
export type ActionMode = 'include' | 'exclude'
export type ViewMode = 'sandbox' | 'matched' | 'dist'
export type TabKey = 'basic' | 'zodiac' | 'ht' | 'sum' | 'gs'
export type ConditionState = 'include' | 'exclude' | null
export type HintColor = 'red' | 'green' | 'blue'
export type OutputSeparator = string

export interface FilterOption {
  dim: FilterDimension
  val: string
  label: string
  hint?: HintColor
  sub?: string
}

export interface FilterGroup {
  title: string
  cols: number
  size: 'sm' | 'md' | 'lg'
  options: FilterOption[]
}

export interface FilterTab {
  key: TabKey
  label: string
  dims: FilterDimension[]
}

export interface ActiveChip {
  key: string
  label: string
  kind: 'include' | 'exclude' | 'kill' | 'lock' | 'pool'
  dim?: FilterDimension
  value?: string
  id?: number
  /** 移除该条件后命中数的变化量（正数表示会多出多少码） */
  impact: number
}

export interface ChipGroup {
  dim: FilterDimension | 'manual' | 'pool'
  title: string
  chips: ActiveChip[]
}

export interface MissReason {
  kind: 'kill' | 'pool' | 'include' | 'exclude'
  dim?: FilterDimension
  dimLabel?: string
  values?: string[]
}

export interface WorkbenchNumber extends LotteryNumber {
  label: string
  parity: '单' | '双'
  size: '大' | '小'
  waveLabel: string
  halfWave: string
  combo: string
  headLabel: string
  tailLabel: string
  tailSize: '尾大' | '尾小'
  sumParityLabel: '合单' | '合双'
  sumSizeLabel: '合大' | '合小'
  exactSumLabel: string
  sumValue: number
}

/** 分布明细里列出的号码，hint 跟随号码自身波色 */
export interface DistributionNumber {
  id: number
  label: string
  hint: HintColor
}

/** rows：标签 + 条形 + 号码分行；grid：两列紧凑网格（生肖） */
export type DistributionLayout = 'rows' | 'grid'

export interface DistributionItem {
  key: string
  label: string
  count: number
  /** 条形宽度（按组内最大数量归一化，0~100） */
  pct: number
  hint?: HintColor
  /** 该分类下的命中号码，用于在分布视图里直接列出号码 */
  numbers: DistributionNumber[]
}

export interface DistributionGroup {
  key: string
  title: string
  items: DistributionItem[]
  layout: DistributionLayout
  /** 号码胶囊是否按波色着色：仅波色、半波这类与颜色相关的分类 */
  colorize: boolean
}

export const DIM_LABELS: Record<FilterDimension, string> = {
  parity: '单双',
  size: '大小',
  wave: '波色',
  halfWave: '半波',
  element: '五行',
  combo: '大小单双',
  zodiac: '生肖',
  zodiacLink: '生肖属性',
  head: '头数',
  tail: '尾数',
  tailSize: '尾大小',
  sumParity: '合单双',
  sumSize: '合大小',
  exactSum: '合数',
  gate: '门数',
  segment: '段数',
}

const ZODIACS = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪']

export const FILTER_TABS: FilterTab[] = [
  { key: 'basic', label: '基础', dims: ['parity', 'size', 'wave', 'halfWave', 'element', 'combo'] },
  { key: 'zodiac', label: '生肖', dims: ['zodiac', 'zodiacLink'] },
  { key: 'ht', label: '头尾', dims: ['head', 'tail', 'tailSize'] },
  { key: 'sum', label: '合数', dims: ['sumParity', 'sumSize', 'exactSum'] },
  { key: 'gs', label: '门段', dims: ['gate', 'segment'] },
]

function sumDigits(value: number): number {
  return Math.floor(value / 10) + (value % 10)
}

function option(dim: FilterDimension, label: string, hint?: HintColor, sub?: string): FilterOption {
  return { dim, val: label, label, hint, sub }
}

function rangeOptions(dim: FilterDimension, count: number, suffix: string): FilterOption[] {
  return Array.from({ length: count }, (_, index) => option(dim, `${index + 1}${suffix}`))
}

export const CONTROL_GROUPS: Record<TabKey, FilterGroup[]> = {
  basic: [
    {
      title: '单双大小',
      cols: 4,
      size: 'md',
      options: [
        option('parity', '单'),
        option('parity', '双'),
        option('size', '大'),
        option('size', '小'),
      ],
    },
    {
      title: '波色',
      cols: 3,
      size: 'md',
      options: [
        option('wave', '红波', 'red'),
        option('wave', '绿波', 'green'),
        option('wave', '蓝波', 'blue'),
      ],
    },
    {
      title: '半波',
      cols: 6,
      size: 'sm',
      options: [
        option('halfWave', '红单', 'red'),
        option('halfWave', '红双', 'red'),
        option('halfWave', '绿单', 'green'),
        option('halfWave', '绿双', 'green'),
        option('halfWave', '蓝单', 'blue'),
        option('halfWave', '蓝双', 'blue'),
      ],
    },
    {
      title: '五行',
      cols: 5,
      size: 'sm',
      options: ['金', '木', '水', '火', '土'].map(item => option('element', item)),
    },
    {
      title: '大小单双',
      cols: 4,
      size: 'sm',
      options: ['大单', '小单', '大双', '小双'].map(item => option('combo', item)),
    },
  ],
  zodiac: [
    {
      title: '十二生肖',
      cols: 6,
      size: 'md',
      options: ZODIACS.map(item => option('zodiac', item)),
    },
    {
      title: '属性对立',
      cols: 5,
      size: 'sm',
      options: ['家禽', '野兽', '男肖', '女肖', '阴肖', '阳肖', '肉肖', '菜肖', '草肖'].map(item => option('zodiacLink', item)),
    },
    {
      title: '方位',
      cols: 6,
      size: 'sm',
      options: ['天肖', '地肖', '前肖', '后肖', '左肖', '右肖'].map(item => option('zodiacLink', item)),
    },
    {
      title: '四季',
      cols: 4,
      size: 'sm',
      options: ['春', '夏', '秋', '冬'].map(item => option('zodiacLink', item)),
    },
    {
      title: '风雨雷电',
      cols: 4,
      size: 'sm',
      options: ['风', '雨', '雷', '电'].map(item => option('zodiacLink', item)),
    },
    {
      title: '琴棋书画',
      cols: 4,
      size: 'sm',
      options: ['琴', '棋', '书', '画'].map(item => option('zodiacLink', item)),
    },
  ],
  ht: [
    {
      title: '头数',
      cols: 5,
      size: 'md',
      options: [0, 1, 2, 3, 4].map(head => option('head', `${head}头`)),
    },
    {
      title: '尾数',
      cols: 5,
      size: 'md',
      options: Array.from({ length: 10 }, (_, tail) => option('tail', `${tail}尾`)),
    },
    {
      title: '尾大小',
      cols: 2,
      size: 'md',
      options: [
        option('tailSize', '尾大', undefined, '5尾-9尾'),
        option('tailSize', '尾小', undefined, '0尾-4尾'),
      ],
    },
  ],
  sum: [
    {
      title: '合数属性',
      cols: 4,
      size: 'md',
      options: [
        option('sumParity', '合单'),
        option('sumParity', '合双'),
        option('sumSize', '合大'),
        option('sumSize', '合小'),
      ],
    },
    {
      title: '精确合数（十位 + 个位）',
      cols: 5,
      size: 'sm',
      options: rangeOptions('exactSum', 13, '合'),
    },
  ],
  gs: [
    {
      title: '门数',
      cols: 5,
      size: 'md',
      options: [
        option('gate', '1门', undefined, '01-09'),
        option('gate', '2门', undefined, '10-18'),
        option('gate', '3门', undefined, '19-27'),
        option('gate', '4门', undefined, '28-37'),
        option('gate', '5门', undefined, '38-49'),
      ],
    },
    {
      title: '段数',
      cols: 4,
      size: 'md',
      options: [
        option('segment', '1段', undefined, '01-07'),
        option('segment', '2段', undefined, '08-14'),
        option('segment', '3段', undefined, '15-21'),
        option('segment', '4段', undefined, '22-28'),
        option('segment', '5段', undefined, '29-35'),
        option('segment', '6段', undefined, '36-42'),
        option('segment', '7段', undefined, '43-49'),
      ],
    },
  ],
}

/** 高频组合：一次点击建立一组常用条件 */
export interface QuickCombo {
  key: string
  label: string
  desc: string
  include: Partial<ConditionMap>
  exclude?: Partial<ConditionMap>
}

export const QUICK_COMBOS: QuickCombo[] = [
  { key: 'red-odd', label: '红波单', desc: '红波 + 单', include: { wave: ['红波'], parity: ['单'] } },
  { key: 'big-odd', label: '大单', desc: '大 + 单', include: { size: ['大'], parity: ['单'] } },
  { key: 'small-even', label: '小双', desc: '小 + 双', include: { size: ['小'], parity: ['双'] } },
  { key: 'sum-big', label: '合大', desc: '合数 ≥ 7', include: { sumSize: ['合大'] } },
  { key: 'no-green', label: '排除绿波', desc: '反过滤绿波', include: {}, exclude: { wave: ['绿波'] } },
  { key: 'tail-small', label: '尾小', desc: '0-4 尾', include: { tailSize: ['尾小'] } },
]

interface MatchContext {
  include: ConditionMap
  exclude: ConditionMap
  manualKill: number[]
  manualLock: number[]
  pool: number[] | null
}

interface MatchResult {
  matched: boolean
  reasons: MissReason[]
}

/** 单个号码在给定条件下的命中判定与落选原因 */
function evaluateNumber(number: WorkbenchNumber, ctx: MatchContext): MatchResult {
  if (ctx.manualLock.includes(number.id)) return { matched: true, reasons: [] }

  const reasons: MissReason[] = []

  if (ctx.manualKill.includes(number.id)) {
    reasons.push({ kind: 'kill' })
  }

  if (ctx.pool && !ctx.pool.includes(number.id)) {
    reasons.push({ kind: 'pool' })
  }

  for (const dim of DIMENSIONS) {
    const values = ctx.include[dim]
    if (values.length > 0 && !values.some(value => matchesFilter(number, value))) {
      reasons.push({ kind: 'include', dim, dimLabel: DIM_LABELS[dim], values: [...values] })
    }
  }

  for (const dim of DIMENSIONS) {
    const values = ctx.exclude[dim]
    if (values.length === 0) continue
    const hit = values.filter(value => matchesFilter(number, value))
    if (hit.length > 0) {
      reasons.push({ kind: 'exclude', dim, dimLabel: DIM_LABELS[dim], values: hit })
    }
  }

  return { matched: reasons.length === 0, reasons }
}

function cloneMapWithout(source: ConditionMap, dim: FilterDimension, value: string): ConditionMap {
  const map = {} as ConditionMap
  for (const key of DIMENSIONS) {
    map[key] = key === dim ? source[key].filter(item => item !== value) : [...source[key]]
  }
  return map
}

export function useFilterWorkbench() {
  const store = useWorkbenchStore()
  store.restore()

  // Pinia setup store 会自动解包 ref：reactive 对象直接取用，ref 状态用 storeToRefs 保持响应式
  const { manualKill, manualLock, pool, schemes, history, future, selectionGroups, selectionGroupLabels, groupHitNumbers, comboStats } = storeToRefs(store)

  const numbers: WorkbenchNumber[] = lotteryDataService.getAllNumbers().map(number => {
    const parity = number.oddAndEven === 'odd' ? '单' : '双'
    const size = number.id >= 25 ? '大' : '小'
    const sumValue = sumDigits(number.id)
    return {
      ...number,
      label: String(number.id).padStart(2, '0'),
      parity,
      size,
      waveLabel: `${number.wave.label}波`,
      halfWave: `${number.wave.label}${parity}`,
      combo: `${size}${parity}`,
      headLabel: `${number.head}头`,
      tailLabel: `${number.tail}尾`,
      tailSize: number.tail >= 5 ? '尾大' : '尾小',
      sumParityLabel: number.sumOddAndEven === 'odd' ? '合单' : '合双',
      sumSizeLabel: sumValue >= 7 ? '合大' : '合小',
      exactSumLabel: `${sumValue}合`,
      sumValue,
    }
  })

  const include = store.include
  const exclude = store.exclude

  const viewMode = ref<ViewMode>('sandbox')
  const stageCollapsed = ref(false)
  const activeTab = ref<TabKey>('basic')
  const actionMode = ref<ActionMode>('include')
  /** 沙盘是否叠加显示生肖/五行：默认开启 */
  const showAttr = ref(true)

  const context = computed<MatchContext>(() => ({
    include,
    exclude,
    manualKill: manualKill.value,
    manualLock: manualLock.value,
    pool: pool.value,
  }))

  const evaluations = computed(() => {
    const ctx = context.value
    const map = new Map<number, MatchResult>()
    for (const number of numbers) map.set(number.id, evaluateNumber(number, ctx))
    return map
  })

  const matchedNumbers = computed(() => numbers.filter(number => evaluations.value.get(number.id)?.matched))
  const matchedIds = computed(() => new Set(matchedNumbers.value.map(number => number.id)))

  /** 落选原因（按号码） */
  const missReasons = computed(() => {
    const map = new Map<number, MissReason[]>()
    for (const number of numbers) {
      const result = evaluations.value.get(number.id)
      if (result && !result.matched) map.set(number.id, result.reasons)
    }
    return map
  })

  const usedCount = computed(() => DIMENSIONS.reduce(
    (total, dim) => total + include[dim].length + exclude[dim].length,
    0,
  ))

  const undoDisabled = computed(() => history.value.length === 0)
  const redoDisabled = computed(() => future.value.length === 0)

  const waveStats = computed(() => {
    const total = matchedNumbers.value.length
    const count = (key: string) => matchedNumbers.value.filter(number => number.wave.key === key).length
    const red = count('red')
    const blue = count('blue')
    const green = count('green')
    const percent = (value: number) => total > 0 ? Math.round((value / total) * 100) : 0
    return {
      total,
      red,
      blue,
      green,
      redPct: percent(red),
      bluePct: percent(blue),
      greenPct: percent(green),
    }
  })

  const tabCounts = computed(() => {
    const result = {} as Record<TabKey, { include: number; exclude: number }>
    for (const tab of FILTER_TABS) {
      result[tab.key] = {
        include: tab.dims.reduce((total, dim) => total + include[dim].length, 0),
        exclude: tab.dims.reduce((total, dim) => total + exclude[dim].length, 0),
      }
    }
    return result
  })

  /** 计算移除某条条件后的命中数 */
  function countWithout(dim: FilterDimension, value: string, mode: 'include' | 'exclude'): number {
    const ctx = context.value
    const next: MatchContext = {
      ...ctx,
      include: mode === 'include' ? cloneMapWithout(ctx.include, dim, value) : ctx.include,
      exclude: mode === 'exclude' ? cloneMapWithout(ctx.exclude, dim, value) : ctx.exclude,
    }
    let count = 0
    for (const number of numbers) {
      if (evaluateNumber(number, next).matched) count += 1
    }
    return count
  }

  const baseCount = computed(() => matchedNumbers.value.length)

  /** 条件标签：按维度归组，并附带每条条件的影响量 */
  const chipGroups = computed<ChipGroup[]>(() => {
    const groups: ChipGroup[] = []
    const total = baseCount.value

    for (const dim of DIMENSIONS) {
      const chips: ActiveChip[] = []
      for (const value of include[dim]) {
        chips.push({
          key: `inc-${dim}-${value}`,
          label: `+${value}`,
          kind: 'include',
          dim,
          value,
          impact: countWithout(dim, value, 'include') - total,
        })
      }
      for (const value of exclude[dim]) {
        chips.push({
          key: `exc-${dim}-${value}`,
          label: `−${value}`,
          kind: 'exclude',
          dim,
          value,
          impact: countWithout(dim, value, 'exclude') - total,
        })
      }
      if (chips.length > 0) groups.push({ dim, title: DIM_LABELS[dim], chips })
    }

    if (pool.value) {
      groups.push({
        dim: 'pool',
        title: '号码池',
        chips: [{
          key: 'pool',
          label: `池内 ${pool.value.length} 码`,
          kind: 'pool',
          impact: numbers.length - total,
        }],
      })
    }

    const manualChips: ActiveChip[] = []
    for (const id of manualLock.value) {
      manualChips.push({
        key: `lock-${id}`,
        label: `★ ${String(id).padStart(2, '0')}`,
        kind: 'lock',
        id,
        impact: 0,
      })
    }
    for (const id of manualKill.value) {
      manualChips.push({
        key: `kill-${id}`,
        label: `× ${String(id).padStart(2, '0')}`,
        kind: 'kill',
        id,
        impact: 0,
      })
    }
    if (manualChips.length > 0) {
      groups.push({ dim: 'manual', title: '手动微调', chips: manualChips })
    }

    return groups
  })

  const activeChips = computed(() => chipGroups.value.flatMap(group => group.chips))

  /** 零结果时定位冲突：移除后能恢复命中的条件 */
  const conflicts = computed(() => {
    if (baseCount.value > 0) return []
    return activeChips.value
      .filter(chip => chip.impact > 0)
      .sort((a, b) => b.impact - a.impact)
      .slice(0, 4)
  })

  const activeGroups = computed(() => CONTROL_GROUPS[activeTab.value])

  // ── 变化追踪：标出本次操作新增 / 移出的号码 ──

  const changeSeq = ref(0)
  const addedIds = ref<Set<number>>(new Set())
  const removedIds = ref<Set<number>>(new Set())
  let changeTimer: ReturnType<typeof setTimeout> | null = null
  let lastIds: Set<number> | null = null

  watch(matchedIds, (next) => {
    if (lastIds) {
      const added = new Set<number>()
      const removed = new Set<number>()
      for (const id of next) if (!lastIds.has(id)) added.add(id)
      for (const id of lastIds) if (!next.has(id)) removed.add(id)
      if (added.size > 0 || removed.size > 0) {
        addedIds.value = added
        removedIds.value = removed
        changeSeq.value += 1
        if (changeTimer) clearTimeout(changeTimer)
        changeTimer = setTimeout(() => {
          addedIds.value = new Set()
          removedIds.value = new Set()
        }, 1400)
      }
    }
    lastIds = new Set(next)
  })

  // 仅在有响应式作用域（即组件内调用）时注册清理，避免组件外调用产生警告
  if (getCurrentScope()) {
    onScopeDispose(() => {
      if (changeTimer) clearTimeout(changeTimer)
    })
  }

  // ── 分布统计 ──

  function buildDistribution(
    title: string,
    key: string,
    order: string[],
    pick: (number: WorkbenchNumber) => string,
    hintOf?: (label: string) => HintColor | undefined,
    options: { layout?: DistributionLayout; colorize?: boolean } = {},
  ): DistributionGroup {
    const counts = new Map<string, number>()
    const buckets = new Map<string, DistributionNumber[]>()
    for (const label of order) {
      counts.set(label, 0)
      buckets.set(label, [])
    }
    for (const number of matchedNumbers.value) {
      const label = pick(number)
      counts.set(label, (counts.get(label) ?? 0) + 1)
      buckets.get(label)?.push({ id: number.id, label: number.label, hint: number.wave.key })
    }
    // 条形按组内最大数量归一化：用总数做分母时每条都只有几个百分点，看不出组内差异
    const maxCount = Math.max(0, ...order.map(label => counts.get(label) ?? 0))
    const items: DistributionItem[] = order.map((label) => {
      const count = counts.get(label) ?? 0
      return {
        key: label,
        label,
        count,
        pct: maxCount > 0 ? Math.round((count / maxCount) * 100) : 0,
        hint: hintOf?.(label),
        numbers: buckets.get(label) ?? [],
      }
    })
    return { key, title, items, layout: options.layout ?? 'rows', colorize: options.colorize ?? false }
  }

  const waveHint = (label: string): HintColor => {
    if (label.startsWith('红')) return 'red'
    if (label.startsWith('绿')) return 'green'
    return 'blue'
  }

  const distributions = computed<DistributionGroup[]>(() => [
    // 生肖放在最前并用两列紧凑网格：每个肖恒为 4~5 码，进度条没有信息量
    buildDistribution('生肖', 'zodiac', ZODIACS, number => number.zodiac.label, undefined, { layout: 'grid', colorize: true }),
    buildDistribution('波色', 'wave', ['红波', '绿波', '蓝波'], number => number.waveLabel, waveHint, { colorize: true }),
    buildDistribution('单双', 'parity', ['单', '双'], number => number.parity),
    buildDistribution('大小', 'size', ['大', '小'], number => number.size),
    buildDistribution('大小单双', 'combo', ['大单', '小单', '大双', '小双'], number => number.combo),
    buildDistribution('半波', 'halfWave', ['红单', '红双', '绿单', '绿双', '蓝单', '蓝双'], number => number.halfWave, waveHint, { colorize: true }),
    buildDistribution('五行', 'element', ['金', '木', '水', '火', '土'], number => number.wuxing.label),
    buildDistribution('头数', 'head', ['0头', '1头', '2头', '3头', '4头'], number => number.headLabel),
    buildDistribution('尾数', 'tail', ['0尾', '1尾', '2尾', '3尾', '4尾', '5尾', '6尾', '7尾', '8尾', '9尾'], number => number.tailLabel),
    buildDistribution('尾大小', 'tailSize', ['尾大', '尾小'], number => number.tailSize),
    // 合单双与合大小是两个独立维度，拆开后各自的统计才正确
    buildDistribution('合单双', 'sumParity', ['合单', '合双'], number => number.sumParityLabel),
    buildDistribution('合大小', 'sumSize', ['合大', '合小'], number => number.sumSizeLabel),
    buildDistribution('精确合数', 'exactSum', Array.from({ length: 13 }, (_, index) => `${index + 1}合`), number => number.exactSumLabel),
    buildDistribution('门数', 'gate', ['1门', '2门', '3门', '4门', '5门'], number => number.men),
    buildDistribution('段数', 'segment', ['1段', '2段', '3段', '4段', '5段', '6段', '7段'], number => number.duan),
  ])

  // ── 操作 ──

  function stateOf(dim: FilterDimension, value: string): ConditionState {
    if (include[dim].includes(value)) return 'include'
    if (exclude[dim].includes(value)) return 'exclude'
    return null
  }

  function toggleCondition(dim: FilterDimension, value: string, mode: ActionMode = actionMode.value) {
    const active = store.toggleCondition(dim, value, mode)
    if (mode === 'exclude') {
      toast(active ? `已反过滤：−${value}` : `已取消反过滤：${value}`)
    }
  }

  function toggleExclude(dim: FilterDimension, value: string) {
    toggleCondition(dim, value, 'exclude')
  }

  function setManual(id: number, state: 'kill' | 'lock') {
    const label = String(id).padStart(2, '0')
    const wasKill = manualKill.value.includes(id)
    const wasLock = manualLock.value.includes(id)
    store.setManual(id, state)

    if (state === 'kill') {
      toast(wasKill ? `已取消杀号：${label}` : `手动杀号：${label}`)
      return
    }
    toast(wasLock ? `已取消锁号：${label}` : `手动锁号：★${label}`)
  }

  /** 兼容旧调用：点击沙盘号码在杀号与取消之间切换 */
  function cycleManual(id: number) {
    setManual(id, 'kill')
  }

  function removeChip(chip: ActiveChip) {
    if (chip.kind === 'kill' || chip.kind === 'lock') {
      if (typeof chip.id === 'number') store.clearManualOne(chip.id)
      return
    }
    if (chip.kind === 'pool') {
      store.setPool(null)
      toast('已取消号码池')
      return
    }
    if (!chip.dim || !chip.value) return
    store.removeCondition(chip.dim, chip.value, chip.kind === 'include' ? 'include' : 'exclude')
  }

  async function clearAll() {
    if (store.isEmpty()) {
      toast('当前没有可清空的条件')
      return
    }
    store.clearAll()
    toast('已清空全部条件，可撤销')
  }

  function undo() {
    if (store.undo()) toast('已撤销')
  }

  function redo() {
    if (store.redo()) toast('已重做')
  }

  function applyQuickCombo(combo: QuickCombo) {
    store.importPayload({ include: combo.include, exclude: combo.exclude }, 'merge')
    store.bumpCombo(combo.key)
    toast(`已套用：${combo.desc}`)
  }

  /** 常用组合最多显示 6 个，超出部分按排序结果截断 */
  const QUICK_COMBO_LIMIT = 6

  /** 常用组合按「用得多 → 最近用过 → 原始顺序」动态排序，最多展示 QUICK_COMBO_LIMIT 个 */
  const quickCombos = computed(() => {
    const baseOrder = new Map(QUICK_COMBOS.map((combo, index) => [combo.key, index]))
    return [...QUICK_COMBOS].sort((a, b) => {
      const statA = comboStats.value[a.key]
      const statB = comboStats.value[b.key]
      const countA = statA?.count ?? 0
      const countB = statB?.count ?? 0
      if (countA !== countB) return countB - countA
      const lastA = statA?.lastAt ?? 0
      const lastB = statB?.lastAt ?? 0
      if (lastA !== lastB) return lastB - lastA
      return (baseOrder.get(a.key) ?? 0) - (baseOrder.get(b.key) ?? 0)
    }).slice(0, QUICK_COMBO_LIMIT)
  })

  /** 每个组合的使用次数，用于在按钮上显示徽标 */
  const comboUsage = computed(() => {
    const usage: Record<string, number> = {}
    for (const [key, stat] of Object.entries(comboStats.value)) usage[key] = stat.count
    return usage
  })

  function toggleStage() {
    stageCollapsed.value = !stageCollapsed.value
  }

  function expandStage() {
    stageCollapsed.value = false
  }

  function saveScheme(name: string) {
    const scheme = store.saveScheme(name)
    toast(`已保存方案「${scheme.name}」`, 'success')
    return scheme
  }

  function loadScheme(id: string) {
    if (store.loadScheme(id)) toast('已载入方案', 'success')
  }

  function deleteScheme(id: string) {
    store.deleteScheme(id)
    toast('已删除方案')
  }

  function importPool(ids: number[]) {
    if (ids.length === 0) {
      toast('请先选择号码')
      return
    }
    store.setPool(ids)
    toast(`已带入 ${ids.length} 个号码作为号码池`, 'success')
  }

  // ── 选择记录：把当前命中号码整批加入记录 ──

  function pickIds(ids?: number[]): number[] {
    return ids ?? matchedNumbers.value.map(number => number.id)
  }

  /** 当前生效的筛选条件：随选择记录一起保存，便于回看这批号码是怎么筛出来的 */
  function currentConditionLabels(): string[] {
    const list: string[] = []
    for (const group of chipGroups.value) {
      if (group.dim === 'pool') {
        list.push(`号码池 ${pool.value?.length ?? 0} 码`)
        continue
      }
      for (const chip of group.chips) list.push(`${group.title} ${chip.label}`)
    }
    return list
  }

  function sameIds(a: number[], b: number[]): boolean {
    return a.length === b.length && a.every((id, index) => id === b[index])
  }

  function clockOf(at: number): string {
    return new Date(at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
  }

  /** 加入今天已有的组（没有则新建），保持一天一组 */
  function addSelection(ids?: number[]) {
    const target = pickIds(ids)
    const today = new Date().toDateString()
    const hasTodayGroup = selectionGroups.value.some(group => new Date(group.at).toDateString() === today)
    const willDropOldest = !hasTodayGroup && selectionGroups.value.length >= SELECTION_LIMIT

    const group = store.addSelection(target, 'auto', currentConditionLabels(), store.makeSnapshot())
    if (!group) {
      toast('当前没有可加入的号码')
      return null
    }
    const latest = group.picks[0]
    const label = selectionGroupLabels.value.get(group.id) ?? '当前组'
    toast(`已加入「${label}」：${latest?.ids.length ?? 0} 码`, 'success')

    // 号码与组内已有记录完全一样时提醒，避免无意中存下重复记录
    const twin = latest ? group.picks.find(pick => pick.id !== latest.id && sameIds(pick.ids, latest.ids)) : undefined
    if (twin) toast(`与 ${clockOf(twin.at)} 那条记录的号码完全相同`, 'info')
    if (willDropOldest) toast(`记录已达 ${SELECTION_LIMIT} 组上限，最早的一组已被移除`, 'info')
    return group
  }

  function deleteSelection(groupId: string, pickId: string) {
    store.deleteSelection(groupId, pickId)
    toast('已删除该条选择')
  }

  function deleteSelectionGroup(groupId: string) {
    store.deleteSelectionGroup(groupId)
    toast('已删除整组记录')
  }

  /** 记录当前的记录快照（深拷贝），用于删除 / 清空后的撤销 */
  function cloneSelections(): SelectionGroup[] {
    return JSON.parse(JSON.stringify(selectionGroups.value)) as SelectionGroup[]
  }

  function restoreSelections(groups: SelectionGroup[]) {
    store.restoreSelections(groups)
  }

  /** 把某条记录保存时的条件原样套回工作台 */
  function applyRecordSnapshot(snapshot: Snapshot): boolean {
    return store.loadSnapshot(snapshot)
  }

  function clearSelections() {
    store.clearSelections()
    toast('已清空选择记录')
  }

  /** 修改组的显示名称；传空恢复自动编号 */
  function renameGroup(groupId: string, name: string) {
    store.renameSelectionGroup(groupId, name)
  }

  /** 输出文本：可选择分隔符与是否附带条件说明 */
  function buildOutput(separator: OutputSeparator, withConditions: boolean): string {
    const labels = matchedNumbers.value.map(number => number.label)
    const body = labels.join(separator)
    if (!withConditions) return body

    const lines: string[] = []
    if (pool.value) lines.push(`号码池：${pool.value.length} 码`)
    for (const group of chipGroups.value) {
      if (group.dim === 'manual' || group.dim === 'pool') continue
      lines.push(`${group.title}：${group.chips.map(chip => chip.label).join(' ')}`)
    }
    const manual = chipGroups.value.find(group => group.dim === 'manual')
    if (manual) lines.push(`手动微调：${manual.chips.map(chip => chip.label).join(' ')}`)
    lines.push(`命中 ${labels.length} 码`)
    return `${lines.join('\n')}\n${body}`
  }

  return {
    numbers,
    include,
    exclude,
    manualKill,
    manualLock,
    pool,
    matchedNumbers,
    matchedIds,
    missReasons,
    waveStats,
    usedCount,
    tabCounts,
    activeChips,
    chipGroups,
    conflicts,
    distributions,
    activeGroups,
    activeTab,
    actionMode,
    viewMode,
    stageCollapsed,
    showAttr,
    undoDisabled,
    redoDisabled,
    changeSeq,
    addedIds,
    removedIds,
    schemes,
    selectionGroups,
    selectionGroupLabels,
    groupHitNumbers,
    setGroupHitNumber: store.setGroupHitNumber,
    clearGroupHitNumber: store.clearGroupHitNumber,
    stateOf,
    toggleCondition,
    toggleExclude,
    setManual,
    cycleManual,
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
    importPool,
    buildOutput,
    addSelection,
    deleteSelection,
    deleteSelectionGroup,
    cloneSelections,
    restoreSelections,
    applyRecordSnapshot,
    clearSelections,
    renameGroup,
    store,
  }
}
