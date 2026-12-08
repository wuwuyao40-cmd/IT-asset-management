<template>
  <div v-loading="loading">
    <el-button size="small" @click="$router.back()" :icon="ArrowLeft" style="margin-bottom:16px">返回</el-button>

    <el-descriptions v-if="asset" title="资产详情" :column="3" border>
      <el-descriptions-item label="资产编号" :span="1">{{ asset.asset_no }}</el-descriptions-item>
      <el-descriptions-item label="资产名称" :span="1">{{ asset.name }}</el-descriptions-item>
      <el-descriptions-item label="状态" :span="1">
        <div style="display:flex;align-items:center;gap:6px">
          <el-tag :color="statusStore.hexOf(asset.status)" effect="dark" size="small">{{ statusStore.labelOf(asset.status) }}</el-tag>
          <el-button v-if="isAdmin" link type="primary" size="small" @click="showStatusEdit = true">更改状态</el-button>
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="分类">{{ asset.category_name }}</el-descriptions-item>
      <el-descriptions-item label="品牌型号">{{ asset.brand }} {{ asset.model }}</el-descriptions-item>
      <el-descriptions-item label="序列号">{{ asset.sn }}</el-descriptions-item>
      <el-descriptions-item label="供应商">{{ asset.supplier_name }}</el-descriptions-item>
      <el-descriptions-item label="购入日期">{{ asset.purchase_date }}</el-descriptions-item>
      <el-descriptions-item label="购入价格">¥{{ asset.purchase_price }}</el-descriptions-item>
      <el-descriptions-item label="保修到期">{{ asset.warranty_expire || '无' }}</el-descriptions-item>
      <el-descriptions-item label="存放位置">{{ asset.location || '未指定' }}</el-descriptions-item>
      <el-descriptions-item label="使用人">{{ asset.current_user_name || '未分配' }}</el-descriptions-item>
      <el-descriptions-item label="部门">{{ asset.department_name || '-' }}</el-descriptions-item>
      <el-descriptions-item v-if="asset.parent" label="所属主机">
        <div style="display:flex;align-items:center;gap:8px">
          <el-link type="primary" :underline="false" @click="$router.push('/assets/' + asset.parent.id)">{{ asset.parent.asset_no }} {{ asset.parent.name }}</el-link>
          <el-button v-if="isAdmin" link type="danger" size="small" @click="handleUnbind">解除绑定</el-button>
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="配置信息" :span="3">
        <pre style="background:#f5f7fa;padding:8px;border-radius:4px;font-size:12px;margin:0">{{ formatSpecs(asset.specs) }}</pre>
      </el-descriptions-item>
      <el-descriptions-item v-if="asset.config_detail" label="配置详情" :span="3">
        <pre style="background:#e6f7ff;padding:8px;border-radius:4px;font-size:12px;margin:0;white-space:pre-wrap">{{ asset.config_detail }}</pre>
      </el-descriptions-item>
      <el-descriptions-item label="备注" :span="3">{{ asset.remark || '无' }}</el-descriptions-item>
    </el-descriptions>

    <!-- 绑定配件（主机形态：本资产为父级，展示名下配件） -->
    <div v-if="!asset.parent" class="chart-container" style="margin-top:20px">
      <div class="chart-title" style="display:flex;align-items:center;justify-content:space-between">
        <span>绑定配件</span>
        <span style="font-size:12px;font-weight:400;color:#909399">共 {{ (asset.children || []).length }} 个 · 绑定期间状态跟随主机</span>
      </div>
      <div v-if="(asset.children || []).length === 0" style="text-align:center;padding:24px;color:#909399;font-size:14px">
        暂无绑定配件
        <div style="margin-top:12px">
          <el-button v-if="isAdmin" type="primary" size="small" @click="showBindDialog = true">添加配件</el-button>
        </div>
      </div>
      <div v-else>
        <div v-for="ch in asset.children" :key="ch.id" class="bind-item">
          <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
            <el-link type="primary" :underline="false" style="font-weight:600;white-space:nowrap" @click="$router.push('/assets/' + ch.id)">{{ ch.asset_no }}</el-link>
            <span class="text-ellipsis">{{ ch.name }}</span>
            <span v-if="ch.sn" style="color:#909399;font-size:12px">{{ ch.sn }}</span>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <el-tag :color="statusStore.hexOf(ch.status)" effect="dark" size="small">{{ statusStore.labelOf(ch.status) }}</el-tag>
            <el-button v-if="isAdmin" link type="danger" size="small" @click="handleUnbindChild(ch)">解绑</el-button>
          </div>
        </div>
        <div v-if="isAdmin" style="margin-top:12px;text-align:right">
          <el-button type="primary" size="small" @click="showBindDialog = true">添加配件</el-button>
        </div>
      </div>
    </div>

    <!-- 操作日志时间线 -->
    <div class="chart-container" style="margin-top:20px">
      <div class="chart-title">操作日志</div>
      <div v-if="transactions.length === 0" style="text-align:center;padding:24px;color:#909399;font-size:14px">暂无操作记录</div>
      <div v-else class="timeline">
        <div v-for="(tx, idx) in transactions" :key="tx.id" class="timeline-item">
          <div class="timeline-dot" :style="{ background: txDotColor[tx.type] || '#409eff' }"></div>
          <div v-if="idx !== transactions.length - 1" class="timeline-line"></div>
          <div class="timeline-content">
            <div class="timeline-header">
              <el-tag :type="txColor[tx.type]" size="small" effect="dark" style="font-weight:600">{{ txLabel[tx.type] }}</el-tag>
              <span class="timeline-time">{{ tx.created_at }}</span>
            </div>
            <div class="timeline-body">
              <span v-if="tx.user_name" class="timeline-user"><el-icon><User /></el-icon> {{ tx.user_name }}</span>
              <span v-if="tx.user_name && tx.remark" style="margin:0 6px;color:#d9d9d9">|</span>
              <span v-if="tx.department_name" class="timeline-dept">{{ tx.department_name }}</span>
              <span v-if="tx.trans_status" style="color:#909399;font-size:12px"> · {{ tx.trans_status === 'DAMAGED' ? '损坏' : tx.trans_status === 'LOST' ? '丢失' : '正常' }}</span>
            </div>
            <div v-if="tx.remark" class="timeline-remark">{{ tx.remark }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 更改状态弹窗 -->
    <el-dialog v-model="showStatusEdit" title="更改资产状态" width="400px" @close="statusForm.newStatus = ''">      <el-form label-width="100px" size="small">
        <el-form-item label="当前状态">
          <el-tag :color="statusStore.hexOf(asset.status)" effect="dark" size="small">{{ statusStore.labelOf(asset.status) }}</el-tag>
        </el-form-item>
        <el-form-item label="新状态" required>
          <el-select v-model="statusForm.newStatus" placeholder="选择新状态" style="width:100%">
            <el-option v-for="s in statusStore.options" :key="s.value" :label="s.label" :value="s.value" :disabled="s.value === asset.status" />
          </el-select>
        </el-form-item>
        <el-form-item label="变更说明">
          <el-input v-model="statusForm.remark" type="textarea" :rows="2" placeholder="如：维修完成、报废登记等" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showStatusEdit = false">取消</el-button>
        <el-button type="primary" @click="handleStatusChange" :loading="statusSaving" :disabled="!statusForm.newStatus">确认更改</el-button>
      </template>
    </el-dialog>

    <!-- 添加配件绑定弹窗 -->
    <el-dialog v-model="showBindDialog" :title="`添加配件到 ${asset.asset_no}`" width="560px" @close="bindForm = { keyword: '', selected: null }">
      <el-input v-model="bindForm.keyword" placeholder="搜索未绑定配件（名称 / 资产编号 / SN）" clearable style="margin-bottom:12px" @input="loadCandidates" />
      <div v-loading="candidateLoading" style="min-height:80px">
        <div v-if="candidates.length === 0" style="text-align:center;padding:24px;color:#909399;font-size:14px">
          {{ bindForm.keyword ? '没有匹配的未绑定配件' : '暂无未绑定配件（所有配件均已绑定到主机）' }}
        </div>
        <div v-else>
          <div v-for="c in candidates" :key="c.id" class="bind-item" :class="{ 'bind-item-active': bindForm.selected === c.id }"
            style="cursor:pointer" @click="bindForm.selected = bindForm.selected === c.id ? null : c.id">
            <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
              <span style="font-weight:600;white-space:nowrap">{{ c.asset_no }}</span>
              <span class="text-ellipsis">{{ c.name }}</span>
              <span style="color:#909399;font-size:12px">{{ c.category_name }}</span>
            </div>
            <el-tag :color="statusStore.hexOf(c.status)" effect="dark" size="small">{{ statusStore.labelOf(c.status) }}</el-tag>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="showBindDialog = false">取消</el-button>
        <el-button type="primary" :loading="bindSaving" :disabled="!bindForm.selected" @click="handleBind">绑定所选配件</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import api, { getAsset, bindAsset, unbindAsset } from '../api/index.js'
import { useAuthStore } from '../store/auth.js'
import { useStatusStore } from '../store/status.js'

const route = useRoute()
const auth = useAuthStore()
const statusStore = useStatusStore()
const isAdmin = auth.isAdmin
const loading = ref(false)
const asset = ref(null)
const transactions = ref([])
const showStatusEdit = ref(false)
const statusSaving = ref(false)
const statusForm = ref({ newStatus: '', remark: '' })
const showBindDialog = ref(false)
const bindSaving = ref(false)
const bindForm = ref({ keyword: '', selected: null })
const candidates = ref([])
const candidateLoading = ref(false)

// 加载未绑定配件候选（复用资产列表接口 bound=0）
async function loadCandidates() {
  candidateLoading.value = true
  try {
    const params = { page: 1, pageSize: 20, bound: 0 }
    if (bindForm.value.keyword) params.keyword = bindForm.value.keyword
    const r = await api.get('/assets', { params })
    if (r.data.code === 200) candidates.value = (r.data.data.list || []).filter(c => c.id !== asset.value.id)
    else candidates.value = []
  } catch (e) { candidates.value = [] }
  candidateLoading.value = false
}

async function handleBind() {
  if (!bindForm.value.selected) return
  bindSaving.value = true
  try {
    const r = await bindAsset(bindForm.value.selected, route.params.id)
    if (r.code === 200) {
      ElMessage.success(r.message)
      showBindDialog.value = false
      const r2 = await getAsset(route.params.id)
      if (r2.code === 200) { asset.value = r2.data; transactions.value = r2.data.transactions || [] }
    } else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('绑定失败') }
  bindSaving.value = false
}

async function handleUnbind() {
  const parentNo = asset.value.parent?.asset_no || ''
  const { ElMessageBox } = await import('element-plus')
  try {
    await ElMessageBox.confirm(`确认解除与主机「${parentNo}」的绑定？解绑后配件状态保持不变。`, '解除绑定', {
      confirmButtonText: '解除绑定', cancelButtonText: '取消', type: 'warning'
    })
  } catch { return }
  try {
    const r = await unbindAsset(route.params.id, `解除与 ${parentNo} 的绑定`)
    if (r.code === 200) {
      ElMessage.success(r.message)
      const r2 = await getAsset(route.params.id)
      if (r2.code === 200) { asset.value = r2.data; transactions.value = r2.data.transactions || [] }
    } else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('解绑失败') }
}

async function handleUnbindChild(ch) {
  const { ElMessageBox } = await import('element-plus')
  try {
    await ElMessageBox.confirm(`确认解除配件「${ch.name}」的绑定？解绑后配件状态保持不变。`, '解除绑定', {
      confirmButtonText: '解除绑定', cancelButtonText: '取消', type: 'warning'
    })
  } catch { return }
  try {
    const r = await unbindAsset(ch.id, `解除与 ${asset.value.asset_no} 的绑定`)
    if (r.code === 200) {
      ElMessage.success(r.message)
      const r2 = await getAsset(route.params.id)
      if (r2.code === 200) { asset.value = r2.data; transactions.value = r2.data.transactions || [] }
    } else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('解绑失败') }
}

const txColor = { CHECK_IN: 'success', CHECK_OUT: 'warning', RETURN: 'info', MAINTENANCE: 'danger', SCRAP: 'danger', EDIT: 'primary' }
const txLabel = { CHECK_IN: '入库', CHECK_OUT: '出库', RETURN: '归还', MAINTENANCE: '维修', SCRAP: '报废', EDIT: '编辑' }
const txDotColor = { CHECK_IN: '#67c23a', CHECK_OUT: '#e6a23c', RETURN: '#909399', MAINTENANCE: '#f56c6c', SCRAP: '#f56c6c', EDIT: '#409eff' }

function formatSpecs(specs) {
  if (!specs) return '无'
  // 兼容历史数据：specs 可能被多次 JSON.stringify 嵌套，循环解析直到不再是字符串
  let v = specs
  if (typeof v === 'string') {
    let guard = 0
    while (typeof v === 'string' && guard < 20) {
      try { v = JSON.parse(v) } catch { break }
      guard++
    }
  }
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    const lines = Object.entries(v).map(([k, val]) => `${k}: ${val}`)
    return lines.length ? lines.join('\n') : '无'
  }
  if (Array.isArray(v)) {
    const lines = v.map((item) => (typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item)))
    return lines.length ? lines.join('\n') : '无'
  }
  const out = typeof v === 'string' ? v : JSON.stringify(v)
  return out || '无'
}

