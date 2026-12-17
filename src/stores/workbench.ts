import { defineStore } from 'pinia'
import { computed, reactive, ref, watch } from 'vue'

/**
 * 筛选工作台状态仓库
 *
 * 职责：
 * 1. 持有全部筛选条件与手动微调状态，使其跨 Tab 切换、跨页面跳转保持不丢失
 * 2. 自动持久化到 localStorage，刷新或误关页面后可原样恢复
 * 3. 提供多套命名方案（保存 / 载入 / 删除），替代单一存档位
 * 4. 提供前进 / 后退双向历史
 */

export type FilterDimension =
  | 'parity' | 'size' | 'wave' | 'halfWave' | 'element' | 'combo'
  | 'zodiac' | 'zodiacLink' | 'head' | 'tail' | 'tailSize'
  | 'sumParity' | 'sumSize' | 'exactSum' | 'gate' | 'segment'

export const DIMENSIONS: FilterDimension[] = [
  'parity', 'size', 'wave', 'halfWave', 'element', 'combo',
  'zodiac', 'zodiacLink', 'head', 'tail', 'tailSize',
  'sumParity', 'sumSize', 'exactSum', 'gate', 'segment',
]

export type ConditionMap = Record<FilterDimension, string[]>
export type ManualState = 'kill' | 'lock'

export interface Snapshot {
  include: ConditionMap
  exclude: ConditionMap
  manualKill: number[]
  manualLock: number[]
  pool: number[] | null
}

export interface Scheme {
  id: string
  name: string
  snapshot: Snapshot
  savedAt: number
}

/** 外部入口带入的条件包 */
export interface ImportPayload {
  include?: Partial<ConditionMap>
  exclude?: Partial<ConditionMap>
  pool?: number[] | null
}

/** 选择记录中的一次筛选：一次确认保存下来的号码集合 */
export interface SelectionPick {
  id: string
  at: number
  ids: number[]
  /** 生成这批号码时使用的筛选条件（人类可读） */
  conditions: string[]
  /** 生成这批号码时的完整条件快照，用于「套用条件」原样回填 */
  snapshot?: Snapshot
}

/** 选择记录的组：可以按天自动建组，也可以手动「添加」成立新组 */
export interface SelectionGroup {
  id: string
  at: number
  /** 自定义组名，空则自动编号（「第N组」，有数字组名时接着累加） */
  name: string
  picks: SelectionPick[]
}

/** 常用组合的使用统计：用于按使用频次动态排序 */
export interface ComboStat {
  count: number
  lastAt: number
}

const STATE_KEY = 'workbench-state-v2'
const SCHEMES_KEY = 'workbench-schemes-v2'
const SELECTIONS_KEY = 'workbench-selections-v1'
const SELECTION_GROUPS_KEY = 'workbench-selection-groups-v1'
const COMBO_KEY = 'workbench-combo-stats-v1'
const GROUP_NAMES_KEY = 'workbench-group-names-v1'
const GROUP_HITS_KEY = 'workbench-group-hit-numbers-v1'
const HISTORY_LIMIT = 50
export const SELECTION_LIMIT = 50

function createMap(): ConditionMap {
  const map = {} as ConditionMap
  for (const dim of DIMENSIONS) map[dim] = []
  return map
}

function cloneMap(source: ConditionMap): ConditionMap {
  const map = {} as ConditionMap
  for (const dim of DIMENSIONS) map[dim] = [...source[dim]]
  return map
}

function isValidId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 49
}

function sanitizeIds(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(value.filter(isValidId))).sort((a, b) => a - b)
}

/** 条件标签：只保留非空字符串，限制长度避免脏数据撑爆存储 */
function sanitizeConditions(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().slice(0, 32))
    .filter(item => item.length > 0)
}

function sanitizeMap(value: unknown): ConditionMap {
  const map = createMap()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return map
  const source = value as Record<string, unknown>
  for (const dim of DIMENSIONS) {
    const list = source[dim]
    if (!Array.isArray(list)) continue
    map[dim] = Array.from(new Set(
      list.filter((item): item is string => typeof item === 'string' && item.length > 0),
    ))
  }
  return map
}

