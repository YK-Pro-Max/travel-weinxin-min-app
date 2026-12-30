const mysql = require('mysql2/promise');

// 加载环境变量
require('dotenv').config();

async function initDatabase() {
  try {
    console.log('正在连接MySQL服务器...');
    let connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      port: parseInt(process.env.DB_PORT || '3306')
    });
    
    console.log('创建数据库...');
    await connection.execute('CREATE DATABASE IF NOT EXISTS wecheat DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    console.log('数据库创建成功！');
    
    console.log('切换到wecheat数据库...');
    await connection.end();
    
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'wecheat',
      port: parseInt(process.env.DB_PORT || '3306')
    });
    
    console.log('创建用户表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS users (
        id INT PRIMARY KEY AUTO_INCREMENT,
        phone VARCHAR(20) UNIQUE,
        nickname VARCHAR(50) NOT NULL,
        avatar VARCHAR(255),
        gender TINYINT,
        mbti VARCHAR(10),
        university VARCHAR(100),
        points INT DEFAULT 0,
        status TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    console.log('创建商品表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS products (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        price DECIMAL(10,2) NOT NULL,
        stock INT NOT NULL DEFAULT 0,
        image VARCHAR(255),
        category VARCHAR(50),
        status TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    console.log('创建购物车表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS cart_items (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        product_id INT NOT NULL,
        quantity INT NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        UNIQUE KEY (user_id, product_id)
      )
    `);
    
    console.log('创建订单表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS orders (
        id VARCHAR(32) PRIMARY KEY,
        user_id INT NOT NULL,
        total_price DECIMAL(10,2) NOT NULL,
        status TINYINT DEFAULT 0,
        payment_method VARCHAR(20),
        address VARCHAR(255),
        phone VARCHAR(20),
        receiver VARCHAR(50),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建订单商品表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS order_items (
        id INT PRIMARY KEY AUTO_INCREMENT,
        order_id VARCHAR(32) NOT NULL,
        product_id INT NOT NULL,
        quantity INT NOT NULL,
        price DECIMAL(10,2) NOT NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建团队表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS teams (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        creator_id INT NOT NULL,
        max_members INT NOT NULL,
        current_members INT DEFAULT 1,
        status TINYINT DEFAULT 1,
        university VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建团队成员表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS team_members (
        id INT PRIMARY KEY AUTO_INCREMENT,
        team_id INT NOT NULL,
        user_id INT NOT NULL,
        role TINYINT DEFAULT 0,
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY (team_id, user_id)
      )
    `);
    
    console.log('创建积分记录表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS points_records (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        type TINYINT NOT NULL,
        points INT NOT NULL,
        reason VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建内容表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS contents (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        type VARCHAR(20) NOT NULL,
        title VARCHAR(100) NOT NULL,
        content TEXT,
        status TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建管理员表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS admins (
        id INT PRIMARY KEY AUTO_INCREMENT,
        username VARCHAR(50) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role TINYINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    console.log('创建公益任务表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS charity_tasks (
        id INT PRIMARY KEY AUTO_INCREMENT,
        title VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        requirements TEXT NOT NULL,
        reward INT NOT NULL,
        icon VARCHAR(50) NOT NULL,
        max_completions INT DEFAULT 1,
        status TINYINT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    console.log('创建公益任务提交表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS charity_task_submissions (
        id INT PRIMARY KEY AUTO_INCREMENT,
        user_id INT NOT NULL,
        task_id INT NOT NULL,
        status TINYINT DEFAULT 1, -- 1-待审核, 2-审核中, 3-已通过, 4-已拒绝
        current_review_level INT DEFAULT 1,
        total_review_levels INT DEFAULT 2,
        images JSON NOT NULL,
        submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        reviewed_at TIMESTAMP NULL,
        rejection_reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (task_id) REFERENCES charity_tasks(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建公益任务审核表...');
    await connection.execute(`
      CREATE TABLE IF NOT EXISTS charity_task_reviews (
        id INT PRIMARY KEY AUTO_INCREMENT,
        submission_id INT NOT NULL,
        admin_id INT NOT NULL,
        status TINYINT NOT NULL,
        comment TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (submission_id) REFERENCES charity_task_submissions(id) ON DELETE CASCADE,
        FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
      )
    `);
    
    console.log('创建索引...');
    await connection.execute('CREATE INDEX idx_products_category ON products(category)');
    await connection.execute('CREATE INDEX idx_products_status ON products(status)');
    await connection.execute('CREATE INDEX idx_orders_user_id ON orders(user_id)');
    await connection.execute('CREATE INDEX idx_orders_status ON orders(status)');
    await connection.execute('CREATE INDEX idx_orders_created_at ON orders(created_at)');
    await connection.execute('CREATE INDEX idx_order_items_order_id ON order_items(order_id)');
    await connection.execute('CREATE INDEX idx_order_items_product_id ON order_items(product_id)');
    await connection.execute('CREATE INDEX idx_teams_creator_id ON teams(creator_id)');
    await connection.execute('CREATE INDEX idx_teams_status ON teams(status)');
    await connection.execute('CREATE INDEX idx_teams_university ON teams(university)');
    await connection.execute('CREATE INDEX idx_team_members_team_id ON team_members(team_id)');
    await connection.execute('CREATE INDEX idx_team_members_user_id ON team_members(user_id)');
    await connection.execute('CREATE INDEX idx_points_records_user_id ON points_records(user_id)');
    await connection.execute('CREATE INDEX idx_points_records_created_at ON points_records(created_at)');
    await connection.execute('CREATE INDEX idx_contents_user_id ON contents(user_id)');
    await connection.execute('CREATE INDEX idx_contents_status ON contents(status)');
    await connection.execute('CREATE INDEX idx_contents_created_at ON contents(created_at)');
    
    // 为公益任务相关表创建索引
    await connection.execute('CREATE INDEX idx_charity_tasks_status ON charity_tasks(status)');
    await connection.execute('CREATE INDEX idx_charity_task_submissions_user_id ON charity_task_submissions(user_id)');
    await connection.execute('CREATE INDEX idx_charity_task_submissions_task_id ON charity_task_submissions(task_id)');
    await connection.execute('CREATE INDEX idx_charity_task_submissions_status ON charity_task_submissions(status)');
    await connection.execute('CREATE INDEX idx_charity_task_reviews_submission_id ON charity_task_reviews(submission_id)');
    await connection.execute('CREATE INDEX idx_charity_task_reviews_admin_id ON charity_task_reviews(admin_id)');
    
    console.log('插入默认管理员...');
    await connection.execute(`
      INSERT IGNORE INTO admins (username, password, role) 
      VALUES ('admin', '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 1)
    `);
    
    console.log('数据库初始化完成！');
    await connection.end();
  } catch (error) {
    console.error('数据库初始化失败:');
    console.error('  错误码 code:', error.code || '(无)');
    console.error('  错误号 errno:', error.errno || '(无)');
    console.error('  SQL状态:', error.sqlState || '(无)');
    console.error('  错误信息:', error.message || '(无)');
    if (error.address) console.error('  目标地址:', `${error.address}:${error.port}`);
    console.error('  堆栈:', error.stack);
    process.exit(1);
  }
}

initDatabase();
