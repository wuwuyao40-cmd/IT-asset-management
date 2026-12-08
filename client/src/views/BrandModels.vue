<template>
  <div>
    <div class="table-toolbar">
      <el-button type="primary" @click="openCreate()"><el-icon><Plus/></el-icon>新增品牌型号</el-button>
      <el-input v-model="keyword" placeholder="搜索品牌 / 型号 / 所属分类" clearable
        @keyup.enter="applySearch" @clear="resetSearch" style="width:250px" />
      <el-button @click="applySearch">搜索</el-button>
      <el-button @click="resetSearch">重置</el-button>
      <span style="font-size:13px;color:#909399;margin-left:auto">
        {{ appliedKeyword ? '匹配' : '共' }} {{ brandCount }} 个品牌 · {{ modelCount }} 个型号
      </span>
    </div>
    <el-table :key="tableKey" :data="filteredTree" stripe v-loading="loading"
      row-key="id" default-expand-all :tree-props="{ children: 'children' }"
      empty-text="没有匹配的品牌或型号">
      <el-table-column label="品牌 / 型号" min-width="260">
        <template #default="{ row }">
          <template v-if="row.__brand">
            <span style="font-weight:600">{{ row.brand }}</span>
            <el-tag size="small" type="info" effect="plain" style="margin-left:8px">{{ row.children.length }} 个型号</el-tag>
          </template>
          <span v-else :style="row.model ? '' : 'color:#c0c4cc'">{{ row.model || '（未填写型号）' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="型号数" width="100" align="center">
        <template #default="{ row }"><span v-if="row.__brand">{{ row.children.length }}</span></template>
      </el-table-column>
      <el-table-column label="所属分类" width="160">
        <template #default="{ row }"><span v-if="!row.__brand">{{ row.category_name || '—' }}</span></template>
      </el-table-column>
      <el-table-column label="操作" width="180" fixed="right">
        <template #default="{ row }">
          <el-button v-if="row.__brand" link type="primary" size="small" @click="openCreate(row.brand)">在此品牌下新增型号</el-button>
          <el-button v-else link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showDialog" title="新增品牌型号" width="450px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="品牌" required><el-input v-model="form.brand" placeholder="输入已有品牌可归入该分组，或填写新品牌" /></el-form-item>
        <el-form-item label="型号" required><el-input v-model="form.model" /></el-form-item>
        <el-form-item label="所属分类">
          <el-select v-model="form.category_id" filterable clearable style="width:100%">
            <el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog=false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getBrandModels, createBrandModel, deleteBrandModel, getCategories } from '../api/index.js'

const loading = ref(false)
const saving = ref(false)
const list = ref([])
const categories = ref([])
const showDialog = ref(false)
const form = ref({ brand: '', model: '', category_id: null })
const keyword = ref('')
const appliedKeyword = ref('')
const tableKey = ref(0)

// 一级品牌节点由现有 brand 值聚合生成（虚拟分组，不新增数据表）；
// 二级型号行沿用原始记录，删除/提示都基于真实 id。
const filteredTree = computed(() => {
  const kw = appliedKeyword.value.trim().toLowerCase()
  const groups = new Map()
  for (const r of (list.value || [])) {
    const brand = r.brand || '（未填写品牌）'
    if (!groups.has(brand)) groups.set(brand, [])
    groups.get(brand).push(r)
  }
  const tree = []
  let seq = 0
  for (const [brand, rows] of groups) {
    const brandHit = !kw || brand.toLowerCase().includes(kw)
    // 命中品牌 → 保留其下全部型号；否则只保留型号名/分类名命中的行
    const matched = brandHit ? rows : rows.filter(r =>
      [r.model, r.category_name].some(v => (v || '').toLowerCase().includes(kw)))
    if (!matched.length) continue
    tree.push({ id: -(++seq), brand, __brand: true, children: matched.map(r => ({ ...r })) })
  }
  return tree
})
const brandCount = computed(() => filteredTree.value.length)
const modelCount = computed(() => filteredTree.value.reduce((n, g) => n + g.children.length, 0))

function applySearch() { appliedKeyword.value = keyword.value.trim(); tableKey.value++ }
function resetSearch() { keyword.value = ''; appliedKeyword.value = ''; tableKey.value++ }

function openCreate(brand) {
  form.value = { brand: brand || '', model: '', category_id: null }
  showDialog.value = true
}

async function fetchData() {
  loading.value = true
  try {
    const r = await getBrandModels()
    if (r.code === 200) { list.value = r.data.list || []; tableKey.value++ }
  } catch (e) {}
  loading.value = false
}
async function handleSave() {
  if (!form.value.brand || !form.value.model) { ElMessage.warning('品牌和型号不能为空'); return }
  saving.value = true
  try {
    const r = await createBrandModel(form.value)
    if (r.code === 200) {
      ElMessage.success('新增成功')
      showDialog.value = false
      keyword.value = ''; appliedKeyword.value = ''
      fetchData()
    }
  } catch (e) { ElMessage.error('操作失败') }
  saving.value = false
}
function handleDelete(row) {
  const label = `${row.brand} ${row.model || '（未填写型号）'}`
  ElMessageBox.confirm(`确认删除「${label}」？`, '警告', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }).then(async () => {
    try {
      const r = await deleteBrandModel(row.id)
      if (r.code === 200) { ElMessage.success('删除成功'); fetchData() }
    } catch (e) { ElMessage.error('删除失败') }
  }).catch(() => {})
}
onMounted(async () => {
  fetchData()
  const r = await getCategories()
  if (r.code === 200) categories.value = r.data.list
})
</script>