function sanitizeSnapshot(value: unknown): Snapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  return {
    include: sanitizeMap(raw.include),
    exclude: sanitizeMap(raw.exclude),
    manualKill: sanitizeIds(raw.manualKill),
    manualLock: sanitizeIds(raw.manualLock),
    pool: Array.isArray(raw.pool) ? sanitizeIds(raw.pool) : null,
  }
}

export const useWorkbenchStore = defineStore('workbench', () => {
  const include = reactive<ConditionMap>(createMap())
  const exclude = reactive<ConditionMap>(createMap())
  const manualKill = ref<number[]>([])
  const manualLock = ref<number[]>([])
  /** 号码池：非空时只在池内筛选（由选号助手带入） */
  const pool = ref<number[] | null>(null)

  const history = ref<Snapshot[]>([])
  const future = ref<Snapshot[]>([])
  const schemes = ref<Scheme[]>([])
  const selectionGroups = ref<SelectionGroup[]>([])
  /** 每组标记的自定义号码：组 id -> 号码（1-49），用于在记录里高亮含该号码的筛选 */
  const groupHitNumbers = ref<Record<string, number>>({})
  /** 常用组合使用次数与最近使用时间 */
  const comboStats = ref<Record<string, ComboStat>>({})

  let restored = false

  function makeSnapshot(): Snapshot {
    return {
      include: cloneMap(include),
      exclude: cloneMap(exclude),
      manualKill: [...manualKill.value],
      manualLock: [...manualLock.value],
      pool: pool.value ? [...pool.value] : null,
    }
  }

  function applySnapshot(snapshot: Snapshot) {
    for (const dim of DIMENSIONS) {
      include[dim] = [...snapshot.include[dim]]
      exclude[dim] = [...snapshot.exclude[dim]]
    }
    manualKill.value = [...snapshot.manualKill]
    manualLock.value = [...snapshot.manualLock]
    pool.value = snapshot.pool ? [...snapshot.pool] : null
  }

  /** 记录一步可撤销的操作；任何新操作都会清空重做栈 */
  function pushHistory() {
    history.value.push(makeSnapshot())
    if (history.value.length > HISTORY_LIMIT) history.value.shift()
    future.value = []
  }

  function persistState() {
    if (!restored) return
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(makeSnapshot()))
    } catch {
      // 隐私模式下不可写，当前会话仍可正常使用
    }
  }

  function persistSchemes() {
    try {
      localStorage.setItem(SCHEMES_KEY, JSON.stringify(schemes.value))
    } catch {
      // 同上
    }
  }

  function persistSelections() {
    try {
      localStorage.setItem(SELECTION_GROUPS_KEY, JSON.stringify(selectionGroups.value))
    } catch {
      // 同上
    }
  }

  function persistComboStats() {
    try {
      localStorage.setItem(COMBO_KEY, JSON.stringify(comboStats.value))
    } catch {
      // 同上
    }
  }

  function persistGroupHits() {
    try {
      localStorage.setItem(GROUP_HITS_KEY, JSON.stringify(groupHitNumbers.value))
    } catch {
      // 同上
    }
  }

  /** 标记某组的自定义号码（1-49） */
  function setGroupHitNumber(groupId: string, value: number) {
    if (!Number.isInteger(value) || value < 1 || value > 49) return
    groupHitNumbers.value = { ...groupHitNumbers.value, [groupId]: value }
    persistGroupHits()
  }

  /** 清除某组的号码标记 */
  function clearGroupHitNumber(groupId: string) {
    if (!(groupId in groupHitNumbers.value)) return
    const next = { ...groupHitNumbers.value }
    delete next[groupId]
    groupHitNumbers.value = next
    persistGroupHits()
  }

  /** 记录一次常用组合的使用，用于按频次动态排序 */
  function bumpCombo(key: string) {
    const prev = comboStats.value[key]
    comboStats.value = {
      ...comboStats.value,
      [key]: { count: (prev?.count ?? 0) + 1, lastAt: Date.now() },
    }
    persistComboStats()
  }

  function dateKeyOf(at: number): string {
    const date = new Date(at)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${date.getFullYear()}-${month}-${day}`
  }

  /**
   * 组标题：自定义名优先；未命名组默认「第N组」，
   * 若已有纯数字组名（如 341、342），排在其后的新组会接着数字自动累加（343、344…）
   */
  const selectionGroupLabels = computed(() => {
    const sorted = [...selectionGroups.value].sort((a, b) => a.at - b.at)
    const labels = new Map<string, string>()
    let max = 0
    let lastNumericIndex = -1
    sorted.forEach((group, index) => {
      if (!/^\d+$/.test(group.name)) return
      max = Math.max(max, Number(group.name))
      lastNumericIndex = index
    })

    let cursor = max
    sorted.forEach((group, index) => {
      if (group.name) {
        labels.set(group.id, group.name)
        return
      }
      if (max > 0 && index > lastNumericIndex) {
        cursor += 1
        labels.set(group.id, String(cursor))
        return
      }
      labels.set(group.id, `第${index + 1}组`)
    })
    return labels
  })

  function createPick(ids: number[], conditions: string[] = [], snapshot?: Snapshot): SelectionPick {
    const now = Date.now()
    const pick: SelectionPick = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      at: now,
      ids: sanitizeIds(ids),
      conditions: sanitizeConditions(conditions),
    }
    const clean = snapshot ? sanitizeSnapshot(snapshot) : null
    if (clean) pick.snapshot = clean
    return pick
  }

  function createGroup(ids: number[], conditions: string[] = [], snapshot?: Snapshot): SelectionGroup {
    const now = Date.now()
    return {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      at: now,
      name: '',
      picks: [createPick(ids, conditions, snapshot)],
    }
  }

  /**
   * 保存一次选择记录
   * mode='auto'：加入今天已有的组，没有今天的组则新建（保持一天一组）
   * mode='new'：始终新建一个组
   */
  function addSelection(
    ids: number[],
    mode: 'auto' | 'new' = 'auto',
    conditions: string[] = [],
    snapshot?: Snapshot,
  ): SelectionGroup | null {
    const valid = sanitizeIds(ids)
    if (valid.length === 0) return null

    if (mode === 'new') {
      const group = createGroup(valid, conditions, snapshot)
      selectionGroups.value = [group, ...selectionGroups.value].slice(0, SELECTION_LIMIT)
      persistSelections()
      return group
    }

    const todayKey = dateKeyOf(Date.now())
    const target = selectionGroups.value.find(group => dateKeyOf(group.at) === todayKey)
    if (!target) {
      const group = createGroup(valid, conditions, snapshot)
      selectionGroups.value = [group, ...selectionGroups.value].slice(0, SELECTION_LIMIT)
      persistSelections()
      return group
    }

    target.picks = [{ ...createPick(valid, conditions, snapshot) }, ...target.picks]
    persistSelections()
    return target
  }

  /** 删除组内的一次筛选；组内清空后整组移除 */
  function deleteSelection(groupId: string, pickId: string) {
    selectionGroups.value = selectionGroups.value
      .map((group) => {
        if (group.id !== groupId) return group
        return { ...group, picks: group.picks.filter(pick => pick.id !== pickId) }
      })
      .filter(group => group.picks.length > 0)
    persistSelections()
  }

  /** 删除整组记录 */
  function deleteSelectionGroup(groupId: string) {
    selectionGroups.value = selectionGroups.value.filter(group => group.id !== groupId)
    persistSelections()
  }

  /** 撤销删除 / 清空：整体还原（传入操作前的深拷贝） */
  function restoreSelections(groups: SelectionGroup[]) {
    selectionGroups.value = JSON.parse(JSON.stringify(groups)) as SelectionGroup[]
    persistSelections()
  }

  /** 修改某个组的名称；传空则恢复自动编号 */
  function renameSelectionGroup(groupId: string, name: string) {
    const trimmed = name.trim().slice(0, 12)
    selectionGroups.value = selectionGroups.value.map(group => (
      group.id === groupId ? { ...group, name: trimmed } : group
    ))
    persistSelections()
  }

  function clearSelections() {
    selectionGroups.value = []
    persistSelections()
  }

  /** 应用启动或首次使用时恢复现场与方案 */
  function restore() {
    if (restored) return
    restored = true
    try {
      const raw = localStorage.getItem(STATE_KEY)
      if (raw) {
        const snapshot = sanitizeSnapshot(JSON.parse(raw))
        if (snapshot) applySnapshot(snapshot)
      }
    } catch {
      // 存档损坏时回退为空状态
    }
    try {
      const raw = localStorage.getItem(SCHEMES_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          schemes.value = parsed.flatMap((item) => {
            if (!item || typeof item !== 'object') return []
            const record = item as Record<string, unknown>
            const snapshot = sanitizeSnapshot(record.snapshot)
            if (!snapshot || typeof record.id !== 'string') return []
            return [{
              id: record.id,
              name: typeof record.name === 'string' && record.name ? record.name : '未命名方案',
              snapshot,
              savedAt: typeof record.savedAt === 'number' ? record.savedAt : Date.now(),
            }]
          })
        }
      }
    } catch {
      // 方案损坏时回退为空列表
    }
    try {
      const raw = localStorage.getItem(SELECTION_GROUPS_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          selectionGroups.value = parsed.flatMap((item) => {
            if (!item || typeof item !== 'object') return []
            const record = item as Record<string, unknown>
            if (!Array.isArray(record.picks)) return []
            const picks = record.picks.flatMap((pick) => {
              if (!pick || typeof pick !== 'object') return []
              const entry = pick as Record<string, unknown>
              const ids = sanitizeIds(entry.ids)
              if (ids.length === 0) return []
              const restored: SelectionPick = {
                id: typeof entry.id === 'string' ? entry.id : `pick-${Math.random().toString(36).slice(2, 8)}`,
                at: typeof entry.at === 'number' ? entry.at : Date.now(),
                ids,
                conditions: sanitizeConditions(entry.conditions),
              }
              const snapshot = sanitizeSnapshot(entry.snapshot)
              if (snapshot) restored.snapshot = snapshot
              return [restored]
            })
            if (picks.length === 0) return []
            return [{
              id: typeof record.id === 'string' ? record.id : `group-${Math.random().toString(36).slice(2, 8)}`,
              at: typeof record.at === 'number' ? record.at : picks[0]?.at ?? Date.now(),
              name: typeof record.name === 'string' ? record.name.trim().slice(0, 12) : '',
              picks,
            }]
          }).slice(0, SELECTION_LIMIT)
        }
      } else {
        // 旧版扁平记录（一天一组）迁移到新的组结构
        const rawLegacy = localStorage.getItem(SELECTIONS_KEY)
        if (rawLegacy) {
          const parsed: unknown = JSON.parse(rawLegacy)
          if (Array.isArray(parsed)) {
            let names: Record<string, string> = {}
            try {
              const rawNames = localStorage.getItem(GROUP_NAMES_KEY)
              if (rawNames) {
                const parsedNames: unknown = JSON.parse(rawNames)
                if (parsedNames && typeof parsedNames === 'object' && !Array.isArray(parsedNames)) {
                  for (const [key, value] of Object.entries(parsedNames as Record<string, unknown>)) {
                    if (typeof value === 'string' && value.trim()) names[key] = value.trim().slice(0, 12)
                  }
                }
              }
            } catch {
              names = {}
            }

            const byDate = new Map<string, SelectionPick[]>()
            for (const item of parsed) {
              if (!item || typeof item !== 'object') continue
              const record = item as Record<string, unknown>
              const ids = sanitizeIds(record.ids)
              if (ids.length === 0) continue
              const at = typeof record.at === 'number' ? record.at : Date.now()
              const list = byDate.get(dateKeyOf(at)) ?? []
              list.push({
                id: typeof record.id === 'string' ? record.id : `pick-${Math.random().toString(36).slice(2, 8)}`,
                at,
                ids,
                conditions: sanitizeConditions(record.conditions),
              })
              byDate.set(dateKeyOf(at), list)
            }

            selectionGroups.value = [...byDate.entries()]
              .map(([key, picks]) => ({
                id: `group-${key}`,
                at: Math.min(...picks.map(pick => pick.at)),
                name: names[key] ?? '',
                picks,
              }))
              .slice(0, SELECTION_LIMIT)
          }
        }
      }
    } catch {
      // 记录损坏时回退为空列表
    }
    try {
      const raw = localStorage.getItem(COMBO_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const stats: Record<string, ComboStat> = {}
          for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (!value || typeof value !== 'object') continue
            const record = value as Record<string, unknown>
            const count = typeof record.count === 'number' && record.count > 0 ? Math.floor(record.count) : 0
            if (count === 0) continue
            stats[key] = {
              count,
              lastAt: typeof record.lastAt === 'number' ? record.lastAt : 0,
            }
          }
          comboStats.value = stats
        }
      }
    } catch {
      // 统计损坏时回退为空
    }
    try {
      const raw = localStorage.getItem(GROUP_HITS_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          // 只保留仍然存在的组，避免删除后残留标记
          const alive = new Set(selectionGroups.value.map(group => group.id))
          const hits: Record<string, number> = {}
          for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (!alive.has(key)) continue
            if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 49) continue
            hits[key] = value
          }
          groupHitNumbers.value = hits
        }
      }
    } catch {
      // 标记损坏时回退为空
    }
  }

  watch(
    [include, exclude, manualKill, manualLock, pool],
    () => persistState(),
    { deep: true },
  )

  // ── 条件正选 / 反过滤 ──

  function setCondition(dim: FilterDimension, value: string, mode: 'include' | 'exclude') {
    const target = mode === 'include' ? include : exclude
    const opposite = mode === 'include' ? exclude : include
    const index = target[dim].indexOf(value)

    if (index > -1) {
      target[dim].splice(index, 1)
      return false
    }

    const oppositeIndex = opposite[dim].indexOf(value)
    if (oppositeIndex > -1) opposite[dim].splice(oppositeIndex, 1)
    target[dim].push(value)
    return true
  }

  function toggleCondition(dim: FilterDimension, value: string, mode: 'include' | 'exclude' = 'include') {
    pushHistory()
    return setCondition(dim, value, mode)
  }

  function toggleExclude(dim: FilterDimension, value: string) {
    return toggleCondition(dim, value, 'exclude')
  }

  /** 移除指定条件（用于条件标签单条删除） */
  function removeCondition(dim: FilterDimension, value: string, mode: 'include' | 'exclude') {
    const target = mode === 'include' ? include : exclude
    const index = target[dim].indexOf(value)
    if (index < 0) return
    pushHistory()
    target[dim].splice(index, 1)
  }

  // ── 手动杀号 / 锁号 ──

  function setManual(id: number, state: ManualState) {
    if (!isValidId(id)) return
    pushHistory()
    const killIndex = manualKill.value.indexOf(id)
    const lockIndex = manualLock.value.indexOf(id)

    if (state === 'kill') {
      if (killIndex > -1) {
        manualKill.value = manualKill.value.filter(item => item !== id)
        return
      }
      if (lockIndex > -1) manualLock.value = manualLock.value.filter(item => item !== id)
      manualKill.value = [...manualKill.value, id].sort((a, b) => a - b)
      return
    }

    if (lockIndex > -1) {
      manualLock.value = manualLock.value.filter(item => item !== id)
      return
    }
    if (killIndex > -1) manualKill.value = manualKill.value.filter(item => item !== id)
    manualLock.value = [...manualLock.value, id].sort((a, b) => a - b)
  }

  /** 清除单个号码的手动状态 */
  function clearManualOne(id: number) {
    const inKill = manualKill.value.includes(id)
    const inLock = manualLock.value.includes(id)
    if (!inKill && !inLock) return
    pushHistory()
    if (inKill) manualKill.value = manualKill.value.filter(item => item !== id)
    if (inLock) manualLock.value = manualLock.value.filter(item => item !== id)
  }

  // ── 号码池 ──

  function setPool(ids: number[] | null) {
    pushHistory()
    pool.value = ids ? sanitizeIds(ids) : null
  }

  // ── 批量操作 ──

  function clearAll() {
    pushHistory()
    for (const dim of DIMENSIONS) {
      include[dim] = []
      exclude[dim] = []
    }
    manualKill.value = []
    manualLock.value = []
    pool.value = null
  }

  function isEmpty(): boolean {
    return DIMENSIONS.every(dim => include[dim].length === 0 && exclude[dim].length === 0)
      && manualKill.value.length === 0
      && manualLock.value.length === 0
      && pool.value === null
  }

  // ── 前进 / 后退 ──

  function undo(): boolean {
    const snapshot = history.value.pop()
    if (!snapshot) return false
    future.value.push(makeSnapshot())
    applySnapshot(snapshot)
    return true
  }

  function redo(): boolean {
    const snapshot = future.value.pop()
    if (!snapshot) return false
    history.value.push(makeSnapshot())
    applySnapshot(snapshot)
    return true
  }

  // ── 命名方案 ──

  function saveScheme(name: string): Scheme {
    const trimmed = name.trim() || `方案 ${schemes.value.length + 1}`
    const scheme: Scheme = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: trimmed,
      snapshot: makeSnapshot(),
      savedAt: Date.now(),
    }
    schemes.value = [scheme, ...schemes.value]
    persistSchemes()
    return scheme
  }

  function loadScheme(id: string): boolean {
    const scheme = schemes.value.find(item => item.id === id)
    if (!scheme) return false
    pushHistory()
    applySnapshot(scheme.snapshot)
    return true
  }

  /** 套用一份完整条件快照（含杀号 / 锁号 / 号码池），可撤销 */
  function loadSnapshot(snapshot: Snapshot): boolean {
    const clean = sanitizeSnapshot(snapshot)
    if (!clean) return false
    pushHistory()
    applySnapshot(clean)
    return true
  }

  function deleteScheme(id: string) {
    schemes.value = schemes.value.filter(item => item.id !== id)
    persistSchemes()
  }

  function renameScheme(id: string, name: string) {
    const scheme = schemes.value.find(item => item.id === id)
    if (!scheme) return
    const trimmed = name.trim()
    if (!trimmed) return
    scheme.name = trimmed
    persistSchemes()
  }

  // ── 外部入口带入 ──

  /**
   * 带入其他页面选定的条件
   * merge：与现有条件合并（同维度取并集）；replace：整体替换
   */
  function importPayload(payload: ImportPayload, mode: 'merge' | 'replace' = 'merge') {
    pushHistory()

    if (mode === 'replace') {
      for (const dim of DIMENSIONS) {
        include[dim] = []
        exclude[dim] = []
      }
      manualKill.value = []
      manualLock.value = []
      pool.value = null
    }

    if (payload.include) {
      for (const dim of DIMENSIONS) {
        const values = payload.include[dim]
        if (!Array.isArray(values)) continue
        include[dim] = Array.from(new Set([...include[dim], ...values.filter(v => typeof v === 'string' && v)]))
      }
    }

    if (payload.exclude) {
      for (const dim of DIMENSIONS) {
        const values = payload.exclude[dim]
        if (!Array.isArray(values)) continue
        exclude[dim] = Array.from(new Set([...exclude[dim], ...values.filter(v => typeof v === 'string' && v)]))
      }
    }

    if (payload.pool !== undefined) {
      pool.value = payload.pool ? sanitizeIds(payload.pool) : null
    }
  }

  return {
    include,
    exclude,
    manualKill,
    manualLock,
    pool,
    history,
    future,
    schemes,
    selectionGroups,
    selectionGroupLabels,
    groupHitNumbers,
    comboStats,
    restore,
    makeSnapshot,
    toggleCondition,
    toggleExclude,
    removeCondition,
    setManual,
    clearManualOne,
    setPool,
    clearAll,
    isEmpty,
    undo,
    redo,
    saveScheme,
    loadScheme,
    deleteScheme,
    renameScheme,
    importPayload,
    loadSnapshot,
    addSelection,
    deleteSelection,
    deleteSelectionGroup,
    restoreSelections,
    renameSelectionGroup,
    setGroupHitNumber,
    clearGroupHitNumber,
    clearSelections,
    bumpCombo,
  }
})
