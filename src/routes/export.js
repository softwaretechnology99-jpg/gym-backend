// ============================================
// مسارات تصدير البيانات إلى إكسل (باك أب دوري)
// ============================================
const express = require('express');
const ExcelJS = require('exceljs');
const { query } = require('../db/pool');
const { authenticate, requireOwner } = require('../middleware/auth');

const router = express.Router();

// ----------------------------------
// تصدير كل الأعضاء إلى إكسل
// GET /api/export/members
// ----------------------------------
router.get('/members', authenticate, requireOwner, async (req, res) => {
  try {
    const result = await query(
      `SELECT m.member_code, m.full_name, m.phone, m.whatsapp_number, m.email,
              m.gender, m.birth_date, m.address, m.is_active, m.created_at,
              (SELECT mp.name FROM subscriptions s JOIN membership_plans mp ON mp.id = s.plan_id
               WHERE s.member_id = m.id ORDER BY s.end_date DESC LIMIT 1) as current_plan,
              (SELECT s.end_date FROM subscriptions s
               WHERE s.member_id = m.id ORDER BY s.end_date DESC LIMIT 1) as subscription_end_date
       FROM members m ORDER BY m.created_at DESC`
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('الأعضاء');

    sheet.columns = [
      { header: 'كود العضوية', key: 'member_code', width: 15 },
      { header: 'الاسم', key: 'full_name', width: 25 },
      { header: 'الهاتف', key: 'phone', width: 18 },
      { header: 'واتساب', key: 'whatsapp_number', width: 18 },
      { header: 'البريد الإلكتروني', key: 'email', width: 25 },
      { header: 'النوع', key: 'gender', width: 10 },
      { header: 'تاريخ الميلاد', key: 'birth_date', width: 15 },
      { header: 'العنوان', key: 'address', width: 30 },
      { header: 'نشط؟', key: 'is_active', width: 10 },
      { header: 'الخطة الحالية', key: 'current_plan', width: 18 },
      { header: 'تاريخ انتهاء الاشتراك', key: 'subscription_end_date', width: 20 },
      { header: 'تاريخ التسجيل', key: 'created_at', width: 18 },
    ];

    sheet.getRow(1).font = { bold: true };
    result.rows.forEach((row) => sheet.addRow(row));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=members_${Date.now()}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('خطأ في تصدير الأعضاء:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تصدير المدفوعات بفترة معينة إلى إكسل
// GET /api/export/payments?from=2025-01-01&to=2025-01-31
// ----------------------------------
router.get('/payments', authenticate, requireOwner, async (req, res) => {
  const { from, to } = req.query;
  try {
    const result = await query(
      `SELECT p.payment_date, m.member_code, m.full_name, p.amount, p.payment_type,
              p.payment_method, p.notes, u.full_name as received_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN users u ON u.id = p.received_by
       WHERE p.payment_date::date BETWEEN $1 AND $2
       ORDER BY p.payment_date DESC`,
      [from, to]
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('المدفوعات');

    sheet.columns = [
      { header: 'التاريخ', key: 'payment_date', width: 20 },
      { header: 'كود العضو', key: 'member_code', width: 15 },
      { header: 'اسم العضو', key: 'full_name', width: 25 },
      { header: 'المبلغ', key: 'amount', width: 12 },
      { header: 'نوع الدفعة', key: 'payment_type', width: 18 },
      { header: 'طريقة الدفع', key: 'payment_method', width: 12 },
      { header: 'ملاحظات', key: 'notes', width: 30 },
      { header: 'استلمها', key: 'received_by_name', width: 20 },
    ];

    sheet.getRow(1).font = { bold: true };
    result.rows.forEach((row) => sheet.addRow(row));

    const total = result.rows.reduce((sum, p) => sum + parseFloat(p.amount), 0);
    sheet.addRow({});
    const totalRow = sheet.addRow({ payment_type: 'الإجمالي', amount: total });
    totalRow.font = { bold: true };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=payments_${Date.now()}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('خطأ في تصدير المدفوعات:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// تصدير سجل الحضور بفترة معينة
// GET /api/export/attendance?from=2025-01-01&to=2025-01-31
// ----------------------------------
router.get('/attendance', authenticate, requireOwner, async (req, res) => {
  const { from, to } = req.query;
  try {
    const result = await query(
      `SELECT a.check_in_time, a.check_out_time, m.member_code, m.full_name
       FROM attendance a JOIN members m ON m.id = a.member_id
       WHERE a.check_in_time::date BETWEEN $1 AND $2
       ORDER BY a.check_in_time DESC`,
      [from, to]
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('الحضور');

    sheet.columns = [
      { header: 'كود العضو', key: 'member_code', width: 15 },
      { header: 'اسم العضو', key: 'full_name', width: 25 },
      { header: 'وقت الدخول', key: 'check_in_time', width: 20 },
      { header: 'وقت الخروج', key: 'check_out_time', width: 20 },
    ];

    sheet.getRow(1).font = { bold: true };
    result.rows.forEach((row) => sheet.addRow(row));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=attendance_${Date.now()}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('خطأ في تصدير الحضور:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

// ----------------------------------
// نسخة احتياطية كاملة (كل الجداول الأساسية في ملف واحد متعدد الأوراق)
// GET /api/export/full-backup
// ----------------------------------
router.get('/full-backup', authenticate, requireOwner, async (req, res) => {
  try {
    const workbook = new ExcelJS.Workbook();

    // ورقة الأعضاء
    const membersData = await query('SELECT * FROM members ORDER BY created_at DESC');
    const membersSheet = workbook.addWorksheet('الأعضاء');
    if (membersData.rows.length > 0) {
      membersSheet.columns = Object.keys(membersData.rows[0]).map((key) => ({ header: key, key, width: 18 }));
      membersSheet.getRow(1).font = { bold: true };
      membersData.rows.forEach((row) => membersSheet.addRow(row));
    }

    // ورقة الاشتراكات
    const subsData = await query(
      `SELECT s.*, mp.name as plan_name FROM subscriptions s JOIN membership_plans mp ON mp.id = s.plan_id ORDER BY s.created_at DESC`
    );
    const subsSheet = workbook.addWorksheet('الاشتراكات');
    if (subsData.rows.length > 0) {
      subsSheet.columns = Object.keys(subsData.rows[0]).map((key) => ({ header: key, key, width: 18 }));
      subsSheet.getRow(1).font = { bold: true };
      subsData.rows.forEach((row) => subsSheet.addRow(row));
    }

    // ورقة المدفوعات
    const paymentsData = await query('SELECT * FROM payments ORDER BY payment_date DESC');
    const paymentsSheet = workbook.addWorksheet('المدفوعات');
    if (paymentsData.rows.length > 0) {
      paymentsSheet.columns = Object.keys(paymentsData.rows[0]).map((key) => ({ header: key, key, width: 18 }));
      paymentsSheet.getRow(1).font = { bold: true };
      paymentsData.rows.forEach((row) => paymentsSheet.addRow(row));
    }

    // ورقة الحضور
    const attendanceData = await query('SELECT * FROM attendance ORDER BY check_in_time DESC');
    const attendanceSheet = workbook.addWorksheet('الحضور');
    if (attendanceData.rows.length > 0) {
      attendanceSheet.columns = Object.keys(attendanceData.rows[0]).map((key) => ({ header: key, key, width: 18 }));
      attendanceSheet.getRow(1).font = { bold: true };
      attendanceData.rows.forEach((row) => attendanceSheet.addRow(row));
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=full_backup_${Date.now()}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('خطأ في النسخة الاحتياطية الكاملة:', error);
    res.status(500).json({ success: false, message: 'حدث خطأ في الخادم' });
  }
});

module.exports = router;
