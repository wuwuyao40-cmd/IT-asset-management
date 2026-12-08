<template>
  <div>
    <div class="search-bar">
      <el-input v-model="keyword" placeholder="搜索供应商名称/联系人/电话" clearable @change="search" style="width:280px" />
      <el-button type="primary" @click="showDialog=true"><el-icon><Plus/></el-icon>新增供应商</el-button>
    </div>
    <el-table :data="list" stripe v-loading="loading">
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column prop="name" label="供应商名称" min-width="180" />
      <el-table-column prop="contact_person" label="联系人" width="100" />
      <el-table-column prop="phone" label="联系电话" width="130" />
      <el-table-column prop="address" label="地址" min-width="200" />
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="editRow(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showDialog" :title="editId?'编辑供应商':'新增供应商'" width="500px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="供应商名称" required><el-input v-model="form.name" /></el-form-item>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="联系人"><el-input v-model="form.contact_person" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="联系电话"><el-input v-model="form.phone" /></el-form-item></el-col>
        </el-row>
        <el-form-item label="地址"><el-input v-model="form.address" /></el-form-item>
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
import { getSuppliers, createSupplier, updateSupplier, deleteSupplier } from '../api/index.js'

const loading=ref(false);const saving=ref(false);const list=ref([]);const showDialog=ref(false);const editId=ref(null);const keyword=ref('')
const form=ref({name:'',contact_person:'',phone:'',address:'',remark:''})
function search(){fetchData()}
async function fetchData(){
  loading.value=true
  try{const r=await getSuppliers({keyword:keyword.value||undefined,pageSize:200});if(r.code===200)list.value=r.data.list}catch(e){}
  loading.value=false
}
function editRow(row){editId.value=row.id;form.value={...row};showDialog.value=true}
async function handleSave(){
  if(!form.value.name){ElMessage.warning('请输入供应商名称');return}
  saving.value=true
  try{
    const r=editId.value?await updateSupplier(editId.value,form.value):await createSupplier(form.value)
    if(r.code===200){ElMessage.success(editId.value?'更新成功':'新增成功');showDialog.value=false;fetchData()}
  }catch(e){ElMessage.error('操作失败')}
  saving.value=false
}
function handleDelete(row){
  ElMessageBox.confirm(`确认删除供应商「${row.name}」？`,'警告',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'}).then(async()=>{
    try{const r=await deleteSupplier(row.id);if(r.code===200){ElMessage.success('删除成功');fetchData()}}catch(e){ElMessage.error('删除失败')}
  }).catch(()=>{})
}
onMounted(fetchData)
</script>
