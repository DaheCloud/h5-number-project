import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkbenchStore } from '../src/stores/workbench'
import { useFilterWorkbench } from '../src/views/filter-numbers/useFilterWorkbench'

describe('workbench store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('正选与反过滤同名条件互斥', () => {
    const store = useWorkbenchStore()
    store.toggleCondition('wave', '红波', 'include')
    expect(store.include.wave).toEqual(['红波'])

    store.toggleCondition('wave', '红波', 'exclude')
    expect(store.include.wave).toEqual([])
    expect(store.exclude.wave).toEqual(['红波'])
  })

  it('杀号与锁号互斥，且可单条撤销', () => {
    const store = useWorkbenchStore()
    store.setManual(7, 'kill')
    expect(store.manualKill).toEqual([7])

    store.setManual(7, 'lock')
    expect(store.manualKill).toEqual([])
    expect(store.manualLock).toEqual([7])

    store.clearManualOne(7)
    expect(store.manualLock).toEqual([])
  })

  it('撤销与重做可逆', () => {
    const store = useWorkbenchStore()
    store.toggleCondition('parity', '单', 'include')
    expect(store.include.parity).toEqual(['单'])

    expect(store.undo()).toBe(true)
    expect(store.include.parity).toEqual([])

    expect(store.redo()).toBe(true)
    expect(store.include.parity).toEqual(['单'])
  })

  it('新操作会清空重做栈', () => {
    const store = useWorkbenchStore()
    store.toggleCondition('parity', '单', 'include')
    store.undo()
    expect(store.future.length).toBe(1)

    store.toggleCondition('parity', '双', 'include')
    expect(store.future.length).toBe(0)
  })

  it('方案可保存、载入、删除', () => {
    const store = useWorkbenchStore()
    store.toggleCondition('wave', '红波', 'include')
    const scheme = store.saveScheme('我的红波')

    store.clearAll()
    expect(store.include.wave).toEqual([])

    expect(store.loadScheme(scheme.id)).toBe(true)
    expect(store.include.wave).toEqual(['红波'])

    store.deleteScheme(scheme.id)
    expect(store.schemes.length).toBe(0)
  })

  it('导入条件时同维度取并集', () => {
    const store = useWorkbenchStore()
    store.toggleCondition('head', '1头', 'include')
    store.importPayload({ include: { head: ['2头'] } }, 'merge')
    expect(store.include.head).toEqual(['1头', '2头'])
  })

  it('状态自动持久化，刷新后可恢复', async () => {
    const store = useWorkbenchStore()
    store.restore()
    store.toggleCondition('size', '大', 'include')
    store.setManual(9, 'kill')
    // 持久化由 watch 触发，需等待一次 tick
    await nextTick()

    // 模拟刷新：新建 pinia 后重新读取存档
    setActivePinia(createPinia())
    const restored = useWorkbenchStore()
    restored.restore()
    expect(restored.include.size).toEqual(['大'])
    expect(restored.manualKill).toEqual([9])
  })

  it('空状态判断准确', () => {
    const store = useWorkbenchStore()
    expect(store.isEmpty()).toBe(true)
    store.toggleCondition('parity', '单', 'include')
    expect(store.isEmpty()).toBe(false)
  })
})

