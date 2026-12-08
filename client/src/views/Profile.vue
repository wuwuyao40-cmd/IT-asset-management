<template>
  <div style="max-width:600px;margin:0 auto">
    <el-card>
      <template #header>
        <div style="display:flex;align-items:center;gap:16px">
          <div class="profile-avatar">{{ auth.userName.charAt(0) }}</div>
          <div>
            <div style="font-size:18px;font-weight:600;color:#303133">{{ auth.userName }}</div>
            <div style="font-size:13px;color:#909399;margin-top:2px">
              <el-tag v-if="auth.isAdmin" type="danger" size="small" effect="dark">管理员</el-tag>
              <el-tag v-else type="info" size="small" effect="plain">普通用户</el-tag>
              <span style="margin-left:8px">{{ userInfo.department_name || '' }}</span>
            </div>
          </div>
        </div>
      </template>

      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="姓名" required>
          <el-input v-model="form.name" />
        </el-form-item>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="邮箱">
              <el-input v-model="form.email" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="手机">
              <el-input v-model="form.phone" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="工号">
              <el-input v-model="form.job_number" disabled />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="部门">
              <el-input :model-value="userInfo.department_name || '未分配'" disabled />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="职位">
          <el-input v-model="form.position" />
        </el-form-item>
        <el-form-item v-if="auth.isAdmin">
          <template #label>
            <span>角色权限 <el-tooltip content="管理员可见全部菜单和操作，普通用户仅查看资产和使用归还功能" placement="top"><el-icon><InfoFilled /></el-icon></el-tooltip></span>
          </template>
          <el-radio-group v-model="form.role">
            <el-radio value="admin">
              <span style="color:#f56c6c">管理员</span>
              <span style="font-size:12px;color:#909399;margin-left:4px">（全部权限）</span>
            </el-radio>
            <el-radio value="user" style="margin-left:20px">
              <span style="color:#409eff">普通用户</span>
              <span style="font-size:12px;color:#909399;margin-left:4px">（受限）</span>
            </el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSave" :loading="saving">保存修改</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 登录信息 -->
    <el-card style="margin-top:20px">
      <template #header><span style="font-weight:600">登录信息</span></template>
      <el-descriptions :column="2" size="small" border>
        <el-descriptions-item label="登录ID">{{ userInfo.id }}</el-descriptions-item>
        <el-descriptions-item label="角色">
          <el-tag v-if="auth.isAdmin" type="danger" size="small">管理员</el-tag>
          <el-tag v-else type="info" size="small">普通用户</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="当前在用资产">
          {{ userInfo.asset_count || 0 }} 台
        </el-descriptions-item>
        <el-descriptions-item label="登录状态">
          <el-tag type="success" size="small">已登录</el-tag>
        </el-descriptions-item>
      </el-descriptions>
      <div style="margin-top:16px;display:flex;gap:8px">
        <el-button type="primary" plain @click="showPwd=true">修改密码</el-button>
        <el-button type="danger" plain @click="handleLogout">退出登录</el-button>
      </div>
    </el-card>

    <!-- 修改密码弹窗 -->
    <el-dialog v-model="showPwd" title="修改密码" width="400px">
      <el-form :model="pwdForm" label-width="100px" size="small">
        <el-form-item label="原密码" required>
          <el-input v-model="pwdForm.old_password" type="password" show-password />
        </el-form-item>
        <el-form-item label="新密码" required>
          <el-input v-model="pwdForm.new_password" type="password" show-password placeholder="至少 8 位，需包含字母和数字" />
        </el-form-item>
        <el-form-item label="确认密码" required>
          <el-input v-model="pwdForm.confirm_password" type="password" show-password />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showPwd=false">取消</el-button>
        <el-button type="primary" @click="handleChangePwd" :loading="pwdLoading">确认修改</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '../store/auth.js'
import { getUsers, updateUser } from '../api/index.js'

const auth = useAuthStore()
const router = useRouter()
const saving = ref(false)
const showPwd = ref(false)
const pwdLoading = ref(false)
const pwdForm = ref({ old_password: '', new_password: '', confirm_password: '' })
const userInfo = ref({})
const form = ref({
  name: '', email: '', phone: '', job_number: '', position: '', role: 'user'
})

async function loadUserInfo() {
  try {
    const r = await getUsers({ pageSize: 200 })
    if (r.code === 200) {
      const found = r.data.list.find(u => u.id === auth.user.id)
      if (found) {
        userInfo.value = found
        form.value = {
          name: found.name,
          email: found.email || '',
          phone: found.phone || '',
          job_number: found.job_number || '',
          position: found.position || '',
          role: found.role || 'user'
        }
      }
    }
  } catch (e) {}
}

async function handleSave() {
  if (!form.value.name) { ElMessage.warning('姓名不能为空'); return }
  saving.value = true
  try {
    const r = await updateUser(auth.user.id, form.value)
    if (r.code === 200) {
      // 更新本地存储的 auth 信息
      auth.login({
        ...auth.user,
        name: form.value.name,
        role: form.value.role
      })
      ElMessage.success('保存成功')
    } else {
      ElMessage.error(r.message)
    }
  } catch (e) { ElMessage.error('保存失败') }
  saving.value = false
}

async function handleChangePwd() {
  if (!pwdForm.value.old_password) { ElMessage.warning('请输入原密码'); return }
  if (!pwdForm.value.new_password || pwdForm.value.new_password.length < 8) { ElMessage.warning('新密码至少 8 位'); return }
  if (!/[A-Za-z]/.test(pwdForm.value.new_password) || !/[0-9]/.test(pwdForm.value.new_password)) { ElMessage.warning('新密码需同时包含字母和数字'); return }
  if (pwdForm.value.new_password !== pwdForm.value.confirm_password) { ElMessage.warning('两次密码不一致'); return }
  pwdLoading.value = true
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: auth.user.id, old_password: pwdForm.value.old_password, new_password: pwdForm.value.new_password })
    })
    const r = await res.json()
    if (r.code === 200) { ElMessage.success('密码修改成功'); showPwd.value = false; pwdForm.value = { old_password: '', new_password: '', confirm_password: '' } }
    else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('修改失败') }
  pwdLoading.value = false
}

function handleLogout() {
  ElMessageBox.confirm('确认退出登录？', '提示', { confirmButtonText: '退出', cancelButtonText: '取消', type: 'info' }).then(() => {
    auth.logout()
    router.push('/login')
    ElMessage.success('已退出')
  }).catch(() => {})
}

onMounted(loadUserInfo)
</script>

<style scoped>
.profile-avatar {
  width: 56px; height: 56px;
  border-radius: 50%;
  background: linear-gradient(135deg, #409eff, #67c23a);
  color: #fff;
  display: flex; align-items: center; justify-content: center;
  font-size: 22px; font-weight: 600;
  flex-shrink: 0;
}
</style>
