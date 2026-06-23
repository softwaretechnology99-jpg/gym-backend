// ============================================
// مسارات المدفوعات والتقارير المالية (كاش)
// ============================================
const express = require('express');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { authenticate, requireOwner } = require('../middleware/auth');

const router = express.Router();

// ----------------------------------
// تسجيل دفعة مستقلة (مش مرتبطة باشتراك جديد - مثلاً: شراء منتج، جلسة PT منفردة)
// POST /api/payments
// ----------------------------------
router.post(
  '/',
  authenticate,
  [
    body('member_id').isUUID().withMessage('بيانات العضو غير صحيحة'),
    body('amount').isFloat({ min: 0.01 }).withMessage('المبلغ غير صحيح'),
    body('payment_type').isIn(['subscription', 'personal_training', 'product', 'other']).withMessage('نوع الدفعة غير صحيح'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { member_id, amount, payment_type, notes } = req.body;

    try {
      const result = await query(
        `INSERT INTO payments (member_id, amount, payment_type, payment_method, notes, received_by)
         VALUES ($1, $2, $3, 'cash', $4, $5) RETURNING *`,
        [member_id, amount, payment_type, notes || null, req.user.id]
      );
      res.status(201).json({ success: true, payment: result.rows[0] });
    } catch (error) {
      console.error('خطأ في تسجيل الدفعة:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// ----------------------------------
// تقرير المدفوعات اليومي (للريسبشن والأونر)
// GET /api/payments/today
// ----------------------------------
router.get('/today', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT p.*, m.full_name, m.member_code, u.full_name as received_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.received_by
       WHERE p.payment_date >= CURRENT_DATE
       ORDER BY p.payment_date DESC`
    );

    const total = result.rows.reduce((sum, p) => sum + parseFloat(p.amount), 0);

    res.json({ success: true, payments: result.rows, total, count: result.rows.length });
  } catch (error) {
    console.error('خطأ في جلب مدفوعات اليوم:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تقرير مدفوعات بفترة (الأونر فقط - تقارير مالية)
// GET /api/payments/report?from=2025-01-01&to=2025-01-31
// ----------------------------------
router.get('/report', authenticate, requireOwner, async (req, res) => {
  const { from, to } = req.query;

  if (!from || !to) {
    return res.status(400).json({ success: false, message: 'يجب تحديد تاريخ البداية والنهاية' });
  }

  try {
    const result = await query(
      `SELECT p.*, m.full_name, m.member_code, u.full_name as received_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.received_by
       WHERE p.payment_date::date BETWEEN $1 AND $2
       ORDER BY p.payment_date DESC`,
      [from, to]
    );

    const total = result.rows.reduce((sum, p) => sum + parseFloat(p.amount), 0);
    const byType = {};
    result.rows.forEach((p) => {
      byType[p.payment_type] = (byType[p.payment_type] || 0) + parseFloat(p.amount);
    });

    res.json({ success: true, payments: result.rows, total, byType, count: result.rows.length });
  } catch (error) {
    console.error('خطأ في تقرير المدفوعات:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// إحصائيات سريعة للداشبورد الرئيسي
// GET /api/payments/dashboard-stats
// ----------------------------------
router.get('/dashboard-stats', authenticate, async (req, res) => {
  try {
    const todayRevenue = await query(
      `SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE payment_date >= CURRENT_DATE`
    );
    const monthRevenue = await query(
      `SELECT COALESCE(SUM(amount), 0) as total FROM payments
       WHERE payment_date >= DATE_TRUNC('month', CURRENT_DATE)`
    );
    const totalMembers = await query(`SELECT COUNT(*) FROM members WHERE is_active = true`);
    const activeSubscriptions = await query(
      `SELECT COUNT(*) FROM subscriptions WHERE status = 'active' AND end_date >= CURRENT_DATE`
    );
    const todayAttendance = await query(
      `SELECT COUNT(*) FROM attendance WHERE check_in_time >= CURRENT_DATE`
    );
    const expiringSoon = await query(
      `SELECT COUNT(*) FROM subscriptions WHERE status = 'active'
       AND end_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '3 days')`
    );

    res.json({
      success: true,
      stats: {
        todayRevenue: parseFloat(todayRevenue.rows[0].total),
        monthRevenue: parseFloat(monthRevenue.rows[0].total),
        totalMembers: parseInt(totalMembers.rows[0].count),
        activeSubscriptions: parseInt(activeSubscriptions.rows[0].count),
        todayAttendance: parseInt(todayAttendance.rows[0].count),
        expiringSoon: parseInt(expiringSoon.rows[0].count),
      },
    });
  } catch (error) {
    console.error('خطأ في جلب إحصائيات الداشبورد:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