describe('useFilterWorkbench', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('无条件时命中全部 49 码', () => {
    const wb = useFilterWorkbench()
    expect(wb.matchedNumbers.value.length).toBe(49)
  })

  it('正选条件生效并给出落选原因', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('parity', '单', 'include')
    expect(wb.matchedNumbers.value.length).toBe(25)

    const even = wb.numbers.find(n => n.id === 2)!
    const reasons = wb.missReasons.value.get(2)
    expect(reasons?.length).toBeGreaterThan(0)
    expect(reasons?.[0]?.kind).toBe('include')
    expect(reasons?.[0]?.dim).toBe('parity')
    void even
  })

  it('反过滤排除命中号码', () => {
    const wb = useFilterWorkbench()
    wb.toggleExclude('wave', '红波')
    const matched = wb.matchedNumbers.value
    expect(matched.length).toBeGreaterThan(0)
    expect(matched.every(n => n.wave.key !== 'red')).toBe(true)
  })

  it('条件影响量反映移除后多出的码数', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('parity', '单', 'include')
    const chip = wb.activeChips.value.find(c => c.dim === 'parity' && c.value === '单')
    expect(chip).toBeTruthy()
    // 移除"单"后回到 49 码，多出 24 码
    expect(chip!.impact).toBe(24)
  })

  it('零结果时指出冲突条件', () => {
    const wb = useFilterWorkbench()
    // 同维度内是"或"，跨维度是"且"：红波与绿单互斥，命中为 0
    wb.toggleCondition('wave', '红波', 'include')
    wb.toggleCondition('halfWave', '绿单', 'include')
    expect(wb.matchedNumbers.value.length).toBe(0)
    expect(wb.conflicts.value.length).toBeGreaterThan(0)
    expect(wb.conflicts.value.every(c => c.impact > 0)).toBe(true)
  })

  it('锁号优先生效，不受条件影响', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('parity', '单', 'include')
    wb.setManual(2, 'lock')
    expect(wb.matchedIds.value.has(2)).toBe(true)
  })

  it('杀号直接剔除号码', () => {
    const wb = useFilterWorkbench()
    wb.setManual(1, 'kill')
    expect(wb.matchedIds.value.has(1)).toBe(false)
  })

  it('号码池限定筛选范围', () => {
    const wb = useFilterWorkbench()
    wb.importPool([1, 2, 3])
    expect(wb.matchedNumbers.value.map(n => n.id)).toEqual([1, 2, 3])

    const outPool = wb.missReasons.value.get(10)
    expect(outPool?.some(r => r.kind === 'pool')).toBe(true)
  })

  it('条件标签按维度归组', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('wave', '红波', 'include')
    wb.toggleCondition('parity', '单', 'include')
    const titles = wb.chipGroups.value.map(g => g.title)
    expect(titles).toContain('波色')
    expect(titles).toContain('单双')
  })

  it('分布统计随命中变化', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('parity', '单', 'include')
    const parity = wb.distributions.value.find(g => g.key === 'parity')!
    const odd = parity.items.find(i => i.label === '单')!
    const even = parity.items.find(i => i.label === '双')!
    expect(odd.count).toBe(25)
    expect(even.count).toBe(0)
  })

  it('合大小单独统计，不再恒为 0', () => {
    const wb = useFilterWorkbench()
    const sumSize = wb.distributions.value.find(g => g.key === 'sumSize')!
    expect(sumSize.items.find(i => i.label === '合大')!.count).toBe(25)
    expect(sumSize.items.find(i => i.label === '合小')!.count).toBe(24)
  })

  it('分布列出各分类号码，数量与号码数一致', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('wave', '红波', 'include')
    for (const group of wb.distributions.value) {
      const total = group.items.reduce((sum, item) => sum + item.count, 0)
      expect(total).toBe(wb.matchedNumbers.value.length)
      for (const item of group.items) {
        expect(item.numbers).toHaveLength(item.count)
      }
    }
  })

  it('输出支持分隔符与条件说明', () => {
    const wb = useFilterWorkbench()
    wb.importPool([1, 2])
    expect(wb.buildOutput(' ', false)).toBe('01 02')
    expect(wb.buildOutput(',', false)).toBe('01,02')

    const withConditions = wb.buildOutput(' ', true)
    expect(withConditions).toContain('命中 2 码')
    expect(withConditions).toContain('号码池')
  })

  it('常用组合可一次套用', () => {
    const wb = useFilterWorkbench()
    wb.applyQuickCombo({
      key: 'test',
      label: '测试',
      desc: '红波 + 单',
      include: { wave: ['红波'], parity: ['单'] },
    })
    expect(wb.include.wave).toEqual(['红波'])
    expect(wb.include.parity).toEqual(['单'])
  })

  it('移除条件标签后条件消失', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('wave', '红波', 'include')
    const chip = wb.activeChips.value.find(c => c.dim === 'wave')!
    wb.removeChip(chip)
    expect(wb.include.wave).toEqual([])
  })

  it('跨组合式实例共享同一份状态（切 Tab 不丢失）', () => {
    const first = useFilterWorkbench()
    first.toggleCondition('wave', '红波', 'include')

    const second = useFilterWorkbench()
    expect(second.include.wave).toEqual(['红波'])
    expect(second.matchedNumbers.value.length).toBe(first.matchedNumbers.value.length)
  })

  it('选择记录的新组接着已有数字组名自动累加', () => {
    const store = useWorkbenchStore()
    const day = 86_400_000
    const now = Date.now()
    store.selectionGroups = [
      { id: 'g341', at: now - 2 * day, name: '341', picks: [{ id: 'p341', at: now - 2 * day, ids: [1], conditions: [] }] },
      { id: 'g342', at: now - day, name: '342', picks: [{ id: 'p342', at: now - day, ids: [2], conditions: [] }] },
    ]

    const group = store.addSelection([3, 4], 'auto')!
    expect(store.selectionGroupLabels.get(group.id)).toBe('343')
    expect(store.selectionGroupLabels.get('g342')).toBe('342')
  })

  it('没有数字组名时选择记录仍用「第N组」自动编号', () => {
    const store = useWorkbenchStore()
    const group = store.addSelection([1, 2], 'auto')!
    expect(store.selectionGroupLabels.get(group.id)).toBe('第1组')
  })

  it('选择记录会保存生成号码时的筛选条件', () => {
    const wb = useFilterWorkbench()
    wb.toggleCondition('wave', '红波', 'include')
    wb.toggleCondition('parity', '单', 'exclude')

    const group = wb.addSelection([1, 2])!
    expect(group.picks[0].conditions).toContain('波色 +红波')
    expect(group.picks[0].conditions).toContain('单双 −单')
  })

  it('组的号码标记会持久化，重新载入后仍在', () => {
    const store = useWorkbenchStore()
    const group = store.addSelection([1, 2], 'auto')!

    store.setGroupHitNumber(group.id, 25)
    store.setGroupHitNumber(group.id, 50) // 越界号码忽略
    expect(store.groupHitNumbers[group.id]).toBe(25)
    expect(JSON.parse(localStorage.getItem('workbench-group-hit-numbers-v1') ?? '{}')).toEqual({ [group.id]: 25 })

    // 模拟刷新：新建 store 后从 localStorage 恢复
    setActivePinia(createPinia())
    const reloaded = useWorkbenchStore()
    reloaded.restore()
    expect(reloaded.groupHitNumbers[reloaded.selectionGroups[0].id]).toBe(25)

    reloaded.clearGroupHitNumber(reloaded.selectionGroups[0].id)
    expect(reloaded.groupHitNumbers).toEqual({})
    expect(JSON.parse(localStorage.getItem('workbench-group-hit-numbers-v1') ?? '{}')).toEqual({})
  })

  it('恢复时丢弃已不存在分组的号码标记', () => {
    const store = useWorkbenchStore()
    const group = store.addSelection([1, 2], 'auto')!
    store.setGroupHitNumber(group.id, 7)
    localStorage.setItem('workbench-group-hit-numbers-v1', JSON.stringify({ [group.id]: 7, 'ghost-group': 9 }))

    setActivePinia(createPinia())
    const reloaded = useWorkbenchStore()
    reloaded.restore()
    expect(reloaded.groupHitNumbers).toEqual({ [reloaded.selectionGroups[0].id]: 7 })
  })
})
