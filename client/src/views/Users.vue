<template>
  <div>
    <div class="table-toolbar">
      <div>
        <el-button type="primary" @click="showDialog=true"><el-icon><Plus /></el-icon>新增用户</el-button>
        <el-button @click="showImport=true"><el-icon><Upload /></el-icon>批量导入</el-button>
        <el-button @click="exportUsers" :icon="Download">导出</el-button>
        <el-button @click="downloadUserTemplate" :icon="Document">下载模板</el-button>
        <el-button @click="fetchData" :icon="Refresh">刷新</el-button>
      </div>
      <div class="search-bar" style="display:flex;gap:12px;align-items:center">
        <el-radio-group v-model="statusFilter" size="small" @change="search">
          <el-radio-button value="">全部</el-radio-button>
          <el-radio-button value="active">在职</el-radio-button>
          <el-radio-button value="departed">离职</el-radio-button>
        </el-radio-group>
        <el-input v-model="keyword" placeholder="搜索姓名/邮箱/工号" clearable @keyup.enter="search" style="width:220px" />
        <el-select v-model="departmentId" placeholder="全部部门" clearable style="width:160px">
          <el-option v-for="d in departments" :key="d.id" :label="d.name" :value="d.id" />
        </el-select>
        <el-button type="primary" :icon="Search" @click="search">搜索</el-button>
        <el-button :icon="RefreshRight" @click="resetSearch">重置</el-button>
      </div>
    </div>
    <el-table :data="list" stripe v-loading="loading">
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column label="姓名" width="100">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="$router.push('/users/'+row.id)" style="font-weight:600">{{ row.name }}</el-button>
        </template>
      </el-table-column>
      <el-table-column prop="email" label="邮箱" width="180" />
      <el-table-column prop="phone" label="手机" width="120" />
      <el-table-column prop="department_name" label="部门" width="100" />
      <el-table-column prop="job_number" label="工号" width="100" />
      <el-table-column prop="position" label="职位" width="120" />
      <el-table-column label="角色" width="80">
        <template #default="{row}">
          <el-tag :type="row.role === 'admin' ? 'danger' : 'info'" size="small" effect="dark" v-if="row.role === 'admin'">管理员</el-tag>
          <el-tag v-else size="small" type="info" effect="plain">用户</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="asset_count" label="资产数" width="70" align="center" />
      <el-table-column label="状态" width="80">
        <template #default="{row}">
          <el-tag v-if="row.status==='departed'" type="danger" size="small" effect="dark">离职</el-tag>
          <el-tag v-else type="success" size="small" effect="dark">在职</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="授权" width="90">
        <template #default="{row}">
          <template v-if="row.role === 'admin'"><el-tag size="small" type="danger" effect="plain">全部</el-tag></template>
          <template v-else>
            <el-tag v-if="parsePerms(row).length === 0" size="small" type="info" effect="plain">无</el-tag>
            <el-tag v-else size="small" type="success" effect="plain">{{ parsePerms(row).length }} 项</el-tag>
          </template>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="280" fixed="right">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="editRow(row)">编辑</el-button>
          <el-button v-if="row.name!=='admin'" link type="warning" size="small" @click="handleResetPwd(row)">重置密码</el-button>
          <el-button v-if="row.role!=='admin'" link type="success" size="small" @click="openPermDialog(row)">权限</el-button>
          <el-button v-if="row.role!=='admin' && row.status!=='departed'" link type="warning" size="small" @click="openDepartDialog(row)">办理离职</el-button>
          <el-button v-if="row.role!=='admin' && row.status==='departed'" link type="success" size="small" @click="handleReinstate(row)">复职</el-button>
          <el-tooltip v-if="row.asset_count > 0" content="名下有资产，需先归还才能删除" placement="top">
            <span><el-button link type="danger" size="small" disabled>删除</el-button></span>
          </el-tooltip>
          <el-button v-else link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showDialog" :title="editId ? '编辑用户' : '新增用户'" width="500px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="姓名" required><el-input v-model="form.name" /></el-form-item>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="邮箱"><el-input v-model="form.email" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="手机"><el-input v-model="form.phone" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="部门"><el-select v-model="form.department_id" filterable clearable style="width:100%"><el-option v-for="d in departments" :key="d.id" :label="d.name" :value="d.id" /></el-select></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="工号"><el-input v-model="form.job_number" /></el-form-item></el-col>
        </el-row>
        <el-form-item label="职位"><el-input v-model="form.position" /></el-form-item>
        <el-form-item label="初始密码" v-if="!editId" required>
          <el-input v-model="form.password" type="password" show-password autocomplete="new-password" placeholder="至少 8 位，需同时包含字母和数字" />
        </el-form-item>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="角色">
            <el-select v-model="form.role" style="width:100%">
              <el-option label="管理员" value="admin" />
              <el-option label="普通用户" value="user" />
            </el-select>
          </el-form-item></el-col>
          <el-col :span="12"><el-form-item label="状态" v-if="editId">
            <el-tag :type="form.status==='departed' ? 'danger' : 'success'" size="small" effect="dark">{{ form.status==='departed' ? '离职' : '在职' }}</el-tag>
            <span style="font-size:12px;color:#909399;margin-left:8px">变更请使用「办理离职 / 复职」</span>
          </el-form-item></el-col>
        </el-row>
      </el-form>
      <template #footer>
        <el-button @click="showDialog=false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 批量导入弹窗 -->
    <el-dialog v-model="showImport" title="批量导入用户" width="600px">
      <el-tabs v-model="importTab">
        <el-tab-pane name="csv">
          <template #label><el-icon style="vertical-align:-2px;margin-right:4px"><Document /></el-icon>上传 CSV 文件</template>
          <el-alert title="下载模板 → 用 Excel 填数据 → 保存为 CSV 或直接上传 .xlsx 文件" type="info" show-icon :closable="false" style="margin-bottom:12px" />
          <el-alert title="密码列为必填：至少 8 位，需同时包含字母和数字；缺少或不合规的行将被跳过并回传原因" type="warning" show-icon :closable="false" style="margin-bottom:12px" />
          <el-button size="small" @click="downloadUserTemplate" style="margin-bottom:8px"><el-icon style="margin-right:4px"><Download /></el-icon>下载 CSV 模板</el-button>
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
          <el-input v-model="importJSON" type="textarea" :rows="8" placeholder='[{"name":"新用户","password":"Init@2026","email":"new@company.com","department_id":1}]' style="font-family:monospace;font-size:12px" />
        </el-tab-pane>
      </el-tabs>
      <template #footer>
        <el-button @click="downloadUserTemplate">下载模板</el-button>
        <el-button @click="showImport=false">取消</el-button>
        <el-button type="primary" @click="handleImport" :loading="importing" :disabled="!importFile && importTab==='csv'">导入</el-button>
      </template>
    </el-dialog>

    <!-- 权限授予弹窗：管理员逐项勾选授予普通用户细粒度权限 -->
    <el-dialog v-model="permDialog" :title="'权限管理 - ' + permUserName" width="560px">
      <el-alert
        title="勾选即授予该用户对应模块的管理权限（含读写）。管理员始终拥有全部权限，无需在此设置。"
        type="info" show-icon :closable="false" style="margin-bottom:12px" />
      <div v-for="g in permGrouped" :key="g.group" style="margin-bottom:16px">
        <div style="font-size:13px;color:#909399;margin-bottom:8px;font-weight:600">{{ g.group }}</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <el-checkbox
            v-for="p in g.items" :key="p.key"
            :model-value="permChecked.includes(p.key)"
            :label="p.label"
            border
            @change="(val) => togglePerm(p.key, val)" />
        </div>
      </div>
      <template #footer>
        <el-button @click="permDialog=false">取消</el-button>
        <el-button type="primary" @click="handleSavePerm" :loading="savingPerm">保存权限</el-button>
      </template>
    </el-dialog>

    <!-- 离职清退弹窗 -->
    <el-dialog v-model="departDialog" title="离职清退" width="560px">
      <div v-if="departUserRow">
        <div style="display:flex;gap:8px;margin:4px 0"><b style="width:70px;color:#909399;font-weight:500">姓名</b><span>{{ departUserRow.name }}</span></div>
        <div style="display:flex;gap:8px;margin:4px 0"><b style="width:70px;color:#909399;font-weight:500">部门</b><span>{{ departUserRow.department_name || '-' }}</span></div>
        <div style="display:flex;gap:8px;margin:4px 0"><b style="width:70px;color:#909399;font-weight:500">名下资产</b><span><el-tag type="danger" size="small">{{ departAssets.length }} 个待清退</el-tag></span></div>
        <el-alert v-if="departAssets.length>0" title="该人员名下仍有资产未归还，确认后将自动清退归还入库" type="warning" show-icon :closable="false" style="margin:12px 0" />
        <el-alert v-else title="该人员名下无资产，确认即办理离职" type="info" show-icon :closable="false" style="margin:12px 0" />
        <ul v-if="departAssets.length" style="padding-left:18px;margin:0;font-size:13px">
          <li v-for="a in departAssets" :key="a.id" style="margin:4px 0">{{ a.asset_no }} · {{ a.name }} · {{ a.status==='IN_USE' ? '使用中' : (a.status==='IN_STOCK'?'在库':'其他') }}</li>
        </ul>
      </div>
      <template #footer>
        <el-button @click="departDialog=false">取消</el-button>
        <el-button type="danger" :loading="departing" @click="confirmDepart">确认离职清退</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import api, { getUsers, createUser, updateUser, deleteUser, departUser, reinstateUser, getUserDetail, getDepartments, batchImportUsers, exportUsers, downloadUserTemplate, batchImportUsersCSV, getPermissionDefs } from '../api/index.js'
