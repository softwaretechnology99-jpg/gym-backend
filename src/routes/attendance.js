// ============================================
// مسارات الحضور والانصراف (تشيك إن سريع بالكود أو البحث)
// ============================================
const express = require('express');
const { query } = require('../db/pool');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ----------------------------------
// تشيك إن سريع بكود العضوية (7 أرقام) - الاستخدام الأساسي على الباب
// POST /api/attendance/checkin-by-code
// Body: { member_code: "1234567" }
// ----------------------------------
router.post('/checkin-by-code', authenticate, async (req, res) => {
  const { member_code } = req.body;

  if (!member_code || member_code.trim().length === 0) {
    return res.status(400).json({ success: false, message: 'كود العضوية مطلوب' });
  }

  try {
    const memberResult = await query(
      'SELECT * FROM members WHERE member_code = $1',
      [member_code.trim()]
    );

    if (memberResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'لا يوجد عضو بهذا الكود' });
    }

    const member = memberResult.rows[0];

    if (!member.is_active) {
      return res.status(400).json({ success: false, message: 'هذا العضو غير مفعّل، راجع الإدارة' });
    }

    // التحقق من وجود اشتراك فعّال
    const subResult = await query(
      `SELECT * FROM subscriptions WHERE member_id = $1 AND status = 'active' AND end_date >= CURRENT_DATE
       ORDER BY end_date DESC LIMIT 1`,
      [member.id]
    );

    const hasActiveSubscription = subResult.rows.length > 0;

    // تسجيل الحضور دائمًا (نسجّل حتى لو الاشتراك منتهي، لكن نوضح تحذير)
    const attendanceResult = await query(
      `INSERT INTO attendance (member_id, checked_in_by) VALUES ($1, $2) RETURNING *`,
      [member.id, req.user.id]
    );

    res.status(201).json({
      success: true,
      member: { id: member.id, full_name: member.full_name, member_code: member.member_code, photo_url: member.photo_url },
      attendance: attendanceResult.rows[0],
      hasActiveSubscription,
      subscription: hasActiveSubscription ? subResult.rows[0] : null,
      warning: hasActiveSubscription ? null : 'تنبيه: اشتراك هذا العضو منتهي أو غير موجود',
    });
  } catch (error) {
    console.error('خطأ في تسجيل الحضور:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تشيك إن لعضو محدد عن طريق الـ ID (بعد البحث بالاسم/الهاتف من الواجهة)
// POST /api/attendance/checkin/:memberId
// ----------------------------------
router.post('/checkin/:memberId', authenticate, async (req, res) => {
  try {
    const memberResult = await query('SELECT * FROM members WHERE id = $1', [req.params.memberId]);
    if (memberResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }
    const member = memberResult.rows[0];

    const subResult = await query(
      `SELECT * FROM subscriptions WHERE member_id = $1 AND status = 'active' AND end_date >= CURRENT_DATE
       ORDER BY end_date DESC LIMIT 1`,
      [member.id]
    );
    const hasActiveSubscription = subResult.rows.length > 0;

    const attendanceResult = await query(
      `INSERT INTO attendance (member_id, checked_in_by) VALUES ($1, $2) RETURNING *`,
      [member.id, req.user.id]
    );

    res.status(201).json({
      success: true,
      member: { id: member.id, full_name: member.full_name, member_code: member.member_code },
      attendance: attendanceResult.rows[0],
      hasActiveSubscription,
      warning: hasActiveSubscription ? null : 'تنبيه: اشتراك هذا العضو منتهي أو غير موجود',
    });
  } catch (error) {
    console.error('خطأ في تسجيل الحضور:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تسجيل انصراف
// PATCH /api/attendance/:id/checkout
// ----------------------------------
router.patch('/:id/checkout', authenticate, async (req, res) => {
  try {
    const result = await query(
      'UPDATE attendance SET check_out_time = NOW() WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'سجل الحضور غير موجود' });
    }
    res.json({ success: true, attendance: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تسجيل الانصراف:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// عرض حضور اليوم (شاشة المتابعة في الريسبشن)
// GET /api/attendance/today
// ----------------------------------
router.get('/today', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT a.*, m.full_name, m.member_code, m.phone
       FROM attendance a JOIN members m ON m.id = a.member_id
       WHERE a.check_in_time >= CURRENT_DATE
       ORDER BY a.check_in_time DESC`
    );
    res.json({ success: true, attendance: result.rows, count: result.rows.length });
  } catch (error) {
    console.error('خطأ في جلب حضور اليوم:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تقرير حضور بفترة معينة
// GET /api/attendance/report?from=2025-01-01&to=2025-01-31
// ----------------------------------
router.get('/report', authenticate, async (req, res) => {
  const { from, to } = req.query;
  try {
    const result = await query(
      `SELECT a.*, m.full_name, m.member_code
       FROM attendance a JOIN members m ON m.id = a.member_id
       WHERE a.check_in_time::date BETWEEN $1 AND $2
       ORDER BY a.check_in_time DESC`,
      [from, to]
    );
    res.json({ success: true, attendance: result.rows, count: result.rows.length });
  } catch (error) {
    console.error('خطأ في تقرير الحضور:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
