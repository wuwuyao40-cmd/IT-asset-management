<template>
  <div>
    <div class="table-toolbar">
      <el-button type="primary" @click="showDialog=true"><el-icon><Plus/></el-icon>新增部门</el-button>
    </div>
    <el-table :data="list" stripe v-loading="loading">
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column prop="name" label="部门名称" min-width="160" />
      <el-table-column prop="code" label="部门编码" width="120" />
      <el-table-column prop="user_count" label="员工数" width="80" align="center" />
      <el-table-column prop="remark" label="备注" min-width="200" />
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="editRow(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showDialog" :title="editId?'编辑部门':'新增部门'" width="450px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="部门名称" required><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="部门编码"><el-input v-model="form.code" /></el-form-item>
        <el-form-item label="备注"><el-input v-model="form.remark" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog=false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getDepartments, createDepartment, updateDepartment, deleteDepartment } from '../api/index.js'

const loading=ref(false);const saving=ref(false);const list=ref([]);const showDialog=ref(false);const editId=ref(null)
const form=ref({name:'',code:'',remark:''})

async function fetchData(){
  loading.value=true
  try{const r=await getDepartments();if(r.code===200)list.value=r.data.list}catch(e){}
  loading.value=false
}
function editRow(row){editId.value=row.id;form.value={name:row.name,code:row.code||'',remark:row.remark||''};showDialog.value=true}
function resetForm(){form.value={name:'',code:'',remark:''};editId.value=null}
async function handleSave(){
  if(!form.value.name){ElMessage.warning('请输入部门名称');return}
  saving.value=true
  try{
    const r=editId.value?await updateDepartment(editId.value,form.value):await createDepartment(form.value)
    if(r.code===200){ElMessage.success(editId.value?'更新成功':'新增成功');showDialog.value=false;fetchData()}
  }catch(e){ElMessage.error('操作失败')}
  saving.value=false
}
function handleDelete(row){
  ElMessageBox.confirm(`确认删除部门「${row.name}」？`,'警告',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'}).then(async()=>{
    try{const r=await deleteDepartment(row.id);if(r.code===200){ElMessage.success('删除成功');fetchData()}}catch(e){ElMessage.error('删除失败')}
  }).catch(()=>{})
}
onMounted(fetchData)
</script>