import { useAuthStore } from '../store/auth.js'

const router = useRouter()
const auth = useAuthStore()
const loading=ref(false);const saving=ref(false);const importing=ref(false);const list=ref([]);const total=ref(0)
const showDialog=ref(false);const showImport=ref(false);const importTab=ref('csv');const importJSON=ref('');const editId=ref(null);const keyword=ref('');const departmentId=ref('');const departments=ref([])
const importFile=ref(null);const dragOver=ref(false);const fileInput=ref(null)
// 离职管理：状态分段筛选 + 离职清退弹窗
const statusFilter=ref('')
const departDialog=ref(false);const departUserRow=ref(null);const departAssets=ref([]);const departing=ref(false)

// 权限授予相关
const permDialog=ref(false);const savingPerm=ref(false);const permUserId=ref(null);const permUserName=ref('')
const permDefinitions=ref([])               // 权限定义（按 group 分组后渲染）
const permGrouped=ref([])                   // 按 group 分好的二维结构
const permChecked=ref([])                   // 当前用户已勾选的权限 key 列表

// 把后端返回的权限清单按 group 分组
function groupPerms(defs) {
  const groups = {}
  for (const d of defs) {
    if (!groups[d.group]) groups[d.group] = []
    groups[d.group].push(d)
  }
  return Object.keys(groups).map(g => ({ group: g, items: groups[g] }))
}
// 解析某行用户已有权限（兼容 JSON 字符串或数组）
function parsePerms(row) {
  if (Array.isArray(row.permissions)) return row.permissions
  if (typeof row.permissions === 'string' && row.permissions.trim()) {
    try { return JSON.parse(row.permissions) } catch { return [] }
  }
  return []
}

