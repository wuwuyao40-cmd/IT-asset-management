const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');
const { hashPassword } = require('../lib/password');

const DB_PATH = path.join(__dirname, 'assets.db');
let dbWrapper = null;
let rawDb = null; // sql.js 原始实例，用于持久化

// 时区修正：SQLite 的 CURRENT_TIMESTAMP 恒为 UTC，而服务器时区为 Asia/Shanghai（北京时间）。
// 统一在数据库访问层将 CURRENT_TIMESTAMP 替换为北京时间 datetime('now','+8 hours')，
// 一揽子覆盖所有 UPDATE（含 buildUpdate 自动追加的 updated_at）以及 DDL 默认值（仅新建库生效）。
// 对于省略时间列的 INSERT（既有库列的 UTC 默认值不会触发），由各自路由显式补写 created_at 等（见各处 INSERT）。
function fixTimeSql(sql) {
  if (typeof sql !== 'string') return sql;
  return sql
    .replace(/DEFAULT\s+CURRENT_TIMESTAMP/gi, "DEFAULT (datetime('now','+8 hours'))")
    .replace(/CURRENT_TIMESTAMP/gi, "datetime('now','+8 hours')");
}

function createWrapper(sqlDb) {
  rawDb = sqlDb;
  let txDepth = 0;
  return {
    // 执行 SQL（无返回）
    exec(sql) { sqlDb.exec(fixTimeSql(sql)); },

    // 查询单条
    get(sql, params = []) {
      const stmt = sqlDb.prepare(fixTimeSql(sql));
      if (params.length) stmt.bind(params);
      const row = stmt.step() ? stmt.getAsObject() : null;
      stmt.free();
      return row;
    },

    // 查询多条
    all(sql, params = []) {
      const stmt = sqlDb.prepare(fixTimeSql(sql));
      if (params.length) stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return rows;
    },

    // 写入（非事务中自动持久化）
    run(sql, params = []) {
      const stmt = sqlDb.prepare(fixTimeSql(sql));
      if (params.length) stmt.bind(params);
      stmt.step();
      stmt.free();
      const r = {
        lastInsertRowid: sqlDb.exec("SELECT last_insert_rowid() as id")[0]?.values[0]?.[0] || 0,
        changes: sqlDb.exec("SELECT changes() as c")[0]?.values[0]?.[0] || 0
      };
      if (txDepth === 0) try { save(); } catch(e) { console.error('DB save error:', e.message); }
      return r;
    },

    // 事务（自动处理持久化）
    transaction(fn) {
      return (...args) => {
        sqlDb.exec("BEGIN TRANSACTION");
        txDepth++;
        try {
          const r = fn(...args);
          sqlDb.exec("COMMIT");
          txDepth--;
          try { save(); } catch(e) { console.error('DB save error:', e.message); }
          return r;
        } catch (e) {
          txDepth--;
          sqlDb.exec("ROLLBACK");
          throw e;
        }
      };
    },

    // better-sqlite3 兼容接口：db.prepare(sql).all/get/run
    prepare(sql) {
      const self = this;
      return {
        all(...params) { return self.all(sql, params); },
        get(...params) { return self.get(sql, params); },
        run(...params) { return self.run(sql, params); }
      };
    },

    save() { return sqlDb.export(); },
    close() { sqlDb.close(); }
  };
}

async function initDb() {
  if (dbWrapper) return dbWrapper;
  const SQL = await initSqlJs();
  const sqlDb = fs.existsSync(DB_PATH)
    ? new SQL.Database(fs.readFileSync(DB_PATH))
    : new SQL.Database();
  dbWrapper = createWrapper(sqlDb);
  initSchema();
  runMigrations();
  seedStatusOptions();
  seedData();
  save();
  return dbWrapper;
}

// 同步获取 db 实例（initDb 必须已执行完毕）
function getDb() {
  return dbWrapper;
}

function save() {
  if (rawDb) fs.writeFileSync(DB_PATH, Buffer.from(rawDb.export()));
}

