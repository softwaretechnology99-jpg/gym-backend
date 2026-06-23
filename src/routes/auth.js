// ============================================
// مسارات تسجيل الدخول وإدارة المستخدمين (الأونر والريسبشن)
// ============================================
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { query } = require('../db/pool');
const { authenticate, requireOwner } = require('../middleware/auth');

const router = express.Router();

// ----------------------------------
// تسجيل الدخول
// POST /api/auth/login
// ----------------------------------
router.post(
  '/login',
  [
    body('username').notEmpty().withMessage('اسم المستخدم مطلوب'),
    body('password').notEmpty().withMessage('كلمة المرور مطلوبة'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { username, password } = req.body;

    try {
      const result = await query(
        'SELECT * FROM users WHERE username = $1 AND is_active = true',
        [username]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      }

      const user = result.rows[0];
      const passwordMatch = await bcrypt.compare(password, user.password_hash);

      if (!passwordMatch) {
        return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
      }

      const token = jwt.sign(
        {
          id: user.id,
          username: user.username,
          role: user.role,
          full_name: user.full_name,
        },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
      );

      res.json({
        success: true,
        token,
        user: {
          id: user.id,
          username: user.username,
          full_name: user.full_name,
          role: user.role,
        },
      });
    } catch (error) {
      console.error('خطأ في تسجيل الدخول:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// ----------------------------------
// جلب بيانات المستخدم الحالي
// GET /api/auth/me
// ----------------------------------
router.get('/me', authenticate, async (req, res) => {
  res.json({ success: true, user: req.user });
});

// ----------------------------------
// إضافة مستخدم جديد (موظف ريسبشن) - الأونر فقط
// POST /api/auth/users
// ----------------------------------
router.post(
  '/users',
  authenticate,
  requireOwner,
  [
    body('full_name').notEmpty().withMessage('الاسم مطلوب'),
    body('username').notEmpty().withMessage('اسم المستخدم مطلوب'),
    body('password').isLength({ min: 6 }).withMessage('كلمة المرور يجب أن تكون 6 أحرف على الأقل'),
    body('role').isIn(['owner', 'receptionist']).withMessage('الصلاحية غير صحيحة'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, message: errors.array()[0].msg });
    }

    const { full_name, username, password, role, phone } = req.body;

    try {
      const existing = await query('SELECT id FROM users WHERE username = $1', [username]);
      if (existing.rows.length > 0) {
        return res.status(400).json({ success: false, message: 'اسم المستخدم موجود من قبل، اختر اسم آخر' });
      }

      const passwordHash = await bcrypt.hash(password, 10);

      const result = await query(
        `INSERT INTO users (full_name, username, password_hash, role, phone)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, full_name, username, role, phone, created_at`,
        [full_name, username, passwordHash, role, phone || null]
      );

      res.status(201).json({ success: true, user: result.rows[0] });
    } catch (error) {
      console.error('خطأ في إضافة المستخدم:', error);
      res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
    }
  }
);

// ----------------------------------
// عرض كل المستخدمين - الأونر فقط
// GET /api/auth/users
// ----------------------------------
router.get('/users', authenticate, requireOwner, async (req, res) => {
  try {
    const result = await query(
      'SELECT id, full_name, username, role, phone, is_active, created_at FROM users ORDER BY created_at DESC'
    );
    res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('خطأ في جلب المستخدمين:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تعطيل/تفعيل مستخدم - الأونر فقط
// PATCH /api/auth/users/:id/toggle
// ----------------------------------
router.patch('/users/:id/toggle', authenticate, requireOwner, async (req, res) => {
  try {
    const result = await query(
      'UPDATE users SET is_active = NOT is_active WHERE id = $1 RETURNING id, is_active',
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }
    res.json({ success: true, user: result.rows[0] });
  } catch (error) {
    console.error('خطأ في تعديل حالة المستخدم:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