function handleFileSelect(e){const f=e.target.files[0];if(f)importFile.value=f}
function triggerFileInput(){fileInput.value?.click()}
function handleFileDrop(e){dragOver.value=false;const f=e.dataTransfer.files[0];if(f&&(f.name.endsWith('.csv')||f.name.endsWith('.xlsx')||f.name.endsWith('.txt')))importFile.value=f;else ElMessage.warning('请上传 .csv 或 .xlsx 文件')}
const form=ref({name:'',email:'',phone:'',department_id:null,job_number:'',position:'',role:'user',is_active:1,password:''})

function search(){fetchData()}
function resetSearch(){keyword.value='';departmentId.value='';statusFilter.value='';fetchData()}
async function fetchData(){
  loading.value=true
  try{
    const params={keyword:keyword.value||undefined,pageSize:200}
    if(departmentId.value)params.department_id=departmentId.value
    if(statusFilter.value)params.status=statusFilter.value
    const r=await getUsers(params);if(r.code===200)list.value=r.data.list
  }catch(e){}
  loading.value=false
}
function editRow(row){editId.value=row.id;form.value={...row};showDialog.value=true}
function resetForm(){form.value={name:'',email:'',phone:'',department_id:null,job_number:'',position:'',role:'user',is_active:1,status:'active',password:''};editId.value=null}
// 打开离职清退弹窗：先拉取该人名下资产
async function openDepartDialog(row){
  departUserRow.value=row; departAssets.value=[]; departing.value=false
  try{
    const r=await getUserDetail(row.id)
    if(r.code===200) departAssets.value=r.data.assets||[]
  }catch(e){}
  departDialog.value=true
}
async function confirmDepart(){
  if(!departUserRow.value)return
  departing.value=true
  try{
    const r=await departUser(departUserRow.value.id)
    if(r.code===200){ElMessage.success(r.message||'已办理离职');departDialog.value=false;fetchData()}
    else ElMessage.error(r.message||'操作失败')
  }catch(e){ElMessage.error('操作失败')}
  departing.value=false
}
async function handleReinstate(row){
  ElMessageBox.confirm(`确认将「${row.name}」恢复为在职（可重新登录并领用设备）？`,'复职',{confirmButtonText:'确认复职',cancelButtonText:'取消',type:'info'}).then(async()=>{
    try{const r=await reinstateUser(row.id);if(r.code===200){ElMessage.success(r.message||'已复职');fetchData()}}catch(e){ElMessage.error('操作失败')}
  }).catch(()=>{})
}
async function handleSave(){
  if(!form.value.name){ElMessage.warning('请输入姓名');return}
  // 2026-12-08：新增用户必须显式设置初始密码（已取消默认 123456）
  if(!editId.value){
    const pw=form.value.password||''
    if(!pw){ElMessage.warning('请设置初始密码');return}
    if(pw.length<8){ElMessage.warning('初始密码至少 8 位');return}
    if(!/[A-Za-z]/.test(pw)||!/[0-9]/.test(pw)){ElMessage.warning('初始密码需同时包含字母和数字');return}
  }
  saving.value=true
  try{
    const r=editId.value?await updateUser(editId.value,form.value):await createUser(form.value)
    if(r.code===200){ElMessage.success(editId.value?'更新成功':'新增成功');showDialog.value=false;fetchData()}
  }catch(e){ElMessage.error('操作失败')}
  saving.value=false
}
function handleDelete(row){
  ElMessageBox.confirm(`确认删除用户「${row.name}」？`,'警告',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'}).then(async()=>{
    try{const r=await deleteUser(row.id);if(r.code===200){ElMessage.success('删除成功');fetchData()}}catch(e){ElMessage.error('删除失败')}
  }).catch(()=>{})
}
async function handleImport(){
  if (importTab.value === 'csv') {
    if (!importFile.value) { ElMessage.warning('请先选择 CSV 文件'); return }
    importing.value = true
    try {
      const file = importFile.value
      const isXLSX = file.name.endsWith('.xlsx')
      if (isXLSX) {
        const buf = await file.arrayBuffer()
        const bytes = new Uint8Array(buf); let binary = ''
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
        const base64 = btoa(binary)
        const r = await batchImportUsersCSV(null, base64)
        if (r.code === 200) { ElMessage.success(r.message); if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join(';')); showImport.value = false; importFile.value = null; fetchData() }
        else { ElMessage.error(r.message) }
      } else {
        const text = await file.text()
        const r = await batchImportUsersCSV(text)
        if (r.code === 200) { ElMessage.success(r.message); if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join(';')); showImport.value = false; importFile.value = null; fetchData() }
        else { ElMessage.error(r.message) }
      }
    } catch (e) { ElMessage.error('导入失败: ' + (e.message || '')) }
    importing.value = false
    return
  }
  // JSON 导入
  if (!importJSON.value.trim()) { ElMessage.warning('请粘贴JSON数据'); return }
  let users
  try { users = JSON.parse(importJSON.value) } catch (e) { ElMessage.error('JSON格式错误'); return }
  if (!Array.isArray(users)) { ElMessage.error('数据必须是数组'); return }
  importing.value = true
  try {
    const r = await batchImportUsers({ users })
    if (r.code === 200) {
      ElMessage.success(r.message)
      if (r.data.failed > 0) ElMessage.warning(r.data.errors.slice(0,3).join(';'))
      showImport.value = false; importJSON.value = ''; fetchData()
    } else { ElMessage.error(r.message) }
  } catch (e) { ElMessage.error('导入失败') }
  importing.value = false
}