// 数据库迁移：给已有表加新字段（不删数据）
function runMigrations() {
  // 查看现有表结构
  const cols = (table) => dbWrapper.all(`PRAGMA table_info(${table})`).map(r => r.name);

  const assetCols = cols('assets');
  if (!assetCols.includes('deleted_at')) {
    dbWrapper.exec("ALTER TABLE assets ADD COLUMN deleted_at DATETIME DEFAULT NULL");
    console.log('  → assets 表 added: deleted_at');
  }
  if (!assetCols.includes('config_detail')) {
    dbWrapper.exec("ALTER TABLE assets ADD COLUMN config_detail TEXT DEFAULT ''");
    console.log('  → assets 表 added: config_detail');
  }
  if (!assetCols.includes('parent_id')) {
    dbWrapper.exec("ALTER TABLE assets ADD COLUMN parent_id INTEGER");
    console.log('  → assets 表 added: parent_id (主机-配件父子绑定)');
  }

  const userCols = cols('users');
  if (!userCols.includes('password_hash')) {
    // 需要分两步：先加列，再更新已有用户的密码为默认
    dbWrapper.exec("ALTER TABLE users ADD COLUMN password_hash TEXT DEFAULT ''");
    const hpw = hashPassword('123456');
    dbWrapper.run("UPDATE users SET password_hash=? WHERE password_hash=''", [hpw]);
    console.log('  → users 表 added: password_hash (已设默认密码 123456)');
  }
  if (!userCols.includes('status')) {
    dbWrapper.exec("ALTER TABLE users ADD COLUMN status TEXT DEFAULT 'active'");
    dbWrapper.exec("UPDATE users SET status='active' WHERE status IS NULL OR status=''");
    console.log('  → users 表 added: status (在职 active / 离职 departed)');
  }
  if (!userCols.includes('departed_at')) {
    dbWrapper.exec("ALTER TABLE users ADD COLUMN departed_at DATETIME DEFAULT NULL");
    console.log('  → users 表 added: departed_at');
  }
  if (!userCols.includes('must_change_password')) {
    dbWrapper.exec("ALTER TABLE users ADD COLUMN must_change_password INTEGER DEFAULT 0");
    console.log('  → users 表 added: must_change_password (首登强制改密标记)');
  }
  // 历史兼容：原 is_active=0 的旧账号（停用）统一归为「离职」，数据语义一致、可在离职分段查看
  dbWrapper.run("UPDATE users SET status='departed', departed_at=CURRENT_TIMESTAMP WHERE is_active=0 AND (status IS NULL OR status='active')");

  if (!assetCols.includes('status')) {
    // 已有表应该已有 status，这是安全检查
  }

  // 迁移：asset_transactions 的 CHECK 约束加上 'EDIT' 类型
  try {
    const txSql = dbWrapper.all("SELECT sql FROM sqlite_master WHERE tbl_name='asset_transactions' AND type='table'");
    if (txSql.length > 0 && !txSql[0].sql.includes("'EDIT'")) {
      const rows = dbWrapper.all('SELECT * FROM asset_transactions');
      dbWrapper.exec('DROP TABLE IF EXISTS asset_transactions');
      dbWrapper.exec(`
        CREATE TABLE IF NOT EXISTS asset_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          asset_id INTEGER NOT NULL,
          type TEXT NOT NULL CHECK(type IN ('CHECK_IN','CHECK_OUT','RETURN','TRANSFER','MAINTENANCE','SCRAP','EDIT')),
          user_id INTEGER,
          operator_name TEXT,
          department_id INTEGER,
          trans_status TEXT,
          expected_return_date TEXT,
          remark TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);
      for (const row of rows) {
        dbWrapper.run('INSERT INTO asset_transactions (id,asset_id,type,user_id,operator_name,department_id,trans_status,remark,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          [row.id, row.asset_id, row.type, row.user_id, row.operator_name, row.department_id, row.trans_status, row.remark, row.created_at]);
      }
      console.log('  → asset_transactions 表已重建（新增 EDIT 类型支持）');
    }
  } catch(e) {
    console.log('  → asset_transactions 迁移跳过:', e.message);
  }

  // 迁移：补全 operator_id 列（记录操作管理员 ID，便于追溯）。
  // 注意：上面「重建」迁移的 CREATE 漏写了该列，导致生产库缺失；此处幂等补回，与 initSchema 定义保持一致。
  try {
    const txCols = dbWrapper.all("PRAGMA table_info(asset_transactions)").map(c => c.name);
    if (!txCols.includes('operator_id')) {
      dbWrapper.exec('ALTER TABLE asset_transactions ADD COLUMN operator_id INTEGER');
      console.log('  → asset_transactions 新增列 operator_id（操作管理员 ID）');
    }
  } catch (e) {
    console.log('  → asset_transactions operator_id 迁移跳过:', e.message);
  }

  // 迁移：移除 assets.status 的 CHECK 约束，以支持管理员自定义状态值
  migrateAssetsStatusConstraint();

  // 迁移：创建 asset_bind_logs 审计表 + parent_id 索引（幂等）
  try {
    dbWrapper.exec(`
      CREATE TABLE IF NOT EXISTS asset_bind_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_id INTEGER NOT NULL,
        parent_id INTEGER NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('BIND','UNBIND')),
        operator_id INTEGER,
        operator_name TEXT,
        remark TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_assets_parent ON assets(parent_id);
      CREATE INDEX IF NOT EXISTS idx_bind_logs_asset ON asset_bind_logs(asset_id);
    `);
  } catch (e) {
    console.log('  → asset_bind_logs 迁移跳过:', e.message);
  }
}

// 移除 assets.status 上的 CHECK(status IN (...)) 约束（sqlite 不支持 ALTER DROP CHECK，需重建表）
function migrateAssetsStatusConstraint() {
  try {
    const info = dbWrapper.all("SELECT sql FROM sqlite_master WHERE tbl_name='assets' AND type='table'");
    if (info.length === 0 || !info[0].sql.includes("CHECK(status IN")) return; // 已无该约束，跳过

    const rows = dbWrapper.all('SELECT * FROM assets');
    dbWrapper.exec('ALTER TABLE assets RENAME TO assets_old_mig');
    dbWrapper.exec(`
      CREATE TABLE assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_no TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category_id INTEGER,
        brand_model_id INTEGER,
        supplier_id INTEGER,
        sn TEXT,
        config_no TEXT,
        specs TEXT,
        purchase_date TEXT,
        purchase_price REAL DEFAULT 0,
        warranty_expire TEXT,
        status TEXT DEFAULT 'IN_STOCK',
        location TEXT,
        current_user_id INTEGER,
        qr_code_url TEXT,
        remark TEXT,
        deleted_at DATETIME DEFAULT NULL,
        parent_id INTEGER,
        config_detail TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
        FOREIGN KEY (brand_model_id) REFERENCES brand_models(id) ON DELETE SET NULL,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
        FOREIGN KEY (current_user_id) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    const insertSql = 'INSERT INTO assets (id,asset_no,name,category_id,brand_model_id,supplier_id,sn,config_no,specs,purchase_date,purchase_price,warranty_expire,status,location,current_user_id,qr_code_url,remark,deleted_at,parent_id,config_detail,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
    for (const r of rows) {
      dbWrapper.run(insertSql, [r.id, r.asset_no, r.name, r.category_id, r.brand_model_id, r.supplier_id, r.sn, r.config_no, r.specs, r.purchase_date, r.purchase_price, r.warranty_expire, r.status, r.location, r.current_user_id, r.qr_code_url, r.remark, r.deleted_at, r.parent_id, r.config_detail, r.created_at, r.updated_at]);
    }
    dbWrapper.exec('DROP TABLE assets_old_mig');
    // 重建索引
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status)');
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_asset_no ON assets(asset_no)');
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category_id)');
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_del ON assets(deleted_at)');
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_current_user ON assets(current_user_id)');
    dbWrapper.exec('CREATE INDEX IF NOT EXISTS idx_assets_parent ON assets(parent_id)');
    console.log('  → assets 表已移除 status CHECK 约束（支持自定义状态）');
  } catch (e) {
    console.log('  → assets status 约束迁移跳过:', e.message);
  }
}

