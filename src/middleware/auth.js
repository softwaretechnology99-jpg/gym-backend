// ============================================
// Middleware: التحقق من تسجيل الدخول والصلاحيات
// ============================================
const jwt = require('jsonwebtoken');

// التحقق من وجود توكن صالح
function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'يجب تسجيل الدخول أولاً' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, username, role, full_name }
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'جلسة الدخول غير صالحة أو منتهية، سجّل الدخول مرة أخرى' });
  }
}

// التحقق من أن المستخدم "أونر" فقط (لشاشات معينة مثل التقارير والإعدادات)
function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') {
    return res.status(403).json({ success: false, message: 'هذه الصلاحية مخصصة للمدير فقط' });
  }
  next();
}

module.exports = { authenticate, requireOwner };