async function handleResetPwd(row) {
  ElMessageBox.prompt('请输入新密码（至少 8 位，需同时包含字母和数字）', '重置密码 - ' + row.name, {
    confirmButtonText: '确认重置', cancelButtonText: '取消', inputType: 'password',
    inputPlaceholder: '至少 8 位，需含字母和数字',
    inputValidator: (v) => {
      if (!v) return '请输入新密码'
      if (String(v).length < 8) return '密码至少 8 位'
      if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return '需同时包含字母和数字'
      return true
    }
  }).then(async ({ value }) => {
    const newPw = value
    try {
      const r = await api.put('/users/' + row.id + '/reset-password', { password: newPw })
      const d = r.data
      if (d.code === 200) { ElMessage.success(d.message); fetchData() }
      else { ElMessage.error(d.message) }
    } catch (e) { ElMessage.error('重置失败') }
  }).catch(() => {})
}

// 打开权限授予弹窗
async function openPermDialog(row) {
  if (permDefinitions.value.length === 0) {
    try {
      const r = await getPermissionDefs()
      if (r.code === 200) {
        permDefinitions.value = r.data.list
        permGrouped.value = groupPerms(r.data.list)
      }
    } catch (e) { ElMessage.error('加载权限定义失败'); return }
  }
  permUserId.value = row.id
  permUserName.value = row.name
  permChecked.value = parsePerms(row)
  permDialog.value = true
}
function togglePerm(key, val) {
  if (val) {
    if (!permChecked.value.includes(key)) permChecked.value = [...permChecked.value, key]
  } else {
    permChecked.value = permChecked.value.filter(k => k !== key)
  }
}
async function handleSavePerm() {
  savingPerm.value = true
  try {
    const r = await updateUser(permUserId.value, { permissions: permChecked.value })
    if (r.code === 200) {
      ElMessage.success('权限已更新')
      permDialog.value = false
      // 若被授权的是当前登录用户，刷新本地用户态（菜单/路由权限即时生效）
      if (permUserId.value === auth.user?.id) {
        auth.setUser({ ...auth.user, permissions: permChecked.value })
      }
      fetchData()
    } else {
      ElMessage.error(r.message || '保存失败')
    }
  } catch (e) { ElMessage.error('保存失败') }
  savingPerm.value = false
}

onMounted(async()=>{
  fetchData()
  const r=await getDepartments();if(r.code===200)departments.value=r.data.list
})
</script>
