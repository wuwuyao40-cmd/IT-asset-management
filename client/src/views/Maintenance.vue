<template>
  <div>
    <div class="table-toolbar">
      <el-button type="primary" @click="showDialog=true"><el-icon><Plus/></el-icon>新增维护记录</el-button>
    </div>
    <el-table :data="list" stripe v-loading="loading">
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column prop="asset_no" label="资产编号" width="130" />
      <el-table-column prop="asset_name" label="资产名称" min-width="150" />
      <el-table-column prop="description" label="维修描述" min-width="200" />
      <el-table-column prop="cost" label="费用(元)" width="90" align="right" />
      <el-table-column prop="handler" label="维修人" width="100" />
      <el-table-column prop="maintenance_date" label="维修日期" width="100" />
      <el-table-column label="状态" width="90">
        <template #default="{row}">
          <el-tag :type="row.status==='completed'?'success':row.status==='in_progress'?'warning':'info'" size="small">
            {{ row.status==='completed'?'已完成':row.status==='in_progress'?'维修中':'待处理' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="120" fixed="right">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="editRow(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div style="display:flex;justify-content:flex-end;margin-top:16px">
      <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" layout="total, prev, pager, next" @change="fetchData" />
    </div>

    <el-dialog v-model="showDialog" :title="editId?'编辑维护记录':'新增维护记录'" width="550px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="选择资产" required>
          <el-select v-model="form.asset_id" filterable style="width:100%" placeholder="搜索资产...">
            <el-option v-for="a in allAssets" :key="a.id" :label="`${a.asset_no} - ${a.name}`" :value="a.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="维修描述" required><el-input v-model="form.description" type="textarea" :rows="2" /></el-form-item>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="维修费用"><el-input v-model="form.cost" type="number" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="维修日期"><el-input v-model="form.maintenance_date" placeholder="2024-07-15" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="16">
          <el-col :span="12"><el-form-item label="维修人"><el-input v-model="form.handler" /></el-form-item></el-col>
          <el-col :span="12"><el-form-item label="状态">
            <el-select v-model="form.status" style="width:100%">
              <el-option label="待处理" value="pending" />
              <el-option label="维修中" value="in_progress" />
              <el-option label="已完成" value="completed" />
            </el-select>
          </el-form-item></el-col>
        </el-row>
        <el-form-item label="备注"><el-input v-model="form.notes" type="textarea" :rows="2" /></el-form-item>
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
import { getMaintenance, createMaintenance, updateMaintenance, deleteMaintenance, getAssets } from '../api/index.js'

const loading=ref(false);const saving=ref(false);const list=ref([]);const total=ref(0);const page=ref(1);const pageSize=ref(15)
const showDialog=ref(false);const editId=ref(null);const allAssets=ref([])
const form=ref({asset_id:null,description:'',cost:0,maintenance_date:'',status:'completed',handler:'',notes:''})

async function fetchData(){
  loading.value=true
  try{const r=await getMaintenance({page:page.value,pageSize:pageSize.value});if(r.code===200){list.value=r.data.list;total.value=r.data.total}}catch(e){}
  loading.value=false
}
function editRow(row){editId.value=row.id;form.value={...row};showDialog.value=true}
async function handleSave(){
  if(!form.value.asset_id||!form.value.description){ElMessage.warning('请选择资产并填写描述');return}
  saving.value=true
  try{
    const r=editId.value?await updateMaintenance(editId.value,form.value):await createMaintenance(form.value)
    if(r.code===200){ElMessage.success(editId.value?'更新成功':'新增成功');showDialog.value=false;fetchData()}
  }catch(e){ElMessage.error('操作失败')}
  saving.value=false
}
function handleDelete(row){
  ElMessageBox.confirm('确认删除此维护记录？','警告',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'}).then(async()=>{
    try{const r=await deleteMaintenance(row.id);if(r.code===200){ElMessage.success('删除成功');fetchData()}}catch(e){ElMessage.error('删除失败')}
  }).catch(()=>{})
}
onMounted(async()=>{
  fetchData()
  const r=await getAssets({pageSize:200});if(r.code===200)allAssets.value=r.data.list
})
</script>
