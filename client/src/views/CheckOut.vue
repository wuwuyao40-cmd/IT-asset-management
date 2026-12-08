<template>
  <div>
    <el-card>
      <template #header><span style="font-weight:600">出库领用</span></template>
      <el-alert title="选择一台在库状态的资产，分配给使用人" type="info" show-icon :closable="false" style="margin-bottom:20px" />

      <el-form :model="form" label-width="120px" size="small">
        <el-form-item label="选择资产" required>
          <el-select v-model="form.asset_id" filterable style="width:100%" placeholder="搜索资产编号或名称...">
            <el-option v-for="a in stockAssets" :key="a.id" :label="`${a.asset_no} - ${a.name}${a.sn ? ' (SN:'+a.sn+')' : ''}`" :value="a.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="使用人" required>
          <el-select v-model="form.user_id" filterable style="width:100%" placeholder="选择使用人...">
            <el-option v-for="u in users" :key="u.id" :label="`${u.name}${u.department_name ? ' ('+u.department_name+')' : ''}`" :value="u.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="预计归还">
          <el-input v-model="form.expected_return_date" placeholder="选填，如 2025-12-31" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" placeholder="领用原因等" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSubmit" :loading="saving">确认出库</el-button>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { getAssets, getUsers, checkoutAsset } from '../api/index.js'
import { useAuthStore } from '../store/auth.js'
const auth = useAuthStore()

const saving = ref(false)
const stockAssets = ref([])
const users = ref([])
const form = ref({ asset_id: null, user_id: null, expected_return_date: '', remark: '', operator_name: auth.userName })

async function handleSubmit() {
  if (!form.value.asset_id) { ElMessage.warning('请选择资产'); return }
  if (!form.value.user_id) { ElMessage.warning('请选择使用人'); return }
  saving.value = true
  try {
    const r = await checkoutAsset(form.value)
    if (r.code === 200) { ElMessage.success('出库成功！'); form.value = { asset_id: null, user_id: null, expected_return_date: '', remark: '', operator_name: auth.userName }; loadAssets() }
    else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('操作失败') }
  saving.value = false
}

async function loadAssets() {
  const r = await getAssets({ pageSize: 200, status: 'IN_STOCK' })
  if (r.code === 200) stockAssets.value = r.data.list
}
async function loadUsers() {
  // issuable=1：仅拉取在职且启用人员，离职/禁用不出现在出库下拉（合并离职管理需求）
  const r = await getUsers({ pageSize: 200, issuable: 1 })
  if (r.code === 200) users.value = r.data.list
}
onMounted(() => { loadAssets(); loadUsers() })
</script>
