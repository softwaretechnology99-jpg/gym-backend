// ============================================
// سكريبت تنفيذ السكيما على قاعدة البيانات
// يُشغَّل مرة واحدة فقط عند الإعداد الأولي
// التشغيل: npm run migrate
// ============================================
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function runMigration() {
  try {
    console.log('بدء تنفيذ السكيما على قاعدة البيانات...');
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schema = fs.readFileSync(schemaPath, 'utf8');

    await pool.query(schema);

    console.log('✅ تم إنشاء جميع الجداول بنجاح!');
    console.log('✅ تم إضافة أنواع الاشتراكات الافتراضية.');
    process.exit(0);
  } catch (error) {
    console.error('❌ حدث خطأ أثناء تنفيذ السكيما:', error.message);
    process.exit(1);
  }
}

runMigration();
