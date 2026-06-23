// ============================================
// نظام إدارة الجيم - الملف الرئيسي للسيرفر
// ============================================
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/auth');
const memberRoutes = require('./routes/members');
const subscriptionRoutes = require('./routes/subscriptions');
const attendanceRoutes = require('./routes/attendance');
const paymentRoutes = require('./routes/payments');
const trainerRoutes = require('./routes/trainers');
const exportRoutes = require('./routes/export');

const { initScheduledJobs } = require('./services/scheduler');

const app = express();
const PORT = process.env.PORT || 5000;

// ============ Middleware عام ============
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: true,
}));
app.use(express.json({ limit: '5mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// تقييد عدد الطلبات لمنع الإساءة (خصوصًا على تسجيل الدخول)
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 دقيقة
  max: 300,
  message: { success: false, message: 'طلبات كثيرة جدًا، حاول بعد قليل' },
});
app.use('/api/', generalLimiter);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'محاولات تسجيل دخول كثيرة، حاول بعد 15 دقيقة' },
});
app.use('/api/auth/login', loginLimiter);

// ============ المسارات (Routes) ============
app.use('/api/auth', authRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/trainers', trainerRoutes);
app.use('/api/export', exportRoutes);

// فحص صحة السيرفر
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'السيرفر يعمل بشكل طبيعي', timestamp: new Date() });
});

// معالج المسارات غير الموجودة
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'المسار غير موجود' });
});

// معالج الأخطاء العام
app.use((err, req, res, next) => {
  console.error('خطأ عام:', err);
  res.status(500).json({ success: false, message: 'حدث خطأ غير متوقع في الخادم' });
});

// ============ تشغيل السيرفر ============
app.listen(PORT, () => {
  console.log(`✅ السيرفر يعمل على المنفذ ${PORT}`);
  console.log(`✅ البيئة: ${process.env.NODE_ENV || 'development'}`);
  initScheduledJobs();
});

module.exports = app;
