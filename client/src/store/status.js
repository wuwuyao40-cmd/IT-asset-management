import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getStatusOptions, createStatusOption, updateStatusOption, deleteStatusOption } from '../api/index.js'

// Element Plus tag 类型 → 十六进制色（用于图表等需要真实颜色的场景）
const TYPE_HEX = {
  primary: '#409eff',
  success: '#67c23a',
  warning: '#e6a23c',
  danger: '#f56c6c',
  info: '#909399',
}

export const useStatusStore = defineStore('status', () => {
  const options = ref([])
  const loaded = ref(false)
  let loadingPromise = null

  // 加载状态选项（同一会话内只请求一次；失败后可重试）
  function load() {
    if (loadingPromise) return loadingPromise
    loadingPromise = (async () => {
      try {
        const r = await getStatusOptions()
        if (r && r.code === 200) {
          options.value = r.data.list || []
          loaded.value = true
        }
      } catch (e) {
        // 401/403/网络错误：静默失败，下次调用 load() 会重试
      } finally {
        loadingPromise = null
      }
    })()
    return loadingPromise
  }

  function find(value) {
    return options.value.find(o => o.value === value) || null
  }

  // 状态值 → 中文名（未匹配时回退为原值，保证历史数据可读）
  function labelOf(value) {
    const o = find(value)
    return o ? o.label : (value || '未设置')
  }

  // 状态值 → Element tag 类型（el-tag 的 type）
  function colorOf(value) {
    const o = find(value)
    return o ? o.color : 'info'
  }

  // 状态值 → 十六进制色（图表 / 自定义标签颜色用）
  // 若库中直接存的是 #hex 则原样返回，否则按 Element 类型映射到十六进制
  function hexOf(value) {
    const o = find(value)
    if (!o) return '#909399'
    if (typeof o.color === 'string' && o.color.startsWith('#')) return o.color
    return TYPE_HEX[o.color] || '#909399'
  }

  async function add(data) {
    const r = await createStatusOption(data)
    if (r && r.code === 200) await load()
    return r
  }

  async function remove(id) {
    const r = await deleteStatusOption(id)
    if (r && r.code === 200) await load()
    return r
  }

  async function update(id, data) {
    const r = await updateStatusOption(id, data)
    if (r && r.code === 200) await load()
    return r
  }

  return { options, loaded, load, labelOf, colorOf, hexOf, add, update, remove }
})
