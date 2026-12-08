<template>
  <div>
    <!-- 搜索栏 -->
    <div class="search-bar">
      <el-input v-model="query.keyword" :placeholder="searchPlaceholder" clearable @change="search" style="width:240px" />
      <el-select v-model="query.status" placeholder="资产状态" clearable @change="search" style="width:140px">
        <el-option v-for="s in statusStore.options" :key="s.value" :label="s.label" :value="s.value" />
      </el-select>
      <el-select v-model="query.category_id" placeholder="资产分类" clearable filterable @change="search" style="width:160px">
        <el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" />
      </el-select>
      <el-select v-model="query.bound" placeholder="绑定关系" clearable @change="search" style="width:130px">
        <el-option label="已绑定" value="1" />
        <el-option label="未绑定" value="0" />
      </el-select>
      <el-button type="primary" @click="search">搜索</el-button>
      <el-button @click="resetSearch">重置</el-button>
      <el-tag v-if="mineMode" type="success" size="large" effect="dark" closable @close="clearMineMode" style="margin-left:auto">
        仅显示 {{ currentUserName }} 的资产
      </el-tag>
    </div>

    <el-alert v-if="!isAdmin && !mineMode && !query.keyword" type="info" :closable="false" show-icon
      style="margin-bottom:12px" title="资产查询（只读）"
      description="输入资产名称、编号、序列号或使用人姓名进行查询，可查到该资产挂在谁名下。仅查看，不能修改。" />

    <!-- 工具栏 -->
    <div class="table-toolbar">
      <div style="display:flex;gap:8px;align-items:center">
        <el-button type="primary" @click="showAdd = true" v-if="isAdmin">
          <el-icon><Plus /></el-icon>新增资产
        </el-button>
        <el-button @click="showImport = true" v-if="isAdmin">
          <el-icon><Upload /></el-icon>批量导入
        </el-button>
        <el-button @click="exportAssets" :icon="Download" v-if="isAdmin">导出</el-button>
        <el-button @click="downloadAssetTemplate" :icon="Document" v-if="isAdmin">下载模板</el-button>
        <el-button :disabled="selectedIds.length === 0" type="danger" @click="handleBatchDelete" v-if="isAdmin">
          <el-icon><Delete /></el-icon>批量删除 ({{ selectedIds.length }})
        </el-button>
        <el-button @click="fetchData" :icon="Refresh">刷新</el-button>
      </div>
      <span style="font-size:13px;color:#909399">共 {{ total }} 条</span>
    </div>

    <!-- 表格 -->
    <el-table :data="list" stripe v-loading="loading" style="width:100%" @row-click="goDetail"
      @selection-change="handleSelectionChange">
      <el-table-column type="selection" width="45" align="center" v-if="isAdmin" />
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column label="资产编号" width="150">
        <template #default="{ row }">
          <el-button link type="primary" size="small" style="font-weight:600" @click.stop="goDetail(row)">{{ row.asset_no }}</el-button>
        </template>
      </el-table-column>
      <el-table-column prop="name" label="资产名称" min-width="160" />
      <el-table-column prop="category_name" label="分类" width="100" />
      <el-table-column label="品牌型号" width="140">
        <template #default="{ row }">{{ row.brand }} {{ row.model }}</template>
      </el-table-column>
      <el-table-column prop="current_user_name" label="使用人" width="90" />
      <el-table-column label="所属主机" width="120">
        <template #default="{ row }">
          <template v-if="row.parent_asset_no">
            <el-button link type="primary" size="small" @click.stop="$router.push('/assets/' + row.parent_id)">{{ row.parent_asset_no }}</el-button>
          </template>
          <span v-else style="color:#c0c4cc">—</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :color="statusStore.hexOf(row.status)" effect="dark" size="small">{{ statusStore.labelOf(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="location" label="位置" width="130" />
      <el-table-column prop="purchase_date" label="购入日期" width="100" />
      <el-table-column label="操作" width="180" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click.stop="editAsset(row)" v-if="isAdmin">编辑</el-button>
          <el-button link type="danger" size="small" @click.stop="handleDelete(row)" v-if="isAdmin">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <!-- 分页 -->
    <div style="display:flex;justify-content:flex-end;margin-top:16px">
      <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" layout="total, prev, pager, next, sizes" @change="fetchData" />
    </div>

    <!-- 新增/编辑弹窗（同前，略作精简） -->
    <el-dialog v-model="showAdd" :title="editId ? '编辑资产' : '新增资产'" width="650px" @close="resetForm">
      <el-form :model="form" label-width="100px" size="small">
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="资产编号" required><el-input v-model="form.asset_no" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="资产名称" required><el-input v-model="form.name" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="资产分类"><el-select v-model="form.category_id" filterable clearable style="width:100%"><el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" /></el-select></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="品牌型号"><el-select v-model="form.brand_model_id" filterable clearable style="width:100%"><el-option v-for="b in brandModels" :key="b.id" :label="b.brand+' '+b.model" :value="b.id" /></el-select></el-form-item></el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="序列号"><el-input v-model="form.sn" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="供应商"><el-select v-model="form.supplier_id" filterable clearable style="width:100%"><el-option v-for="s in suppliers" :key="s.id" :label="s.name" :value="s.id" /></el-select></el-form-item></el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="购入日期"><el-input v-model="form.purchase_date" placeholder="2024-01-15" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="购入价格"><el-input v-model="form.purchase_price" type="number" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="保修到期"><el-input v-model="form.warranty_expire" placeholder="2027-01-15" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="存放位置"><el-input v-model="form.location" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="12"><el-form-item label="使用人"><el-select v-model="form.current_user_id" filterable clearable style="width:100%"><el-option v-for="u in users" :key="u.id" :label="u.name+(u.department_name?' ('+u.department_name+')':'')" :value="u.id" /></el-select></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="状态"><el-select v-model="form.status" style="width:100%"><el-option v-for="s in statusStore.options" :key="s.value" :label="s.label" :value="s.value" /></el-select></el-form-item></el-col>
        </el-row>
        <el-form-item label="备注"><el-input v-model="form.remark" type="textarea" :rows="2" /></el-form-item>
        <el-form-item label="配置详情">
          <el-input v-model="form.config_detail" type="textarea" :rows="4" placeholder="详细配置信息，如：&#10;CPU: Intel Core i7-1365U&#10;内存: 32GB DDR5&#10;硬盘: 1TB NVMe SSD&#10;屏幕: 14英寸 2.8K OLED" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showAdd = false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 批量导入弹窗 -->
    <el-dialog v-model="showImport" title="批量导入资产" width="650px">
      <el-tabs v-model="importTab">
        <el-tab-pane name="csv">
          <template #label><el-icon style="vertical-align:-2px;margin-right:4px"><Document /></el-icon>上传 CSV 文件</template>
          <el-alert title="下载模板 → 用 Excel 填数据 → 保存为 CSV 或直接上传 .xlsx 文件" type="info" show-icon :closable="false" style="margin-bottom:12px" />
          <div style="margin-bottom:8px">
            <el-button size="small" @click="downloadAssetTemplate"><el-icon style="margin-right:4px"><Download /></el-icon>下载 CSV 模板</el-button>
          </div>
          <div class="upload-area"
            @dragover.prevent="dragOver = true"
            @dragleave="dragOver = false"
            @drop.prevent="handleFileDrop"
            @click="triggerFileInput"
            :class="{ 'drag-active': dragOver }">
            <el-icon style="font-size:36px;color:#909399"><FolderOpened /></el-icon>
            <p style="color:#909399;margin:8px 0 0;font-size:14px">
              {{ importFile ? importFile.name : '点击选择文件，或将 CSV/XLSX 文件拖拽到这里' }}
            </p>
            <p v-if="importFile" style="font-size:12px;color:#67c23a;margin:4px 0 0">
              已选择：{{ importFile.name }} ({{ (importFile.size / 1024).toFixed(1) }} KB)
            </p>
            <input ref="fileInput" type="file" accept=".csv,.xlsx,.txt" style="display:none" @change="handleFileSelect" />
          </div>
        </el-tab-pane>
        <el-tab-pane name="json">
          <template #label><el-icon style="vertical-align:-2px;margin-right:4px"><DocumentCopy /></el-icon>JSON 粘贴</template>
          <el-alert title="适合开发人员使用" type="info" show-icon :closable="false" style="margin-bottom:12px" />
          <el-input v-model="importJSON" type="textarea" :rows="10" placeholder='[{"asset_no":"IT-2026-07-0100","name":"新笔记本","category_id":7,"status":"IN_STOCK"}]' style="font-family:monospace;font-size:12px" />
        </el-tab-pane>
      </el-tabs>
      <template #footer>
        <el-button @click="downloadAssetTemplate">下载模板</el-button>
        <el-button @click="showImport = false">取消</el-button>
        <el-button type="primary" @click="handleImport" :loading="importing" :disabled="!importFile && importTab==='csv'">导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '../store/auth.js'
import { useStatusStore } from '../store/status.js'
import api, { getAssets, createAsset, updateAsset, deleteAsset, getCategories, getBrandModels, getSuppliers, getUsers, exportAssets, downloadAssetTemplate, batchImportAssetsCSV } from '../api/index.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const statusStore = useStatusStore()
const isAdmin = auth.isAdmin
const mineMode = computed(() => !!route.meta.mine)
const currentUserName = computed(() => auth.user?.name || '当前用户')
const searchPlaceholder = computed(() => {
  if (!isAdmin && !mineMode.value) return '输入资产名称/编号/使用人姓名查询'
  return '搜索资产名称/编号/序列号'
})
const loading = ref(false)
const saving = ref(false)
const importing = ref(false)
const list = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(10)
const showAdd = ref(false)
const showImport = ref(false)
const importTab = ref('csv')
const importCSV = ref('')
const importJSON = ref('')
const importFile = ref(null)
const dragOver = ref(false)
const fileInput = ref(null)

function handleFileSelect(e) {
  const f = e.target.files[0]
  if (f) importFile.value = f
}
function triggerFileInput() { fileInput.value?.click() }

function handleFileDrop(e) {
  dragOver.value = false
  const f = e.dataTransfer.files[0]
  if (f && (f.name.endsWith('.csv') || f.name.endsWith('.xlsx') || f.name.endsWith('.txt'))) {
    importFile.value = f
  } else {
    ElMessage.warning('请上传 .csv 或 .xlsx 文件')
  }
}
const editId = ref(null)
const selectedIds = ref([])
const categories = ref([])
const brandModels = ref([])
const suppliers = ref([])
const users = ref([])

const query = ref({ keyword: '', status: '', category_id: '', bound: '', expiring: '' })

const form = ref({
  asset_no: '', name: '', category_id: null, brand_model_id: null, supplier_id: null,
  sn: '', purchase_date: '', purchase_price: 0, warranty_expire: '',
  status: 'IN_STOCK', location: '', current_user_id: null, remark: '', config_detail: ''
})

function handleSelectionChange(rows) { selectedIds.value = rows.map(r => r.id) }
function search() { page.value = 1; fetchData() }
function resetSearch() { query.value = { keyword: '', status: '', category_id: '', bound: '', expiring: '' }; page.value = 1; fetchData() }
function clearMineMode() { router.push('/assets') }

async function fetchData() {
  loading.value = true
  try {
    const params = { page: page.value, pageSize: pageSize.value, ...query.value }
    Object.keys(params).forEach(k => { if (!params[k]) delete params[k] })
    if (mineMode.value && auth.user?.id) {
      params.user_scope = auth.user.id
    }
    // 普通用户在「资产查询」下必须输入关键词才查询（不暴露他人全部资产，仅按关键词检索）
    if (!auth.isAdmin && !mineMode.value && !query.value.keyword) {
      list.value = []
      total.value = 0
      loading.value = false
      return
    }
    const r = await getAssets(params)
    if (r.code === 200) { list.value = r.data.list; total.value = r.data.total }
  } catch (e) { ElMessage.error('加载失败') }
  loading.value = false
}

async function loadOptions() {
  try {
    const [cr, br, sr, ur] = await Promise.all([
      getCategories(), getBrandModels(), getSuppliers({ pageSize: 200 }), getUsers({ pageSize: 200, issuable: 1 })
    ])
    if (cr.code === 200) categories.value = cr.data.list
    if (br.code === 200) brandModels.value = br.data.list
    if (sr.code === 200) suppliers.value = sr.data.list
    if (ur.code === 200) users.value = ur.data.list
  } catch (e) {}
}

function resetForm() {
  form.value = { asset_no: '', name: '', category_id: null, brand_model_id: null, supplier_id: null, sn: '', purchase_date: '', purchase_price: 0, warranty_expire: '', status: 'IN_STOCK', location: '', current_user_id: null, remark: '', config_detail: '' }
  editId.value = null
}

function editAsset(row) {
  editId.value = row.id
  form.value = { ...row }
  showAdd.value = true
}

async function handleSave() {
  if (!form.value.name) { ElMessage.warning('请输入资产名称'); return }
  if (!form.value.asset_no) { ElMessage.warning('请输入资产编号'); return }
  saving.value = true
  try {
    if (editId.value) {
      // 编辑时传递操作者信息和变更摘要
      const data = { ...form.value, user_id: auth.user?.id, operator_name: auth.userName, change_summary: '管理员编辑资产信息' }
      const r = await updateAsset(editId.value, data)
      if (r.code === 200) { ElMessage.success('更新成功'); showAdd.value = false; fetchData() }
      else { ElMessage.error(r.message) }
    } else {
      const r = await createAsset(form.value)
      if (r.code === 200) { ElMessage.success('新增成功'); showAdd.value = false; fetchData() }
      else { ElMessage.error(r.message) }
    }
  } catch (e) { ElMessage.error('操作失败') }
  saving.value = false
}

function handleDelete(row) {
  ElMessageBox.confirm(`确认删除资产「${row.name}」？`, '警告', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }).then(async () => {
    try {
      const r = await deleteAsset(row.id)
      if (r.code === 200) { ElMessage.success('删除成功'); fetchData() }
    } catch (e) { ElMessage.error('删除失败') }
  }).catch(() => {})
}

async function handleBatchDelete() {
  if (selectedIds.value.length === 0) { ElMessage.warning('请先选择要删除的资产'); return }
  ElMessageBox.confirm(`确认删除选中的 ${selectedIds.value.length} 条资产？此操作不可恢复！`, '警告', {
    confirmButtonText: '确认删除', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger'
  }).then(async () => {
    try {
      const r = await api.post('/assets/batch-delete', { ids: selectedIds.value })
      if (r.data.code === 200) { ElMessage.success(r.data.message); selectedIds.value = []; fetchData() }
      else { ElMessage.error(r.data.message) }
    } catch (e) { ElMessage.error('批量删除失败') }
  }).catch(() => {})
}

async function handleImport() {
  if (importTab.value === 'csv') {
    if (!importFile.value) { ElMessage.warning('请先选择 CSV 文件'); return }
    importing.value = true
    try {
      const file = importFile.value
      const isXLSX = file.name.endsWith('.xlsx')
      if (isXLSX) {
        // xlsx → 读为 ArrayBuffer，转 base64 发送
        const buf = await file.arrayBuffer()
        const bytes = new Uint8Array(buf)
        let binary = ''
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
        const base64 = btoa(binary)
        const r = await batchImportAssetsCSV(null, base64)
        if (r.code === 200) { ElMessage.success(r.message); if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join('；')); showImport.value = false; importFile.value = null; fetchData() }
        else { ElMessage.error(r.message) }
      } else {
        const text = await file.text()
        const r = await batchImportAssetsCSV(text)
        if (r.code === 200) { ElMessage.success(r.message); if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join('；')); showImport.value = false; importFile.value = null; fetchData() }
        else { ElMessage.error(r.message) }
      }
    } catch (e) { ElMessage.error('导入失败: ' + (e.message || '')) }
    importing.value = false; return
  }
    if (!importJSON.value.trim()) { ElMessage.warning('请粘贴 JSON 数据'); return }
    let assets;
    try { assets = JSON.parse(importJSON.value) } catch (e) { ElMessage.error('JSON 格式错误'); return }
    if (!Array.isArray(assets)) { ElMessage.error('数据必须是数组'); return }
    importing.value = true
    try {
      const r = await api.post('/assets/batch-import', { assets })
      if (r.data.code === 200) {
        ElMessage.success(r.message)
        if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join('；'))
        showImport.value = false; importJSON.value = ''; fetchData()
      } else { ElMessage.error(r.message) }
    } catch (e) { ElMessage.error('导入失败') }
  importing.value = false
}

function goDetail(row) { router.push('/assets/' + row.id) }

onMounted(() => {
  statusStore.load()
  // 从 URL 参数读取筛选条件（仪表盘等页面跳转过来时）
  if (route.query.status) query.value.status = route.query.status
  if (route.query.expiring === '1') {
    query.value.keyword = ''
    query.value.expiring = '1'
    ElMessage.info('正在筛选30天内即将过保的资产')
  }
  fetchData()
  // 普通用户无新增/编辑弹窗，无需加载分类/品牌型号/供应商/使用人下拉（避免触发无权 403）
  if (auth.isAdmin) loadOptions()
})
</script>