// 状态中文名查询（变更日志用）：优先从 status_options 取，取不到返回原值
function getStatusLabel(value) {
  if (!value) return value;
  try {
    const r = dbWrapper.get('SELECT label FROM status_options WHERE value=?', [value]);
    return r ? r.label : value;
  } catch { return value; }
}

function initSchema() {
  dbWrapper.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT UNIQUE,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      contact_person TEXT,
      phone TEXT,
      address TEXT,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      parent_id INTEGER,
      icon TEXT DEFAULT 'Monitor',
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      password_hash TEXT DEFAULT '',
      email TEXT,
      phone TEXT,
      department_id INTEGER,
      job_number TEXT,
      position TEXT,
      role TEXT DEFAULT 'user' CHECK(role IN ('admin','user')),
      status TEXT DEFAULT 'active' CHECK(status IN ('active','departed')),
      departed_at DATETIME DEFAULT NULL,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS brand_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      category_id INTEGER,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER,
      brand_model_id INTEGER,
      supplier_id INTEGER,
      sn TEXT,
      config_no TEXT,
      specs TEXT,
      purchase_date TEXT,
      purchase_price REAL DEFAULT 0,
      warranty_expire TEXT,
      status TEXT DEFAULT 'IN_STOCK' CHECK(status IN ('IN_STOCK','IN_USE','MAINTAINING','SCRAPPED')),
      location TEXT,
      current_user_id INTEGER,
      qr_code_url TEXT,
      remark TEXT,
      parent_id INTEGER,
      config_detail TEXT DEFAULT '',
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
      FOREIGN KEY (brand_model_id) REFERENCES brand_models(id) ON DELETE SET NULL,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
      FOREIGN KEY (current_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS asset_bind_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      parent_id INTEGER NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('BIND','UNBIND')),
      operator_id INTEGER,
      operator_name TEXT,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS asset_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('CHECK_IN','CHECK_OUT','RETURN','TRANSFER','MAINTENANCE','SCRAP','EDIT')),
      user_id INTEGER,
      operator_name TEXT,
      department_id INTEGER,
      trans_status TEXT DEFAULT 'NORMAL' CHECK(trans_status IN ('NORMAL','DAMAGED','LOST')),
      expected_return_date TEXT,
      remark TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS maintenance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      cost REAL DEFAULT 0,
      maintenance_date TEXT NOT NULL,
      status TEXT DEFAULT 'completed' CHECK(status IN ('pending','in_progress','completed')),
      handler TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);
    CREATE INDEX IF NOT EXISTS idx_assets_asset_no ON assets(asset_no);
    CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category_id);
    CREATE INDEX IF NOT EXISTS idx_assets_del ON assets(deleted_at);
    CREATE TABLE IF NOT EXISTS recycle_bin (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      record_data TEXT NOT NULL,
      deleted_by INTEGER,
      deleted_by_name TEXT,
      deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      restored_at DATETIME,
      restored_by INTEGER
    );
    CREATE TABLE IF NOT EXISTS status_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'info',
      sort_order INTEGER DEFAULT 0,
      is_system INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_assets_current_user ON assets(current_user_id);
    CREATE INDEX IF NOT EXISTS idx_bind_logs_asset ON asset_bind_logs(asset_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_asset ON asset_transactions(asset_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_type ON asset_transactions(type);
  `);
}

function seedData() {
  const deptC = dbWrapper.get("SELECT COUNT(*) as c FROM departments").c;
  const userC = dbWrapper.get("SELECT COUNT(*) as c FROM users").c;
  if (deptC > 0 || userC > 0) return; // 有用户（如admin）或有部门时跳过种子数据

  const tx = dbWrapper.transaction(() => {
    // 部门
    const depts = [['技术部','TECH','技术研发与运维'],['产品部','PM','产品设计与规划'],['市场部','MKT','市场推广'],['人事部','HR','人力资源'],['财务部','FIN','财务管理'],['行政部','ADMIN','行政后勤']];
    for (const d of depts) dbWrapper.run('INSERT INTO departments (name,code,remark) VALUES (?,?,?)', d);

    // 供应商
    const sups = [['联想（Lenovo）','王经理','13800001111','北京市海淀区'],['戴尔（Dell）','李经理','13800002222','上海市浦东新区'],['苹果（Apple）','张经理','13800003333','北京市朝阳区'],['惠普（HP）','赵经理','13800004444','上海市徐汇区'],['思科（Cisco）','孙经理','13800005555','北京市海淀区'],['微软（Microsoft）','周经理','13800006666','上海市静安区']];
    for (const s of sups) dbWrapper.run('INSERT INTO suppliers (name,contact_person,phone,address) VALUES (?,?,?,?)', s);

    // 分类
    const cats = [['电脑设备',null,'Monitor','各类计算机设备'],['外设',null,'Printer','外围设备'],['网络设备',null,'Connection','网络基础设施'],['服务器',null,'Server','服务器设备'],['软件',null,'Coin','软件许可证'],['办公设备',null,'OfficeBuilding','其他办公设备'],['笔记本电脑',1,'Monitor','便携式电脑'],['台式电脑',1,'Monitor','桌面电脑'],['显示器',2,'Monitor','显示设备'],['打印机',2,'Printer','打印设备'],['路由器',3,'Connection','路由设备'],['交换机',3,'Connection','交换设备']];
    for (const c of cats) dbWrapper.run('INSERT INTO categories (name,parent_id,icon,remark) VALUES (?,?,?,?)', c);

    // 品牌型号
    const bms = [['Lenovo','ThinkPad X1 Carbon Gen11',7],['Lenovo','ThinkPad T14s Gen4',7],['Apple','MacBook Pro 14" M3 Pro',7],['Apple','MacBook Air M3',7],['Lenovo','ThinkCentre M760',8],['Dell','OptiPlex 7000',8],['Dell','U2723QE 4K',9],['Dell','P2723DE 2K',9],['HP','LaserJet Pro M404dn',10],['Cisco','ISR 4321',11],['Cisco','Catalyst 9200',12],['Dell','PowerEdge R750',4]];
    for (const b of bms) dbWrapper.run('INSERT INTO brand_models (brand,model,category_id) VALUES (?,?,?)', b);

    // 用户
    const hpw = (pw) => hashPassword(pw);
    const usrs = [[hpw('123456'), '张三','zhangsan@company.com','13800138001',1,'J001','高级工程师','admin'],[hpw('123456'), '李四','lisi@company.com','13800138002',1,'J002','工程师','user'],[hpw('123456'), '王五','wangwu@company.com','13800138003',2,'J003','产品经理','user'],[hpw('123456'), '赵六','zhaoliu@company.com','13800138004',4,'J004','HR主管','user'],[hpw('123456'), '陈七','chenqi@company.com','13800138005',5,'J005','会计','user'],[hpw('123456'), '刘八','liuba@company.com','13800138006',3,'J006','市场专员','user']];
    for (const u of usrs) dbWrapper.run('INSERT INTO users (password_hash,name,email,phone,department_id,job_number,position,role) VALUES (?,?,?,?,?,?,?,?)', u);

    // 资产
    const assets = [
      ['IT-2026-07-0001','ThinkPad X1 Carbon',7,1,1,'SN2024001','{"cpu":"i7-1365U","ram":"32GB","disk":"1TB SSD","screen":"14\\\" 2.8K"}','IN_USE','2024-01-15',12999,'2027-01-15','A栋3楼-301',1,'主力开发机'],
      ['IT-2026-07-0002','MacBook Pro 14"',7,3,3,'SN2024002','{"cpu":"M3 Pro 12C","ram":"18GB","disk":"512GB SSD","screen":"14\\\" Liquid Retina XDR"}','IN_USE','2024-02-20',16999,'2027-02-20','A栋3楼-302',2,'iOS开发用'],
      ['IT-2026-08-0003','ThinkCentre M760',8,5,1,'SN2024003','{"cpu":"i5-13500","ram":"16GB","disk":"512GB SSD"}','IN_USE','2024-03-10',5999,'2027-03-10','A栋3楼-303',3,'产品部办公机'],
      ['IT-2026-09-0004','Dell U2723QE 4K显示器',9,7,2,'SN2024004','{"size":"27\\\"","resolution":"3840x2160","panel":"IPS Black"}','IN_USE','2024-01-20',4599,'2027-01-20','A栋3楼-301',1,'外接显示器'],
      ['IT-2026-10-0005','HP LaserJet Pro M404dn',10,9,4,'SN2024005','{"type":"黑白激光","speed":"38ppm","duplex":true}','IN_STOCK','2024-02-15',3299,'2027-02-15','A栋3楼-打印区',null,'部门共享'],
      ['IT-2026-04-0006','Dell PowerEdge R750',4,12,2,'SN2024006','{"cpu":"Xeon Silver 4314*2","ram":"128GB","disk":"4x4TB SAS"}','IN_USE','2024-06-01',89999,'2027-06-01','B栋机房-A01',null,'主业务服务器'],
      ['IT-2026-11-0007','Cisco ISR 4321 路由器',11,10,5,'SN2024007','{"ports":"2xGE, 2xSFP","throughput":"100Mbps"}','IN_USE','2024-03-15',15999,'2027-03-15','B栋机房-N01',null,'核心路由器'],
      ['IT-2026-05-0008','Microsoft 365 E3 订阅',5,null,6,'LIC-2024008','{"seats":50,"term":"annual","type":"subscription"}','IN_USE','2023-12-01',3600,'2026-12-01','',null,'50用户年度订阅'],
      ['IT-2026-07-0009','ThinkPad T14s',7,2,1,'SN2024009','{"cpu":"i5-1345U","ram":"16GB","disk":"512GB SSD","screen":"14\\\" FHD"}','MAINTAINING','2024-04-10',8999,'2027-04-10','A栋3楼-304',null,'键盘故障维修中'],
      ['IT-2026-09-0010','Dell P2723DE 2K显示器',9,8,2,'SN2024010','{"size":"27\\\"","resolution":"2560x1440","panel":"IPS"}','IN_STOCK','2024-05-20',3299,'2027-05-20','A栋仓库',null,'备用显示器']
    ];
    for (const a of assets) {
      dbWrapper.run('INSERT INTO assets (asset_no,name,category_id,brand_model_id,supplier_id,sn,specs,status,purchase_date,purchase_price,warranty_expire,location,current_user_id,remark) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)', a);
    }

    // 流水
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [1,'CHECK_IN',null,'管理员',null,'新采购入库','2024-01-15 10:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [1,'CHECK_OUT',1,'管理员',1,'张三领用','2024-01-16 09:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [2,'CHECK_IN',null,'管理员',null,'新采购入库','2024-02-20 10:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [2,'CHECK_OUT',2,'管理员',1,'李四领用','2024-02-21 09:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [3,'CHECK_IN',null,'管理员',null,'新采购入库','2024-03-10 10:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [3,'CHECK_OUT',3,'管理员',2,'王五领用','2024-03-11 09:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [9,'CHECK_IN',null,'管理员',null,'新采购入库','2024-04-10 10:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [9,'CHECK_OUT',4,'管理员',4,'赵六领用','2024-04-11 09:00:00']);
    dbWrapper.run('INSERT INTO asset_transactions (asset_id,type,user_id,operator_name,department_id,remark,created_at) VALUES (?,?,?,?,?,?,?)', [9,'RETURN',4,'管理员',4,'键盘故障退回','2024-07-10 14:00:00']);

    // 维护记录
    dbWrapper.run('INSERT INTO maintenance_records (asset_id,description,cost,maintenance_date,status,handler) VALUES (?,?,?,?,?,?)', [9,'键盘按键失灵，需更换键盘',350,'2024-07-15','in_progress','IT运维-张工']);
    dbWrapper.run('INSERT INTO maintenance_records (asset_id,description,cost,maintenance_date,status,handler) VALUES (?,?,?,?,?,?)', [1,'系统卡顿，硬盘坏道，更换SSD',899,'2024-06-10','completed','IT运维-李工']);
    dbWrapper.run('INSERT INTO maintenance_records (asset_id,description,cost,maintenance_date,status,handler) VALUES (?,?,?,?,?,?)', [5,'打印模糊，更换硒鼓',299,'2024-05-20','completed','IT运维-王工']);
  });
  tx();
}

// 初始化状态选项（不受演示数据跳过影响，仅当表为空时填充）
function seedStatusOptions() {
  const c = dbWrapper.get("SELECT COUNT(*) as c FROM status_options").c;
  if (c > 0) return;
  const defaults = [
    ['IN_STOCK', '在库', 'primary', 1, 1],
    ['IN_USE', '在用', 'success', 2, 1],
    ['MAINTAINING', '维修中', 'warning', 3, 1],
    ['SCRAPPED', '报废', 'info', 4, 1],
    ['IDLE', '闲置', 'info', 5, 1],
  ];
  for (const [value, label, color, sort, isSystem] of defaults) {
    dbWrapper.run('INSERT INTO status_options (value,label,color,sort_order,is_system) VALUES (?,?,?,?,?)', [value, label, color, sort, isSystem]);
  }
  console.log('  → 状态选项已初始化（含「闲置」）');
}

/**
 * 动态构建 UPDATE 语句 — 只更新请求中提供的字段，支持部分更新
 * @param {string} table - 表名
 * @param {string[]} fields - 允许更新的字段白名单
 * @param {number} id - 记录 ID
 * @param {object} body - req.body 请求体
 * @param {object} [opts] - 可选配置
 * @param {string[]} [opts.jsonFields] - 需要 JSON.stringify 的字段
 * @param {string[]} [opts.noUpdate] - 不自动添加 updated_at 的表
 * @returns {{sql: string, params: *[]}}
 */
function buildUpdate(table, fields, id, body, opts = {}) {
  const sets = [];
  const params = [];
  const jsonFields = opts.jsonFields || [];
  for (const field of fields) {
    if (body[field] !== undefined) {
      sets.push(`${field}=?`);
      params.push(jsonFields.includes(field) ? JSON.stringify(body[field] || {}) : body[field]);
    }
  }
  if (!opts.noUpdate) sets.push("updated_at=CURRENT_TIMESTAMP");
  if (sets.length === 0) throw new Error('没有提供需要更新的字段');
  params.push(id);
  return { sql: `UPDATE ${table} SET ${sets.join(',')} WHERE id=?`, params };
}

/**
 * 删除前保存到回收站
 * @param {string} table - 表名
 * @param {number} id - 记录ID
 * @param {object|number} user - 操作人 {id, name} 或 user_id
 */
function saveToRecycle(table, id, user) {
  try {
    const db = getDb();
    const row = db.get(`SELECT * FROM "${table}" WHERE id=?`, [id]);
    if (!row) return;
    const userId = typeof user === 'object' ? (user?.id || null) : (user || null);
    const userName = typeof user === 'object' ? (user?.name || '') : '';
    db.run("INSERT INTO recycle_bin (table_name, record_id, record_data, deleted_by, deleted_by_name, deleted_at) VALUES (?,?,?,?,?,datetime('now','+8 hours'))",
      [table, id, JSON.stringify(row), userId, userName]);
  } catch(e) { /* 回收站写入失败不影响主流程 */ }
}

module.exports = { initDb, getDb, buildUpdate, saveToRecycle, getStatusLabel };
