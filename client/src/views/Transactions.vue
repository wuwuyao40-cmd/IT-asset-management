<template>
  <div>
    <div class="search-bar">
      <el-input v-model="query.keyword" placeholder="搜索资产名称/编号/使用人" clearable @keyup.enter="search" @clear="search" style="width:240px" />
      <el-select v-model="query.type" placeholder="操作类型" clearable @change="search" style="width:140px">
        <el-option v-for="t in txTypes" :key="t.value" :label="t.label" :value="t.value" />
      </el-select>
      <el-button type="primary" @click="search">搜索</el-button>
    </div>
    <el-table :data="list" stripe v-loading="loading" style="width:100%">
      <el-table-column type="index" label="#" width="50" align="center" />
      <el-table-column prop="asset_no" label="资产编号" width="130" />
      <el-table-column prop="asset_name" label="资产名称" min-width="150" />
      <el-table-column label="操作类型" width="100">
        <template #default="{row}">
          <el-tag :type="txColor[row.type]" size="small">{{ txLabel[row.type] }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="user_name" label="使用人" width="100" />
      <el-table-column prop="department_name" label="部门" width="100" />
      <el-table-column prop="operator_name" label="操作人" width="90" />
      <el-table-column prop="trans_status" label="状态" width="80">
        <template #default="{row}">{{ row.trans_status === 'DAMAGED' ? '损坏' : row.trans_status === 'LOST' ? '丢失' : '正常' }}</template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" min-width="160" />
      <el-table-column label="时间" width="160">
        <template #default="{row}">{{ row.created_at }}</template>
      </el-table-column>
    </el-table>
    <div style="display:flex;justify-content:flex-end;margin-top:16px">
      <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" layout="total, prev, pager, next" @change="fetchData" />
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { getTransactions } from '../api/index.js'

const loading = ref(false); const list = ref([]); const total = ref(0)
const page = ref(1); const pageSize = ref(20)
const query = ref({ keyword: '', type: '' })

const txTypes = [{value:'CHECK_IN',label:'入库'},{value:'CHECK_OUT',label:'出库'},{value:'RETURN',label:'归还'},{value:'TRANSFER',label:'调拨'},{value:'MAINTENANCE',label:'维修'},{value:'SCRAP',label:'报废'}]
const txColor = { CHECK_IN:'success', CHECK_OUT:'warning', RETURN:'info', MAINTENANCE:'danger', SCRAP:'danger' }
const txLabel = { CHECK_IN:'入库', CHECK_OUT:'出库', RETURN:'归还', TRANSFER:'调拨', MAINTENANCE:'维修', SCRAP:'报废' }

function search() { page.value=1; fetchData() }
async function fetchData() {
  loading.value=true
  try {
    const r = await getTransactions({
      page: page.value,
      pageSize: pageSize.value,
      type: query.value.type || undefined,
      keyword: query.value.keyword || undefined
    })
    if (r.code===200) { list.value=r.data.list; total.value=r.data.total }
  } catch(e) {}
  loading.value=false
}
onMounted(fetchData)
</script>
