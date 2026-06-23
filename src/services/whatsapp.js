// ============================================
// خدمة إرسال تنبيهات الواتساب
// ============================================
// هذا الملف جاهز للربط مع أي مزود خدمة واتساب حقيقي.
// لتفعيله: سجّل حساب على Twilio WhatsApp API أو WhatsApp Business Cloud API،
// واملأ المتغيرات في ملف .env (WHATSAPP_API_URL, WHATSAPP_API_TOKEN, إلخ)
// ثم غيّر WHATSAPP_ENABLED=true
// ============================================
const { query } = require('../db/pool');

// قالب رسالة تذكير انتهاء الاشتراك
function buildExpiryMessage(member, subscription) {
  const daysLeft = Math.ceil(
    (new Date(subscription.end_date) - new Date()) / (1000 * 60 * 60 * 24)
  );
  return `مرحبًا ${member.full_name} 👋\n\nاشتراكك في الجيم سينتهي بعد ${daysLeft} يوم/أيام (تاريخ الانتهاء: ${subscription.end_date}).\nبرجاء تجديد اشتراكك للاستمرار في الاستفادة من جميع الخدمات.\n\nنتمنى لك تمرينًا موفقًا 💪`;
}

// ----------------------------------
// الدالة الفعلية لإرسال الرسالة - يتم استدعاؤها من المهام المجدولة
// ----------------------------------
async function sendWhatsAppMessage(phoneNumber, message) {
  if (process.env.WHATSAPP_ENABLED !== 'true') {
    console.log(`[واتساب معطّل - وضع تجريبي] رسالة لـ ${phoneNumber}: ${message}`);
    return { success: true, simulated: true };
  }

  try {
    // ============================================
    // مثال للربط مع WhatsApp Business Cloud API (Meta)
    // وثّق الخطوات بالكامل هنا: https://developers.facebook.com/docs/whatsapp/cloud-api
    // ============================================
    const response = await fetch(
      `https://graph.facebook.com/v19.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.WHATSAPP_API_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: phoneNumber,
          type: 'text',
          text: { body: message },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || 'فشل إرسال الرسالة');
    }

    return { success: true, data };
  } catch (error) {
    console.error('خطأ في إرسال رسالة واتساب:', error.message);
    return { success: false, error: error.message };
  }
}

// ----------------------------------
// فحص الاشتراكات القريبة من الانتهاء وإرسال تنبيهات (تُستدعى من المهمة المجدولة اليومية)
// ----------------------------------
async function checkAndSendExpiryReminders() {
  console.log('بدء فحص الاشتراكات القريبة من الانتهاء...');

  try {
    const result = await query(
      `SELECT s.*, m.full_name, m.whatsapp_number, m.phone
       FROM subscriptions s
       JOIN members m ON m.id = s.member_id
       WHERE s.status = 'active'
         AND s.end_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '3 days')
         AND NOT EXISTS (
           SELECT 1 FROM whatsapp_notifications wn
           WHERE wn.member_id = m.id
             AND wn.notification_type = 'expiry_reminder'
             AND wn.created_at::date = CURRENT_DATE
         )`
    );

    for (const sub of result.rows) {
      const member = { full_name: sub.full_name };
      const message = buildExpiryMessage(member, sub);
      const phoneNumber = sub.whatsapp_number || sub.phone;

      const sendResult = await sendWhatsAppMessage(phoneNumber, message);

      await query(
        `INSERT INTO whatsapp_notifications (member_id, notification_type, message_content, status, sent_at)
         VALUES ($1, 'expiry_reminder', $2, $3, $4)`,
        [
          sub.member_id,
          message,
          sendResult.success ? 'sent' : 'failed',
          sendResult.success ? new Date() : null,
        ]
      );
    }

    console.log(`تم فحص وإرسال ${result.rows.length} تنبيه انتهاء اشتراك.`);
  } catch (error) {
    console.error('خطأ في فحص تنبيهات الانتهاء:', error);
  }
}

module.exports = { sendWhatsAppMessage, checkAndSendExpiryReminders, buildExpiryMessage };
