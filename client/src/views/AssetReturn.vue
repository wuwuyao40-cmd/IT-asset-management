<template>
  <div>
    <!-- 顶部：筛选区 -->
    <el-card>
      <template #header><span style="font-weight:600"><el-icon style="vertical-align:-2px;margin-right:4px"><Search /></el-icon>筛选在用资产</span></template>
      <el-form :model="filter" size="small" label-width="80px">
        <el-row :gutter="16">
          <el-col :span="8">
            <el-form-item label="使用人">
              <el-select v-model="filter.user_id" filterable remote :remote-method="searchUsers" :loading="searching" style="width:100%" placeholder="输入姓名搜索..." clearable @clear="search">
                <el-option v-for="u in userList" :key="u.id" :label="`${u.name} ${u.department_name ? '('+u.department_name+')' : ''}`" :value="u.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="资产编号">
              <el-input v-model="filter.asset_no" placeholder="如 IT-2026..." clearable @clear="search" />
            </el-form-item>
          </el-col>
          <el-col :span="6">
            <el-form-item label="序列号 SN">
              <el-input v-model="filter.sn" placeholder="输入 SN 号..." clearable @clear="search" />
            </el-form-item>
          </el-col>
          <el-col :span="4">
            <el-button type="primary" @click="search" :icon="Search">搜索</el-button>
            <el-button @click="resetFilter">重置</el-button>
          </el-col>
        </el-row>
      </el-form>
    </el-card>

    <!-- 底部：资产列表 + 归还弹窗 -->
    <el-card style="margin-top:16px">
      <template #header>
        <div style="display:flex;align-items:center;justify-content:space-between">
          <span style="font-weight:600">在用资产列表</span>
          <el-tag type="success" size="small">{{ list.length }} 台</el-tag>
        </div>
      </template>
      <el-table :data="list" stripe v-loading="loading" size="small" max-height="480">
        <el-table-column type="index" label="#" width="45" align="center" />
        <el-table-column prop="asset_no" label="资产编号" width="150" />
        <el-table-column prop="name" label="资产名称" min-width="160" />
        <el-table-column prop="category_name" label="分类" width="90" />
        <el-table-column label="品牌型号" width="140">
          <template #default="{row}">{{ row.brand }} {{ row.model }}</template>
        </el-table-column>
        <el-table-column prop="sn" label="序列号" width="130" />
        <el-table-column prop="current_user_name" label="使用人" width="100" />
        <el-table-column prop="location" label="位置" width="110" />
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{row}">
            <el-button type="primary" size="small" @click="openReturn(row)">归还</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="list.length === 0 && !loading" style="text-align:center;padding:40px;color:#909399;font-size:14px">
        没有找到匹配的在用资产，请调整筛选条件
      </div>
    </el-card>

    <!-- 归还弹窗 -->
    <el-dialog v-model="showReturn" title="资产归还" width="450px">
      <div v-if="selectedAsset" style="margin-bottom:16px">
        <el-descriptions :column="2" size="small" border>
          <el-descriptions-item label="资产编号">{{ selectedAsset.asset_no }}</el-descriptions-item>
          <el-descriptions-item label="名称">{{ selectedAsset.name }}</el-descriptions-item>
          <el-descriptions-item label="使用人">{{ selectedAsset.current_user_name }}</el-descriptions-item>
          <el-descriptions-item label="序列号">{{ selectedAsset.sn || '-' }}</el-descriptions-item>
        </el-descriptions>
      </div>
      <el-form :model="returnForm" size="small">
        <el-form-item label="归还状态">
          <el-radio-group v-model="returnForm.trans_status">
            <el-radio label="NORMAL"><el-icon color="#67c23a" style="vertical-align:-2px;margin-right:2px"><CircleCheck /></el-icon>正常归还</el-radio>
            <el-radio label="DAMAGED"><el-icon color="#e6a23c" style="vertical-align:-2px;margin-right:2px"><Warning /></el-icon>有损坏</el-radio>
            <el-radio label="LOST"><el-icon color="#f56c6c" style="vertical-align:-2px;margin-right:2px"><CircleClose /></el-icon>丢失</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="returnForm.remark" type="textarea" :rows="2" placeholder="归还说明..." />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showReturn = false">取消</el-button>
        <el-button type="primary" @click="handleReturn" :loading="saving">确认归还</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { getAssets, returnAsset as doReturn, getUsers } from '../api/index.js'

const loading = ref(false)
const searching = ref(false)
const saving = ref(false)
const list = ref([])
const userList = ref([])
const showReturn = ref(false)
const selectedAsset = ref(null)
const returnForm = ref({ trans_status: 'NORMAL', remark: '' })

const filter = ref({ user_id: null, asset_no: '', sn: '' })

async function searchUsers(query) {
  if (!query) { userList.value = []; return }
  searching.value = true
  try {
    const r = await getUsers({ keyword: query, pageSize: 20 })
    if (r.code === 200) userList.value = r.data.list
  } catch (e) {}
  searching.value = false
}

async function search() {
  loading.value = true
  try {
    const params = { pageSize: 200, status: 'IN_USE' }
    if (filter.value.user_id) params.user_scope = filter.value.user_id
    if (filter.value.asset_no) params.keyword = filter.value.asset_no
    if (filter.value.sn) params.sn = filter.value.sn
    const r = await getAssets(params)
    if (r.code === 200) list.value = r.data.list
  } catch (e) {}
  loading.value = false
}

function resetFilter() {
  filter.value = { user_id: null, asset_no: '', sn: '' }
  search()
}

function openReturn(row) {
  selectedAsset.value = row
  returnForm.value = { trans_status: 'NORMAL', remark: '' }
  showReturn.value = true
}

async function handleReturn() {
  if (!selectedAsset.value) return
  saving.value = true
  try {
    const r = await doReturn({
      asset_id: selectedAsset.value.id,
      trans_status: returnForm.value.trans_status,
      remark: returnForm.value.remark
    })
    if (r.code === 200) {
      ElMessage.success(`「${selectedAsset.value.name}」归还成功！`)
      showReturn.value = false
      selectedAsset.value = null
      search()
    } else {
      ElMessage.error(r.message)
    }
  } catch (e) { ElMessage.error('操作失败') }
  saving.value = false
}

onMounted(search)
</script>
