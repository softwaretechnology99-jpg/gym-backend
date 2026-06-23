// ============================================
// سكريبت إنشاء أول حساب "أونر" (مدير) في النظام
// يُشغَّل مرة واحدة فقط بعد تنفيذ السكيما
// التشغيل: node src/db/seed-owner.js
// ============================================
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const readline = require('readline');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function createOwner() {
  console.log('=== إنشاء حساب المدير (Owner) الأول ===\n');

  const fullName = await ask('الاسم الكامل: ');
  const username = await ask('اسم المستخدم (للدخول): ');
  const password = await ask('كلمة المرور (6 أحرف على الأقل): ');

  rl.close();

  if (password.length < 6) {
    console.error('❌ كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    process.exit(1);
  }

  try {
    const existing = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (existing.rows.length > 0) {
      console.error('❌ اسم المستخدم موجود من قبل');
      process.exit(1);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await pool.query(
      `INSERT INTO users (full_name, username, password_hash, role) VALUES ($1, $2, $3, 'owner')`,
      [fullName, username, passwordHash]
    );

    console.log('\n✅ تم إنشاء حساب المدير بنجاح!');
    console.log(`✅ يمكنك الآن تسجيل الدخول باسم المستخدم: ${username}`);
    process.exit(0);
  } catch (error) {
    console.error('❌ حدث خطأ:', error.message);
    process.exit(1);
  }
}

createOwner();