async function handleStatusChange() {
  if (!statusForm.value.newStatus) return
  statusSaving.value = true
  try {
    const remark = statusForm.value.remark || '管理员更改状态为 ' + statusStore.labelOf(statusForm.value.newStatus)
    const r = await api.put('/assets/' + route.params.id, {
      status: statusForm.value.newStatus,
      user_id: auth.user?.id,
      operator_name: auth.userName,
      change_summary: remark
    })
    const d = r.data
    if (d.code === 200) {
      ElMessage.success('状态已更改为 ' + statusStore.labelOf(statusForm.value.newStatus))
      showStatusEdit.value = false
      // 刷新页面数据
      const r = await getAsset(route.params.id)
      if (r.code === 200) { asset.value = r.data; transactions.value = r.data.transactions || [] }
    } else {
      ElMessage.error(d.message)
    }
  } catch (e) { ElMessage.error('更改失败') }
  statusSaving.value = false
}

onMounted(async () => {
  statusStore.load()
  loadAsset()
})

// 监听路由参数变化：从配件详情「所属主机」跳转到主机详情（或列表切换资产）时，
// 组件实例被复用，onMounted 不会再次执行，必须在此重新拉取数据
watch(() => route.params.id, () => {
  showStatusEdit.value = false
  showBindDialog.value = false
  loadAsset()
})

