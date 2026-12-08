<template>
  <div v-loading="loading">
    <div class="table-toolbar">
      <div style="display:flex;gap:8px;align-items:center">
        <el-button type="primary" @click="showAdd = true">
          <el-icon><Plus /></el-icon>新增状态
        </el-button>
        <el-button @click="refresh" :icon="Refresh">刷新</el-button>
      </div>
      <span style="font-size:13px;color:#909399">共 {{ statusStore.options.length }} 个状态</span>
    </div>

    <el-table :data="statusStore.options" stripe style="width:100%;margin-top:12px">
      <el-table-column prop="label" label="名称" width="160" />
      <el-table-column prop="value" label="状态值" width="160">
        <template #default="{ row }"><code style="background:#f5f7fa;padding:2px 6px;border-radius:4px">{{ row.value }}</code></template>
      </el-table-column>
      <el-table-column label="标签颜色" width="140">
        <template #default="{ row }"><el-tag :color="statusStore.hexOf(row.value)" effect="dark" size="small">{{ row.label }}</el-tag></template>
      </el-table-column>
      <el-table-column label="类型" width="120">
        <template #default="{ row }">
          <el-tag v-if="row.is_system" type="warning" size="small" effect="plain">系统内置</el-tag>
          <el-tag v-else type="info" size="small" effect="plain">自定义</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="handleEdit(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)" :disabled="row.is_system">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-alert type="info" :closable="false" style="margin-top:16px" show-icon
      title="说明：系统内置状态（在库/在用/维修中/报废/闲置）不可删除，但可编辑名称与颜色；自定义状态若正被资产使用则无法删除。修改后全站状态下拉与标签实时生效。" />

    <!-- 新增状态弹窗 -->
    <el-dialog v-model="showAdd" title="新增状态" width="420px" @close="resetForm">
      <el-form :model="form" label-width="90px" size="small">
        <el-form-item label="状态值" required>
          <el-input v-model="form.value" placeholder="如 IDLE，字母/数字/下划线" @input="form.value = form.value.toUpperCase()" />
        </el-form-item>
        <el-form-item label="名称" required>
          <el-input v-model="form.label" placeholder="如 闲置" />
        </el-form-item>
        <el-form-item label="标签颜色">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <el-color-picker v-model="form.color" :predefine="['#409eff','#67c23a','#e6a23c','#f56c6c','#909399','#9254de','#13c2c2']" />
            <el-tag v-if="form.color" :color="form.color" effect="dark" size="small">当前颜色</el-tag>
            <span style="font-size:12px;color:#909399">点色块选预设，或自定义任意颜色</span>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showAdd = false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 编辑状态弹窗 -->
    <el-dialog v-model="showEdit" title="编辑状态" width="420px" @close="resetEdit">
      <el-form :model="editForm" label-width="90px" size="small">
        <el-form-item label="状态值">
          <el-input :model-value="editForm.value" disabled />
          <span style="font-size:12px;color:#909399">状态值不可修改（影响历史资产）</span>
        </el-form-item>
        <el-form-item label="名称" required>
          <el-input v-model="editForm.label" />
        </el-form-item>
        <el-form-item label="标签颜色">
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <el-color-picker v-model="editForm.color" :predefine="['#409eff','#67c23a','#e6a23c','#f56c6c','#909399','#9254de','#13c2c2']" />
            <el-tag v-if="editForm.color" :color="editForm.color" effect="dark" size="small">当前颜色</el-tag>
            <span style="font-size:12px;color:#909399">点色块选预设，或自定义任意颜色</span>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showEdit = false">取消</el-button>
        <el-button type="primary" @click="handleUpdate" :loading="saving">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useStatusStore } from '../store/status.js'

const statusStore = useStatusStore()
const loading = ref(false)
const saving = ref(false)
const showAdd = ref(false)
const showEdit = ref(false)
const form = ref({ value: '', label: '', color: '#409eff' })
const editForm = ref({ id: null, value: '', label: '', color: '#409eff' })

function resetForm() { form.value = { value: '', label: '', color: '#409eff' } }
function resetEdit() { editForm.value = { id: null, value: '', label: '', color: '#409eff' } }

async function refresh() {
  loading.value = true
  await statusStore.load()
  loading.value = false
}

async function handleSave() {
  if (!form.value.value) { ElMessage.warning('请输入状态值'); return }
  if (!form.value.label) { ElMessage.warning('请输入名称'); return }
  saving.value = true
  try {
    const r = await statusStore.add({ ...form.value })
    if (r && r.code === 200) { ElMessage.success('状态已添加'); showAdd.value = false }
    else { ElMessage.error(r?.message || '添加失败') }
  } catch (e) { ElMessage.error('添加失败') }
  saving.value = false
}

function handleEdit(row) {
  editForm.value = {
    id: row.id,
    value: row.value,
    label: row.label,
    // 颜色统一转成 hex，保证取色器正确回显（库里可能存的是 primary 等类型）
    color: statusStore.hexOf(row.value)
  }
  showEdit.value = true
}

async function handleUpdate() {
  if (!editForm.value.label) { ElMessage.warning('请输入名称'); return }
  saving.value = true
  try {
    const r = await statusStore.update(editForm.value.id, {
      label: editForm.value.label,
      color: editForm.value.color
    })
    if (r && r.code === 200) { ElMessage.success('状态已更新'); showEdit.value = false }
    else { ElMessage.error(r?.message || '更新失败') }
  } catch (e) { ElMessage.error('更新失败') }
  saving.value = false
}

function handleDelete(row) {
  ElMessageBox.confirm(`确认删除状态「${row.label}」？`, '警告', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }).then(async () => {
    try {
      const r = await statusStore.remove(row.id)
      if (r && r.code === 200) { ElMessage.success('删除成功'); await statusStore.load() }
      else { ElMessage.error(r?.message || '删除失败') }
    } catch (e) { ElMessage.error('删除失败') }
  }).catch(() => {})
}

onMounted(() => { refresh() })
</script>

<style scoped>
.table-toolbar { display:flex;justify-content:space-between;align-items:center }
</style>
