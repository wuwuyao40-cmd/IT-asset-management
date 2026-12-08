<template>
  <div>
    <div class="table-toolbar">
      <el-button type="primary" @click="showDialog=true"><el-icon><Plus/></el-icon>新增分类</el-button>
      <el-button @click="showImport=true"><el-icon><Upload/></el-icon>批量导入</el-button>
      <el-button @click="exportCategories" :icon="Download">导出</el-button>
      <el-button @click="downloadCategoryTemplate" :icon="Document">下载模板</el-button>
    </div>
    <el-table :data="treeData" stripe v-loading="loading" row-key="id" default-expand-all :tree-props="{children:'children'}">
      <el-table-column prop="name" label="分类名称" min-width="200" />
      <el-table-column prop="icon" label="图标" width="80" />
      <el-table-column prop="remark" label="说明" min-width="200" />
      <el-table-column label="操作" width="160" fixed="right">
        <template #default="{row}">
          <el-button link type="primary" size="small" @click="editRow(row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="showDialog" :title="editId?'编辑分类':'新增分类'" width="450px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="分类名称" required><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="上级分类">
          <el-select v-model="form.parent_id" filterable clearable style="width:100%">
            <el-option v-for="c in topCategories" :key="c.id" :label="c.name" :value="c.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="说明"><el-input v-model="form.remark" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showDialog=false">取消</el-button>
        <el-button type="primary" @click="handleSave" :loading="saving">保存</el-button>
      </template>
    </el-dialog>

    <!-- 批量导入弹窗 -->
    <el-dialog v-model="showImport" title="批量导入分类" width="550px">
      <el-tabs v-model="importTab">
        <el-tab-pane name="csv">
          <template #label><el-icon style="vertical-align:-2px;margin-right:4px"><Document /></el-icon>CSV 文件上传</template>
          <el-alert title="下载模板 → 用 Excel 打开填数据 → 复制内容粘贴到下方" type="info" show-icon :closable="false" style="margin-bottom:12px" />
          <el-button size="small" @click="downloadCategoryTemplate" style="margin-bottom:8px"><el-icon style="margin-right:4px"><Download /></el-icon>下载 CSV 模板</el-button>
          <el-input v-model="importCSV" type="textarea" :rows="8" placeholder="将 CSV 内容粘贴到这里..." style="font-family:monospace;font-size:12px" />
        </el-tab-pane>
        <el-tab-pane name="json">
          <template #label><el-icon style="vertical-align:-2px;margin-right:4px"><DocumentCopy /></el-icon>JSON 粘贴</template>
          <el-input v-model="importJSON" type="textarea" :rows="8" placeholder='[{"name":"新分类","parent_id":null,"remark":"说明"}]' style="font-family:monospace;font-size:12px" />
        </el-tab-pane>
      </el-tabs>
      <template #footer>
        <el-button @click="downloadCategoryTemplate">下载模板</el-button>
        <el-button @click="showImport=false">取消</el-button>
        <el-button type="primary" @click="handleImport" :loading="importing">导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import api, { getCategories, createCategory, updateCategory, deleteCategory, exportCategories, downloadCategoryTemplate, batchImportCategoriesCSV } from '../api/index.js'

const loading=ref(false);const saving=ref(false);const importing=ref(false);const list=ref([])
const showDialog=ref(false);const showImport=ref(false);const importTab=ref('csv');const importCSV=ref('');const importJSON=ref('');const editId=ref(null)
const form=ref({name:'',parent_id:null,remark:''})
const treeData=ref([])
const topCategories=computed(()=>(list.value||[]).filter(c=>!c.parent_id))

async function fetchData(){
  loading.value=true
  try{
    const r=await getCategories()
    if(r.code===200){list.value=r.data.list;treeData.value=r.data.tree}
  }catch(e){}
  loading.value=false
}
function editRow(row){editId.value=row.id;form.value={name:row.name,parent_id:row.parent_id,remark:row.remark||''};showDialog.value=true}
async function handleSave(){
  if(!form.value.name){ElMessage.warning('请输入分类名称');return}
  saving.value=true
  try{
    const r=editId.value?await updateCategory(editId.value,form.value):await createCategory(form.value)
    if(r.code===200){ElMessage.success(editId.value?'更新成功':'新增成功');showDialog.value=false;fetchData()}
  }catch(e){ElMessage.error('操作失败')}
  saving.value=false
}
function handleDelete(row){
  ElMessageBox.confirm(`确认删除分类「${row.name}」？`,'警告',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'}).then(async()=>{
    try{const r=await deleteCategory(row.id);if(r.code===200){ElMessage.success('删除成功');fetchData()}}catch(e){ElMessage.error('删除失败')}
  }).catch(()=>{})
}
async function handleImport(){
  if(importTab.value==='csv'){
    if(!importCSV.value.trim()){ElMessage.warning('请粘贴CSV数据');return}
    importing.value=true
    try{const r=await batchImportCategoriesCSV(importCSV.value);if(r.code===200){ElMessage.success(r.message);showImport.value=false;importCSV.value='';fetchData()}else ElMessage.error(r.message)}catch(e){ElMessage.error('导入失败')}
  }else{
    if(!importJSON.value.trim()){ElMessage.warning('请粘贴JSON数据');return}
    let cats;try{cats=JSON.parse(importJSON.value)}catch(e){ElMessage.error('JSON格式错误');return}
    if(!Array.isArray(cats)){ElMessage.error('数据必须是数组');return}
    importing.value=true
    try{const r=await api.post('/categories/batch-import',{categories:cats});if(r.data.code===200){ElMessage.success(r.data.message);showImport.value=false;importJSON.value='';fetchData()}else ElMessage.error(r.data.message)}catch(e){ElMessage.error('导入失败')}
  }
  importing.value=false
}
onMounted(fetchData)
</script>
