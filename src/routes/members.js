// ============================================
// مسارات إدارة الأعضاء (الأعضاء/العملاء)
// ============================================
const express = require('express');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ----------------------------------
// دالة توليد كود عضوية فريد مكون من 7 أرقام
// ----------------------------------
async function generateUniqueMemberCode() {
  let code;
  let isUnique = false;
  let attempts = 0;

  while (!isUnique && attempts < 20) {
    code = Math.floor(1000000 + Math.random() * 9000000).toString(); // رقم من 7 خانات
    const existing = await query('SELECT id FROM members WHERE member_code = $1', [code]);
    if (existing.rows.length === 0) {
      isUnique = true;
    }
    attempts++;
  }

  if (!isUnique) {
    throw new Error('تعذّر توليد كود فريد، حاول مرة أخرى');
  }

  return code;
}

// ----------------------------------
// إضافة عضو جديد
// POST /api/members
// ----------------------------------
router.post(
  '/',
  authenticate,
  [
    body('full_name').notEmpty().withMessage('اسم العضو مطلوب'),
    body('phone').notEmpty().withMessage('رقم الهاتف مطلوب'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const {
      full_name, phone, whatsapp_number, email, gender,
      birth_date, address, emergency_contact_name,
      emergency_contact_phone, notes,
    } = req.body;

    try {
      const memberCode = await generateUniqueMemberCode();

      const result = await query(
        `INSERT INTO members (
          member_code, full_name, phone, whatsapp_number, email, gender,
          birth_date, address, emergency_contact_name, emergency_contact_phone, notes
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        RETURNING *`,
        [
          memberCode, full_name, phone, whatsapp_number || phone, email || null,
          gender || null, birth_date || null, address || null,
          emergency_contact_name || null, emergency_contact_phone || null, notes || null,
        ]
      );

      res.status(201).json({ success: true, member: result.rows[0] });
    } catch (error) {
      console.error('خطأ في إضافة العضو:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// ----------------------------------
// البحث عن الأعضاء (بالكود، الاسم، أو رقم الهاتف)
// GET /api/members/search?q=...
// ----------------------------------
router.get('/search', authenticate, async (req, res) => {
  const { q } = req.query;

  if (!q || q.trim().length === 0) {
    return res.json({ success: true, members: [] });
  }

  try {
    const result = await query(
      `SELECT m.*,
        (SELECT row_to_json(s) FROM (
            SELECT sub.id, sub.end_date, sub.status, mp.name as plan_name
            FROM subscriptions sub
            JOIN membership_plans mp ON mp.id = sub.plan_id
            WHERE sub.member_id = m.id
            ORDER BY sub.end_date DESC LIMIT 1
        ) s) as latest_subscription
       FROM members m
       WHERE m.member_code ILIKE $1
          OR m.full_name ILIKE $1
          OR m.phone ILIKE $1
          OR m.whatsapp_number ILIKE $1
       ORDER BY m.full_name ASC
       LIMIT 20`,
      [`%${q.trim()}%`]
    );

    res.json({ success: true, members: result.rows });
  } catch (error) {
    console.error('خطأ في البحث:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// عرض كل الأعضاء (مع فلترة وترقيم صفحات)
// GET /api/members?page=1&limit=20&status=active
// ----------------------------------
router.get('/', authenticate, async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const offset = (page - 1) * limit;
  const status = req.query.status; // active | expired | all

  try {
    let whereClause = '';
    if (status === 'active') {
      whereClause = `WHERE EXISTS (
        SELECT 1 FROM subscriptions s WHERE s.member_id = m.id
        AND s.status = 'active' AND s.end_date >= CURRENT_DATE
      )`;
    } else if (status === 'expired') {
      whereClause = `WHERE NOT EXISTS (
        SELECT 1 FROM subscriptions s WHERE s.member_id = m.id
        AND s.status = 'active' AND s.end_date >= CURRENT_DATE
      )`;
    }

    const countResult = await query(`SELECT COUNT(*) FROM members m ${whereClause}`);
    const total = parseInt(countResult.rows[0].count);

    const result = await query(
      `SELECT m.*,
        (SELECT row_to_json(s) FROM (
            SELECT sub.id, sub.end_date, sub.status, mp.name as plan_name
            FROM subscriptions sub
            JOIN membership_plans mp ON mp.id = sub.plan_id
            WHERE sub.member_id = m.id
            ORDER BY sub.end_date DESC LIMIT 1
        ) s) as latest_subscription
       FROM members m
       ${whereClause}
       ORDER BY m.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    res.json({
      success: true,
      members: result.rows,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('خطأ في جلب الأعضاء:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// عرض عضو واحد بالتفصيل (مع اشتراكاته ومدفوعاته وحضوره)
// GET /api/members/:id
// ----------------------------------
router.get('/:id', authenticate, async (req, res) => {
  try {
    const memberResult = await query('SELECT * FROM members WHERE id = $1', [req.params.id]);
    if (memberResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }

    const subscriptions = await query(
      `SELECT s.*, mp.name as plan_name
       FROM subscriptions s JOIN membership_plans mp ON mp.id = s.plan_id
       WHERE s.member_id = $1 ORDER BY s.start_date DESC`,
      [req.params.id]
    );

    const payments = await query(
      `SELECT p.*, u.full_name as received_by_name
       FROM payments p LEFT JOIN users u ON u.id = p.received_by
       WHERE p.member_id = $1 ORDER BY p.payment_date DESC LIMIT 50`,
      [req.params.id]
    );

    const attendance = await query(
      `SELECT * FROM attendance WHERE member_id = $1 ORDER BY check_in_time DESC LIMIT 30`,
      [req.params.id]
    );

    res.json({
      success: true,
      member: memberResult.rows[0],
      subscriptions: subscriptions.rows,
      payments: payments.rows,
      attendance: attendance.rows,
    });
  } catch (error) {
    console.error('خطأ في جلب تفاصيل العضو:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تعديل بيانات عضو
// PUT /api/members/:id
// ----------------------------------
router.put('/:id', authenticate, async (req, res) => {
  const {
    full_name, phone, whatsapp_number, email, gender,
    birth_date, address, emergency_contact_name,
    emergency_contact_phone, notes, is_active,
  } = req.body;

  try {
    const result = await query(
      `UPDATE members SET
        full_name = COALESCE($1, full_name),
        phone = COALESCE($2, phone),
        whatsapp_number = COALESCE($3, whatsapp_number),
        email = $4, gender = $5, birth_date = $6, address = $7,
        emergency_contact_name = $8, emergency_contact_phone = $9,
        notes = $10, is_active = COALESCE($11, is_active)
       WHERE id = $12 RETURNING *`,
      [
        full_name, phone, whatsapp_number, email, gender, birth_date,
        address, emergency_contact_name, emergency_contact_phone, notes,
        is_active, req.params.id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }

    res.json({ success: true, member: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تعديل العضو:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// حذف عضو (الأونر فقط - منطقيًا، لكن هنسمح بيها هنا ونتحكم من الفرونت)
// DELETE /api/members/:id
// ----------------------------------
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const result = await query('DELETE FROM members WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }
    res.json({ success: true, message: 'تم حذف العضو بنجاح' });
  } catch (error) {
    console.error('خطأ في حذف العضو:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