async function loadAsset() {
  loading.value = true
  try {
    const r = await getAsset(route.params.id)
    if (r.code === 200) { asset.value = r.data; transactions.value = r.data.transactions || [] }
  } catch (e) { console.error(e) }
  loading.value = false
}
</script>

<style scoped>
.chart-container { border: 1px solid #ebeef5; border-radius: 4px; padding: 20px; }
.chart-title { font-size: 16px; font-weight: 600; color: #303133; margin-bottom: 16px; }

.timeline { position: relative; padding-left: 20px; }
.timeline-item { position: relative; padding-bottom: 20px; }
.timeline-item:last-child { padding-bottom: 0; }
.timeline-dot {
  position: absolute; left: -20px; top: 4px;
  width: 12px; height: 12px; border-radius: 50%;
  border: 2px solid #fff; box-shadow: 0 0 0 2px currentColor;
  z-index: 1;
}
.timeline-line {
  position: absolute; left: -15px; top: 16px;
  width: 2px; bottom: 0;
  background: #e4e7ed;
}
.timeline-content { background: #f5f7fa; border-radius: 6px; padding: 10px 14px; }
.timeline-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.timeline-time { font-size: 12px; color: #909399; }
.timeline-body { font-size: 13px; color: #606266; display: flex; align-items: center; flex-wrap: wrap; }
.timeline-user { display: inline-flex; align-items: center; gap: 2px; }
.timeline-remark { margin-top: 4px; font-size: 12px; color: #606266; background: #fff; padding: 4px 8px; border-radius: 3px; border-left: 3px solid #409eff; }

.bind-item {
  display: flex; align-items: center; gap: 10px;
  background: #f5f7fa; border-radius: 6px; padding: 9px 12px; margin-bottom: 8px;
  font-size: 13px; border: 1px solid transparent;
}
.bind-item:last-child { margin-bottom: 0; }
.bind-item-active { border-color: #409eff; background: #ecf5ff; }
.text-ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
