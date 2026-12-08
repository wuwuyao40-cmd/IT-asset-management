<template>
  <div>
    <el-card>
      <template #header>
        <div style="display:flex;align-items:center;justify-content:space-between">
          <span style="font-weight:600">回收站</span>
          <div style="display:flex;gap:8px">
            <el-select v-model="filterTable" placeholder="按表筛选" clearable style="width:160px" @change="fetchData">
              <el-option v-for="t in tables" :key="t.table_name" :label="t.table_name+' ('+t.count+')'" :value="t.table_name" />
            </el-select>
            <el-button type="danger" size="small" @click="handleClearAll" :disabled="list.length === 0">
              <el-icon><Delete /></el-icon>清空回收站
            </el-button>
            <el-button @click="fetchData" :icon="Refresh">刷新</el-button>
          </div>
        </div>
      </template>
      <el-alert title="回收站仅管理员可见，可查看已删除记录并选择还原" type="info" show-icon :closable="false" style="margin-bottom:16px" />
      <el-table :data="list" stripe v-loading="loading" max-height="520">
        <el-table-column type="index" label="#" width="50" align="center" />
        <el-table-column prop="table_name" label="来源表" width="120">
          <template #default="{row}">
            <el-tag>{{ tableLabel[row.table_name] || row.table_name }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="record_id" label="原ID" width="60" align="center" />
        <el-table-column label="删除内容" min-width="300">
          <template #default="{row}">
            <div style="font-size:13px;line-height:1.6">
              {{ formatRecord(row.record_data, row.table_name) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="deleted_by_name" label="删除人" width="90" />
        <el-table-column label="删除时间" width="150">
          <template #default="{row}">{{ row.deleted_at }}</template>
        </el-table-column>
        <el-table-column label="状态" width="80">
          <template #default="{row}">
            <el-tag v-if="row.restored_at" type="success" size="small">已还原</el-tag>
            <el-tag v-else type="warning" size="small">待还原</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="100" fixed="right">
          <template #default="{row}">
            <el-button v-if="!row.restored_at" type="primary" size="small" @click="handleRestore(row)">还原</el-button>
            <el-tag v-else type="info" size="small">已还原</el-tag>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="list.length === 0 && !loading" style="text-align:center;padding:50px;color:#909399">
        <el-icon :size="48" color="#d9d9d9"><DeleteFilled /></el-icon>
        <p style="margin-top:12px">回收站为空，没有已删除的记录</p>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '../store/auth.js'
import api from '../api/index.js'

const auth = useAuthStore()
const loading = ref(false)
const list = ref([])
const tables = ref([])
const filterTable = ref('')

const tableLabel = {
  users: '用户',
  categories: '分类',
  departments: '部门',
  suppliers: '供应商',
  brand_models: '品牌型号',
  maintenance_records: '维护记录',
  assets: '资产'
}

function formatRecord(data, table) {
  try {
    const obj = typeof data === 'string' ? JSON.parse(data) : data
    // 根据不同类型显示关键字段
    const name = obj.name || obj.asset_no || obj.brand + ' ' + obj.model || obj.id
    const extra = obj.email || obj.phone || obj.sn || ''
    return `${name}${extra ? ' | ' + extra : ''}`
  } catch { return data }
}

async function fetchData() {
  loading.value = true
  try {
    let url = '/recycle-bin'
    if (filterTable.value) url += '?table=' + filterTable.value
    const res = await api.get(url)
    const d = res.data
    if (d.code === 200) list.value = d.data.list
  } catch (e) { ElMessage.error('加载失败') }
  loading.value = false
}

async function loadTables() {
  try {
    const res = await api.get('/recycle-bin/tables')
    const d = res.data
    if (d.code === 200) tables.value = d.data.list
  } catch (e) {}
}

async function handleRestore(row) {
  ElMessageBox.confirm(`确认还原此记录？`, '还原确认', { confirmButtonText: '还原', cancelButtonText: '取消', type: 'info' }).then(async () => {
    try {
      const res = await api.post(`/recycle-bin/${row.id}/restore`, { user_id: auth.user?.id })
      const d = res.data
      if (d.code === 200) { ElMessage.success(d.message); fetchData(); loadTables() }
      else { ElMessage.error(d.message) }
    } catch (e) { ElMessage.error('还原失败') }
  }).catch(() => {})
}

async function handleClearAll() {
  ElMessageBox.confirm('确认清空回收站？所有记录将永久删除无法恢复！', '警告', {
    confirmButtonText: '确认清空', cancelButtonText: '取消', type: 'warning', confirmButtonClass: 'el-button--danger'
  }).then(async () => {
    try {
      const res = await api.delete('/recycle-bin')
      const d = res.data
      if (d.code === 200) { ElMessage.success(d.message); fetchData(); loadTables() }
    } catch (e) { ElMessage.error('清空失败') }
  }).catch(() => {})
}

onMounted(() => { fetchData(); loadTables() })
</script>
