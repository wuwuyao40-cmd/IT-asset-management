#!/bin/bash
# ============================================================
# IT资产管理系统 - Ubuntu 一键部署脚本
# 在 Ubuntu 服务器上执行: bash deploy-ubuntu.sh
# ============================================================

set -e

echo "=========================================="
echo "  IT资产管理系统 - Ubuntu 部署"
echo "=========================================="

# 1. 安装 Node.js 22
echo ""
echo "[1/6] 安装 Node.js..."
if ! command -v node &> /dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "  Node.js $(node -v)"
echo "  npm $(npm -v)"

# 2. 创建项目目录
echo ""
echo "[2/6] 创建项目目录..."
mkdir -p ~/asset-system
cd ~/asset-system

# 3. 初始化项目文件（以下内容由部署工具填充）
echo "  ⏳ 等待项目文件上传..."

# 4. 安装后端依赖
echo ""
echo "[3/6] 安装后端依赖..."
cd ~/asset-system/server
npm install --production
echo "  ✅ 后端依赖安装完成"

# 5. 构建前端
echo ""
echo "[4/6] 构建前端..."
cd ~/asset-system/client
npm install
npx vite build
echo "  ✅ 前端构建完成"

# 6. 启动服务
echo ""
echo "[5/6] 启动服务..."
cd ~/asset-system

# 安装 PM2
if ! command -v pm2 &> /dev/null; then
  sudo npm install -g pm2
fi

# 停止旧实例（如果有）
pm2 delete asset-system 2>/dev/null || true

# 启动
pm2 start server/index.js --name "asset-system"
pm2 save

echo "  ✅ 服务启动完成: http://localhost:3003"

# 7. 配置开机自启
echo ""
echo "[6/6] 配置开机自启..."
pm2 startup 2>&1 | tail -1 | bash || true
echo "  ✅ 开机自启已配置"

echo ""
echo "=========================================="
echo "  🎉 部署完成！"
echo "=========================================="
echo ""
echo "  访问地址: http://$(hostname -I | awk '{print $1}'):3003"
echo ""
echo "  默认账号: 张三 / 123456（演示种子账号，首次登录后请立即修改）"
echo ""
echo "  常用命令:"
echo "    pm2 status              # 查看状态"
echo "    pm2 logs asset-system   # 查看日志"
echo "    pm2 restart asset-system # 重启"
echo "    pm2 stop asset-system   # 停止"
echo ""
echo "  数据库位置: ~/asset-system/server/db/assets.db"
echo "  备份命令:   cp ~/asset-system/server/db/assets.db ~/assets-备份日期.db"
echo "=========================================="
