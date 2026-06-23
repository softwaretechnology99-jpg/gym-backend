// ============================================
// المهام المجدولة (Cron Jobs)
// ============================================
const cron = require('node-cron');
const { checkAndSendExpiryReminders } = require('./whatsapp');

function initScheduledJobs() {
  // فحص الاشتراكات القريبة من الانتهاء كل يوم في الساعة 10 صباحًا
  cron.schedule('0 10 * * *', () => {
    console.log('[مهمة مجدولة] فحص تنبيهات انتهاء الاشتراكات...');
    checkAndSendExpiryReminders();
  });

  console.log('✅ تم تفعيل المهام المجدولة (تنبيهات يومية 10 صباحًا)');
}

module.exports = { initScheduledJobs };
