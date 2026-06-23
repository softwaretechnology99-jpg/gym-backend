// ============================================
// مسارات المدربين، الحصص الجروب، وحجوزات التدريب الشخصي (PT)
// ============================================
const express = require('express');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { authenticate, requireOwner } = require('../middleware/auth');

const router = express.Router();

// ============================================
// المدربين
// ============================================

// عرض كل المدربين
router.get('/trainers', authenticate, async (req, res) => {
  try {
    const result = await query('SELECT * FROM trainers WHERE is_active = true ORDER BY full_name ASC');
    res.json({ success: true, trainers: result.rows });
  } catch (error) {
    console.error('خطأ في جلب المدربين:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// إضافة مدرب جديد
router.post(
  '/trainers',
  authenticate,
  [body('full_name').notEmpty().withMessage('اسم المدرب مطلوب')],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }
    const { full_name, phone, specialty, photo_url } = req.body;
    try {
      const result = await query(
        `INSERT INTO trainers (full_name, phone, specialty, photo_url) VALUES ($1,$2,$3,$4) RETURNING *`,
        [full_name, phone || null, specialty || null, photo_url || null]
      );
      res.status(201).json({ success: true, trainer: result.rows[0] });
    } catch (error) {
      console.error('خطأ في إضافة المدرب:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// تعديل مدرب
router.put('/trainers/:id', authenticate, async (req, res) => {
  const { full_name, phone, specialty, photo_url, is_active } = req.body;
  try {
    const result = await query(
      `UPDATE trainers SET full_name = COALESCE($1, full_name), phone = $2, specialty = $3,
       photo_url = $4, is_active = COALESCE($5, is_active) WHERE id = $6 RETURNING *`,
      [full_name, phone, specialty, photo_url, is_active, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'المدرب غير موجود' });
    }
    res.json({ success: true, trainer: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تعديل المدرب:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ============================================
// الحصص الجروب (Classes)
// ============================================

// عرض كل الحصص (مع اسم المدرب)
router.get('/classes', authenticate, async (req, res) => {
  try {
    const result = await query(
      `SELECT c.*, t.full_name as trainer_name
       FROM classes c LEFT JOIN trainers t ON t.id = c.trainer_id
       WHERE c.is_active = true ORDER BY c.day_of_week ASC, c.start_time ASC`
    );
    res.json({ success: true, classes: result.rows });
  } catch (error) {
    console.error('خطأ في جلب الحصص:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// إضافة حصة جديدة
router.post(
  '/classes',
  authenticate,
  [
    body('name').notEmpty().withMessage('اسم الحصة مطلوب'),
    body('day_of_week').isInt({ min: 0, max: 6 }).withMessage('يوم الأسبوع غير صحيح'),
    body('start_time').notEmpty().withMessage('وقت البداية مطلوب'),
    body('end_time').notEmpty().withMessage('وقت النهاية مطلوب'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }
    const { name, trainer_id, day_of_week, start_time, end_time, capacity } = req.body;
    try {
      const result = await query(
        `INSERT INTO classes (name, trainer_id, day_of_week, start_time, end_time, capacity)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [name, trainer_id || null, day_of_week, start_time, end_time, capacity || 20]
      );
      res.status(201).json({ success: true, class: result.rows[0] });
    } catch (error) {
      console.error('خطأ في إضافة الحصة:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// حجز عضو في حصة جروب
router.post('/classes/:classId/book', authenticate, async (req, res) => {
  const { member_id, booking_date } = req.body;
  try {
    // التحقق من السعة
    const classResult = await query('SELECT capacity FROM classes WHERE id = $1', [req.params.classId]);
    if (classResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'الحصة غير موجودة' });
    }

    const bookedCount = await query(
      `SELECT COUNT(*) FROM class_bookings WHERE class_id = $1 AND booking_date = $2 AND status = 'booked'`,
      [req.params.classId, booking_date]
    );

    if (parseInt(bookedCount.rows[0].count) >= classResult.rows[0].capacity) {
      return res.status(400).json({ success: false, message: 'الحصة ممتلئة بالكامل' });
    }

    const result = await query(
      `INSERT INTO class_bookings (class_id, member_id, booking_date) VALUES ($1,$2,$3) RETURNING *`,
      [req.params.classId, member_id, booking_date]
    );
    res.status(201).json({ success: true, booking: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'هذا العضو محجوز في هذه الحصة بالفعل' });
    }
    console.error('خطأ في حجز الحصة:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// عرض حجوزات حصة في تاريخ معين
router.get('/classes/:classId/bookings', authenticate, async (req, res) => {
  const { date } = req.query;
  try {
    const result = await query(
      `SELECT cb.*, m.full_name, m.member_code, m.phone
       FROM class_bookings cb JOIN members m ON m.id = cb.member_id
       WHERE cb.class_id = $1 AND cb.booking_date = $2 ORDER BY cb.created_at ASC`,
      [req.params.classId, date]
    );
    res.json({ success: true, bookings: result.rows });
  } catch (error) {
    console.error('خطأ في جلب حجوزات الحصة:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ============================================
// جلسات التدريب الشخصي (PT Sessions)
// ============================================

// حجز جلسة تدريب شخصي
router.post(
  '/pt-sessions',
  authenticate,
  [
    body('member_id').isUUID().withMessage('بيانات العضو غير صحيحة'),
    body('trainer_id').isUUID().withMessage('بيانات المدرب غير صحيحة'),
    body('session_date').isISO8601().withMessage('تاريخ الجلسة غير صحيح'),
    body('start_time').notEmpty().withMessage('وقت البداية مطلوب'),
    body('end_time').notEmpty().withMessage('وقت النهاية مطلوب'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { member_id, trainer_id, session_date, start_time, end_time, notes } = req.body;

    try {
      // التحقق من عدم تعارض المواعيد لنفس المدرب
      const conflict = await query(
        `SELECT id FROM pt_sessions WHERE trainer_id = $1 AND session_date = $2
         AND status = 'scheduled'
         AND (start_time, end_time) OVERLAPS ($3::time, $4::time)`,
        [trainer_id, session_date, start_time, end_time]
      );

      if (conflict.rows.length > 0) {
        return res.status(400).json({ success: false, message: 'المدرب لديه حجز آخر في هذا الوقت' });
      }

      const result = await query(
        `INSERT INTO pt_sessions (member_id, trainer_id, session_date, start_time, end_time, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [member_id, trainer_id, session_date, start_time, end_time, notes || null, req.user.id]
      );
      res.status(201).json({ success: true, session: result.rows[0] });
    } catch (error) {
      console.error('خطأ في حجز جلسة PT:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// عرض جلسات PT في تاريخ معين (أو لمدرب معين)
router.get('/pt-sessions', authenticate, async (req, res) => {
  const { date, trainer_id } = req.query;
  try {
    let sql = `
      SELECT ps.*, m.full_name as member_name, m.member_code, t.full_name as trainer_name
      FROM pt_sessions ps
      JOIN members m ON m.id = ps.member_id
      JOIN trainers t ON t.id = ps.trainer_id
      WHERE 1=1`;
    const params = [];

    if (date) {
      params.push(date);
      sql += ` AND ps.session_date = $${params.length}`;
    }
    if (trainer_id) {
      params.push(trainer_id);
      sql += ` AND ps.trainer_id = $${params.length}`;
    }
    sql += ' ORDER BY ps.session_date ASC, ps.start_time ASC';

    const result = await query(sql, params);
    res.json({ success: true, sessions: result.rows });
  } catch (error) {
    console.error('خطأ في جلب جلسات PT:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// تحديث حالة جلسة PT (تمت / إلغاء / لم يحضر)
router.patch('/pt-sessions/:id/status', authenticate, async (req, res) => {
  const { status } = req.body;
  if (!['completed', 'cancelled', 'no_show', 'scheduled'].includes(status)) {
    return res.status(400).json({ success: false, message: 'حالة غير صحيحة' });
  }
  try {
    const result = await query(
      'UPDATE pt_sessions SET status = $1 WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'الجلسة غير موجودة' });
    }
    res.json({ success: true, session: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تحديث حالة الجلسة:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
