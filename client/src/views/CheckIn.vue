<template>
  <div>
    <el-card>
      <template #header><span style="font-weight:600">入库登记</span></template>
      <el-form :model="form" label-width="120px" size="small">
        <el-row :gutter="20">
          <el-col :span="12">
            <el-form-item label="资产编号" required>
              <el-input v-model="form.asset_no" placeholder="自动生成格式: IT-年份-分类-序号" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="资产名称" required>
              <el-input v-model="form.name" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="资产分类">
              <el-select v-model="form.category_id" filterable clearable style="width:100%">
                <el-option v-for="c in categories" :key="c.id" :label="c.name" :value="c.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="品牌型号">
              <el-select v-model="form.brand_model_id" filterable clearable style="width:100%">
                <el-option v-for="b in brandModels" :key="b.id" :label="b.brand + ' ' + b.model" :value="b.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="供应商">
              <el-select v-model="form.supplier_id" filterable clearable style="width:100%">
                <el-option v-for="s in suppliers" :key="s.id" :label="s.name" :value="s.id" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="序列号">
              <el-input v-model="form.sn" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="购入日期">
              <el-input v-model="form.purchase_date" placeholder="2024-01-15" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="购入价格(元)">
              <el-input v-model="form.purchase_price" type="number" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="保修到期">
              <el-input v-model="form.warranty_expire" placeholder="2027-01-15" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="存放位置">
              <el-input v-model="form.location" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="使用人(可选)">
              <el-select v-model="form.current_user_id" filterable clearable style="width:100%">
                <el-option v-for="u in users" :key="u.id" :label="u.name" :value="u.id" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSubmit" :loading="saving">提交入库</el-button>
          <el-button @click="resetForm">重置</el-button>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { createAsset, getCategories, getBrandModels, getSuppliers, getUsers } from '../api/index.js'

const saving = ref(false)
const categories = ref([]); const brandModels = ref([]); const suppliers = ref([]); const users = ref([])
const form = ref({ asset_no: '', name: '', category_id: null, brand_model_id: null, supplier_id: null, sn: '', purchase_date: '', purchase_price: 0, warranty_expire: '', location: '', current_user_id: null, remark: '' })

async function handleSubmit() {
  if (!form.value.asset_no || !form.value.name) { ElMessage.warning('资产编号和名称不能为空'); return }
  saving.value = true
  try {
    const r = await createAsset(form.value)
    if (r.code === 200) { ElMessage.success('入库成功！资产ID: ' + r.data.id); resetForm() }
    else ElMessage.error(r.message)
  } catch (e) { ElMessage.error('操作失败') }
  saving.value = false
}
function resetForm() { form.value = { asset_no: '', name: '', category_id: null, brand_model_id: null, supplier_id: null, sn: '', purchase_date: '', purchase_price: 0, warranty_expire: '', location: '', current_user_id: null, remark: '' } }
onMounted(async () => {
  const [cr, br, sr, ur] = await Promise.all([getCategories(), getBrandModels(), getSuppliers({pageSize:200}), getUsers({pageSize:200})])
  if (cr.code===200) categories.value=cr.data.list; if (br.code===200) brandModels.value=br.data.list; if (sr.code===200) suppliers.value=sr.data.list; if (ur.code===200) users.value=ur.data.list
})
</script>
