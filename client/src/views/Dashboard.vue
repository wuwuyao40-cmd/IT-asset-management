<template>
  <div>
    <!-- 统计卡片 - 点击可跳转筛选 -->
    <div class="stat-cards">
      <div class="stat-card clickable" @click="goAssets()">
        <div class="stat-icon"><el-icon :size="28"><Monitor /></el-icon></div>
        <div class="stat-label">资产总数</div>
        <div class="stat-value">{{ stats.totalAssets }}</div>
      </div>
      <div class="stat-card clickable" @click="goAssets('IN_USE')">
        <div class="stat-icon"><el-icon :size="28"><User /></el-icon></div>
        <div class="stat-label">在用资产</div>
        <div class="stat-value" style="color:#67c23a">{{ stats.inUseAssets }}</div>
      </div>
      <div class="stat-card clickable" @click="goAssets('IN_STOCK')">
        <div class="stat-icon"><el-icon :size="28"><Box /></el-icon></div>
        <div class="stat-label">在库资产</div>
        <div class="stat-value" style="color:#409eff">{{ stats.inStockAssets }}</div>
      </div>
      <div class="stat-card clickable" @click="goAssets('MAINTAINING')">
        <div class="stat-icon"><el-icon :size="28"><Tools /></el-icon></div>
        <div class="stat-label">维修中</div>
        <div class="stat-value" style="color:#e6a23c">{{ stats.maintainingAssets }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-icon"><el-icon :size="28"><Coin /></el-icon></div>
        <div class="stat-label">资产总值</div>
        <div class="stat-value" style="color:#f56c6c">¥{{ (stats.totalValue / 10000).toFixed(1) }}W</div>
      </div>
      <div class="stat-card clickable" @click="goExpiring()">
        <div class="stat-icon"><el-icon :size="28"><Warning /></el-icon></div>
        <div class="stat-label">即将过保</div>
        <div class="stat-value" style="color:#f56c6c">{{ stats.expiringSoon }}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
      <!-- 状态分布 -->
      <div class="chart-container">
        <div class="chart-title">资产状态分布</div>
        <div ref="statusChartRef" style="height:280px"></div>
      </div>
      <!-- 分类统计 -->
      <div class="chart-container">
        <div class="chart-title">资产分类统计</div>
        <div ref="categoryChartRef" style="height:280px"></div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
      <!-- 部门分布 -->
      <div class="chart-container">
        <div class="chart-title">各部门资产占用</div>
        <div ref="deptChartRef" style="height:260px"></div>
      </div>
      <!-- 最近流水 -->
      <div class="chart-container">
        <div class="chart-title">最近操作流水</div>
        <el-table :data="stats.recentTransactions || []" size="small" max-height="260" stripe>
          <el-table-column prop="asset_no" label="编号" width="120" />
          <el-table-column prop="asset_name" label="资产" min-width="140" />
          <el-table-column prop="type" label="类型" width="80">
            <template #default="{ row }">
              <el-tag :type="typeColor(row.type)" size="small">{{ typeLabel(row.type) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="created_at" label="时间" width="80">
            <template #default="{ row }">{{ row.created_at?.slice(0,10) }}</template>
          </el-table-column>
        </el-table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../store/auth.js'
import { useStatusStore } from '../store/status.js'
import { getDashboardStats } from '../api/index.js'

const router = useRouter()
const auth = useAuthStore()
const statusStore = useStatusStore()
const stats = ref({
  totalAssets: 0, inUseAssets: 0, inStockAssets: 0,
  maintainingAssets: 0, totalValue: 0, expiringSoon: 0,
  categoryStats: [], deptStats: [], recentTransactions: []
})

const statusChartRef = ref(null)
const categoryChartRef = ref(null)
const deptChartRef = ref(null)

function typeColor(t) {
  const map = { CHECK_IN: 'success', CHECK_OUT: 'warning', RETURN: 'info', MAINTENANCE: 'danger', SCRAP: 'danger' }
  return map[t] || ''
}
function typeLabel(t) {
  const map = { CHECK_IN: '入库', CHECK_OUT: '出库', RETURN: '归还', MAINTENANCE: '维修', SCRAP: '报废' }
  return map[t] || t
}

// 跳转到资产台账并筛选
function goAssets(status) {
  const query = status ? { status } : {}
  router.push({ path: '/assets', query })
}
function goExpiring() {
  router.push({ path: '/assets', query: { expiring: '1' } })
}

function renderCharts() {
  if (!statusChartRef.value || !categoryChartRef.value || !deptChartRef.value) return
  if (typeof window.echarts === 'undefined' && typeof echarts === 'undefined') {
    import('echarts').then(e => { window.ec = e; drawCharts() })
  } else {
    drawCharts()
  }
}

function drawCharts() {
  const ec = window.echarts || window.ec
  if (!ec) return

  // 状态分布 - 饼图（标签/颜色取自状态配置，支持自定义状态）
  const c1 = ec.init(statusChartRef.value)
  const statusData = (stats.value.statusStats || []).map(s => ({
    name: statusStore.labelOf(s.name),
    value: s.value,
    itemStyle: { color: statusStore.hexOf(s.name) }
  }))
  c1.setOption({
    tooltip: { trigger: 'item' },
    legend: { bottom: 0 },
    series: [{
      type: 'pie', radius: ['40%', '65%'], avoidLabelOverlap: true,
      label: { show: true, formatter: '{b}: {c}' },
      data: statusData.length ? statusData : [{ name: '暂无数据', value: 1, itemStyle: { color: '#eee' } }]
    }]
  })

  // 分类统计 - 柱状图
  const c2 = ec.init(categoryChartRef.value)
  c2.setOption({
    tooltip: { trigger: 'axis' },
    grid: { left: 20, right: 20, bottom: 30, top: 10, containLabel: true },
    xAxis: { type: 'category', data: (stats.value.categoryStats || []).map(c => c.name || '其他'), axisLabel: { rotate: 30 } },
    yAxis: { type: 'value' },
    series: [{ type: 'bar', data: (stats.value.categoryStats || []).map(c => c.value), itemStyle: { color: '#409eff' }, barMaxWidth: 40 }]
  })

  // 部门分布 - 柱状图
  const c3 = ec.init(deptChartRef.value)
  c3.setOption({
    tooltip: { trigger: 'axis' },
    grid: { left: 20, right: 20, bottom: 20, top: 10, containLabel: true },
    xAxis: { type: 'value' },
    yAxis: { type: 'category', data: (stats.value.deptStats || []).map(d => d.name).reverse(), axisLabel: { fontSize: 11 } },
    series: [{ type: 'bar', data: (stats.value.deptStats || []).map(d => d.value).reverse(), itemStyle: { color: '#67c23a' } }]
  })
}

onMounted(async () => {
  try {
    const params = {}
    const res = await getDashboardStats(params)
    if (res.code === 200) stats.value = res.data
  } catch (e) { console.error(e) }
  // 确保状态配置加载完成，图表标签/颜色才不会回退为原始值
  await statusStore.load()
  await nextTick()
  setTimeout(renderCharts, 200)
})
</script>
