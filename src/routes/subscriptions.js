// ============================================
// مسارات أنواع الاشتراكات (Plans) والاشتراكات الفعلية للأعضاء
// ============================================
const express = require('express');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { authenticate, requireOwner } = require('../middleware/auth');

const router = express.Router();

// ============================================
// أنواع الاشتراكات (Membership Plans) - مرنة، الأونر يضيف ما يشاء
// ============================================

// عرض كل أنواع الاشتراكات
// GET /api/subscriptions/plans
router.get('/plans', authenticate, async (req, res) => {
  try {
    const result = await query(
      'SELECT * FROM membership_plans WHERE is_active = true ORDER BY duration_days ASC'
    );
    res.json({ success: true, plans: result.rows });
  } catch (error) {
    console.error('خطأ في جلب أنواع الاشتراكات:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// إضافة نوع اشتراك جديد (مرن - الأونر يحدد الاسم والمدة والسعر بنفسه)
// POST /api/subscriptions/plans
router.post(
  '/plans',
  authenticate,
  requireOwner,
  [
    body('name').notEmpty().withMessage('اسم نوع الاشتراك مطلوب'),
    body('duration_days').isInt({ min: 1 }).withMessage('عدد الأيام يجب أن يكون رقم صحيح أكبر من صفر'),
    body('price').isFloat({ min: 0 }).withMessage('السعر يجب أن يكون رقمًا صحيحًا'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { name, duration_days, price, description } = req.body;

    try {
      const result = await query(
        `INSERT INTO membership_plans (name, duration_days, price, description)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [name, duration_days, price, description || null]
      );
      res.status(201).json({ success: true, plan: result.rows[0] });
    } catch (error) {
      console.error('خطأ في إضافة نوع الاشتراك:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// تعديل نوع اشتراك
// PUT /api/subscriptions/plans/:id
router.put('/plans/:id', authenticate, requireOwner, async (req, res) => {
  const { name, duration_days, price, description, is_active } = req.body;
  try {
    const result = await query(
      `UPDATE membership_plans SET
        name = COALESCE($1, name),
        duration_days = COALESCE($2, duration_days),
        price = COALESCE($3, price),
        description = $4,
        is_active = COALESCE($5, is_active)
       WHERE id = $6 RETURNING *`,
      [name, duration_days, price, description, is_active, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'نوع الاشتراك غير موجود' });
    }
    res.json({ success: true, plan: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تعديل نوع الاشتراك:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// حذف (تعطيل) نوع اشتراك
// DELETE /api/subscriptions/plans/:id
router.delete('/plans/:id', authenticate, requireOwner, async (req, res) => {
  try {
    await query('UPDATE membership_plans SET is_active = false WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'تم إلغاء تفعيل نوع الاشتراك' });
  } catch (error) {
    console.error('خطأ في حذف نوع الاشتراك:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ============================================
// اشتراكات الأعضاء الفعلية + الدفع المرتبط بها
// ============================================

// إنشاء اشتراك جديد لعضو (مع تسجيل الدفع كاش تلقائيًا)
// POST /api/subscriptions
router.post(
  '/',
  authenticate,
  [
    body('member_id').isUUID().withMessage('بيانات العضو غير صحيحة'),
    body('plan_id').isUUID().withMessage('نوع الاشتراك غير صحيح'),
    body('start_date').isISO8601().withMessage('تاريخ البداية غير صحيح'),
    body('price_paid').isFloat({ min: 0 }).withMessage('المبلغ المدفوع غير صحيح'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { member_id, plan_id, start_date, price_paid, payment_notes } = req.body;

    try {
      // جلب مدة الخطة لحساب تاريخ الانتهاء
      const planResult = await query('SELECT duration_days FROM membership_plans WHERE id = $1', [plan_id]);
      if (planResult.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'نوع الاشتراك غير موجود' });
      }
      const durationDays = planResult.rows[0].duration_days;

      const subResult = await query(
        `INSERT INTO subscriptions (member_id, plan_id, start_date, end_date, price_paid, status, created_by)
         VALUES ($1, $2, $3, $3::date + ($4 || ' days')::interval, $5, 'active', $6)
         RETURNING *`,
        [member_id, plan_id, start_date, durationDays, price_paid, req.user.id]
      );

      const subscription = subResult.rows[0];

      // تسجيل الدفع كاش تلقائيًا
      const paymentResult = await query(
        `INSERT INTO payments (member_id, subscription_id, amount, payment_type, payment_method, notes, received_by)
         VALUES ($1, $2, $3, 'subscription', 'cash', $4, $5) RETURNING *`,
        [member_id, subscription.id, price_paid, payment_notes || null, req.user.id]
      );

      res.status(201).json({
        success: true,
        subscription,
        payment: paymentResult.rows[0],
      });
    } catch (error) {
      console.error('خطأ في إنشاء الاشتراك:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// عرض الاشتراكات اللي قاربت تخلص (للتنبيهات وداشبورد المتابعة)
// GET /api/subscriptions/expiring?days=3
router.get('/expiring', authenticate, async (req, res) => {
  const days = parseInt(req.query.days) || 3;
  try {
    const result = await query(
      `SELECT s.*, m.full_name, m.phone, m.whatsapp_number, m.member_code, mp.name as plan_name
       FROM subscriptions s
       JOIN members m ON m.id = s.member_id
       JOIN membership_plans mp ON mp.id = s.plan_id
       WHERE s.status = 'active'
         AND s.end_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + ($1 || ' days')::interval)
       ORDER BY s.end_date ASC`,
      [days]
    );
    res.json({ success: true, subscriptions: result.rows });
  } catch (error) {
    console.error('خطأ في جلب الاشتراكات المنتهية:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// تجميد اشتراك
// PATCH /api/subscriptions/:id/freeze
router.patch('/:id/freeze', authenticate, async (req, res) => {
  const { freeze_start_date, freeze_end_date } = req.body;
  try {
    const result = await query(
      `UPDATE subscriptions SET status = 'frozen', freeze_start_date = $1, freeze_end_date = $2
       WHERE id = $3 RETURNING *`,
      [freeze_start_date, freeze_end_date, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'الاشتراك غير موجود' });
    }
    res.json({ success: true, subscription: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تجميد الاشتراك:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// إعادة تفعيل اشتراك مجمد
// PATCH /api/subscriptions/:id/unfreeze
router.patch('/:id/unfreeze', authenticate, async (req, res) => {
  try {
    const result = await query(
      `UPDATE subscriptions SET status = 'active', freeze_start_date = NULL, freeze_end_date = NULL
       WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'الاشتراك غير موجود' });
    }
    res.json({ success: true, subscription: result.rows[0] });
  } catch (error) {
    console.error('خطأ في إلغاء تجميد الاشتراك:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
