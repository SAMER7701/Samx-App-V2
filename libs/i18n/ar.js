// ================================================================
//  SAMX i18n — العربية (ar)
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
//  ⭐ v23.4: Batch 6.2a — Common/App/Auth/Nav/Service/Header
// ================================================================

(function() {
  'use strict';

  window.SAMX_i18n_ar = {

    // ─── Meta ───
    'meta.lang': 'ar',
    'meta.dir': 'rtl',
    'meta.name': 'العربية',
    'meta.copyright': 'جميع الحقوق محفوظة',
    'meta.poweredBy': 'تم بواسطة SAMX',

    // ─── Common ───
    'common.yes': 'نعم',
    'common.no': 'لا',
    'common.ok': 'موافق',
    'common.cancel': 'إلغاء',
    'common.save': 'حفظ',
    'common.delete': 'حذف',
    'common.edit': 'تعديل',
    'common.add': 'إضافة',
    'common.close': 'إغلاق',
    'common.back': 'عودة',
    'common.next': 'التالي',
    'common.previous': 'السابق',
    'common.search': 'بحث',
    'common.loading': 'جارٍ التحميل...',
    'common.confirm': 'تأكيد',
    'common.all': 'الكل',
    'common.none': 'لا شيء',
    'common.chooseBranch': '— اختر فرعاً —',
    'common.choose': '— اختر —',
    'common.searchPlaceholder': '🔍 بحث...',

    // ─── App ───
    'app.name': 'SAMX',
    'app.version': 'الإصدار',
    'app.tagline': 'نظام إدارة المبيعات',
    'app.description': 'نظام متكامل لإدارة ومتابعة مبيعات الفروع',
    'app.loading': 'جارٍ التحميل...',

    // ─── Auth ───
    'auth.login.title': 'تسجيل الدخول',
    'auth.username': 'اسم المستخدم',
    'auth.usernamePlaceholder': 'اسم المستخدم',
    'auth.password': 'كلمة المرور',
    'auth.passwordPlaceholder': '••••••••',
    'auth.remember': 'تذكرني لمدة 30 يوم',
    'auth.loginBtn': 'دخول',
    'auth.loggingBtn': '⏳...',
    'auth.logout': 'تسجيل خروج',
    'auth.welcome': 'مرحباً',
    'auth.tagline': 'نظام متكامل لإدارة ومتابعة الفروع',
    'auth.connection.online': '🟢 متصل',
    'auth.connection.offline': '🔴 غير متصل',
    'auth.errors.invalid': 'بيانات الدخول غير صحيحة',
    'auth.errors.empty': 'أدخل اسم المستخدم وكلمة المرور',
    'auth.errors.generic': 'خطأ: {error}',

    // ─── Nav ───
    'nav.home': 'الرئيسية',
    'nav.dashboard': 'لوحة المتابعة',
    'nav.kpi': 'مؤشرات الأداء',
    'nav.admin': 'لوحة المدير',
    'nav.monthly': 'المتابعة الشهرية',
    'nav.yoy': 'مقارنة سنوية',
    'nav.analytics': 'التحليلات',
    'nav.leaderboard': 'ترتيب الفروع',
    'nav.branches': 'إدارة الفروع',
    'nav.staff': 'إدارة الموظفين',
    'nav.users': 'إدارة المستخدمين',
    'nav.settings': 'الإعدادات',
    'nav.backup': 'النسخ الاحتياطي',
    'nav.activity': 'سجل النشاط',
    'nav.notifications': 'التنبيهات',
    'nav.mobile.dashboard': 'المتابعة',
    'nav.mobile.kpi': 'KPI',
    'nav.mobile.monthly': 'شهري',
    'nav.mobile.leaderboard': 'ترتيب',
    'nav.mobile.home': 'الرئيسية',
    'nav.mobile.more': 'المزيد',

    // ─── Service (Welcome) ───
    'service.welcome.title': 'مرحباً {name} 👋',
    'service.welcome.subtitle': 'اختر الخدمة التي تريد الدخول إليها',
    'service.dashboard.title': 'لوحة المتابعة',
    'service.dashboard.sub': 'إدخال ومتابعة المبيعات',
    'service.dashboard.tooltip': 'لوحة المتابعة اليومية',
    'service.kpi.title': 'مؤشرات الأداء',
    'service.kpi.sub': 'UPT / ATV / التحقيق',
    'service.kpi.tooltip': 'UPT و ATV ومؤشرات الأداء',
    'service.admin.title': 'لوحة المدير',
    'service.admin.sub': 'نظرة شاملة',
    'service.admin.tooltip': 'نظرة شاملة على الفروع',
    'service.monthly.title': 'المتابعة الشهرية',
    'service.monthly.sub': 'تطور المبيعات',
    'service.monthly.tooltip': 'التارجت والمبيعات الشهرية',
    'service.yoy.title': 'مقارنة سنوية',
    'service.yoy.sub': 'YoY',
    'service.yoy.tooltip': 'مقارنة سنة بسنة',
    'service.analytics.title': 'التحليلات',
    'service.analytics.sub': 'اتجاه المبيعات',
    'service.analytics.tooltip': 'تحليل اتجاه المبيعات',
    'service.leaderboard.title': 'ترتيب الفروع',
    'service.leaderboard.sub': 'أداء الفروع',
    'service.leaderboard.tooltip': 'أداء الفروع مرتباً',
    'service.branches.title': 'إدارة الفروع',
    'service.branches.sub': '{count} فرع',
    'service.branches.tooltip': 'إضافة وتعديل الفروع',
    'service.staff.title': 'إدارة الموظفين',
    'service.staff.sub': '{count} موظف',
    'service.staff.tooltip': 'إضافة وتعديل الموظفين',
    'service.users.title': 'إدارة المستخدمين',
    'service.users.sub': '{count} مستخدم',
    'service.users.tooltip': 'المدراء والمشرفين',

    // ─── Header ───
    'header.tooltips.search': 'بحث شامل',
    'header.tooltips.notifications': 'التنبيهات',
    'header.tooltips.offline': 'غير متصل',
    'header.tooltips.language.toAr': 'التبديل للعربية',
    'header.tooltips.language.toEn': 'Switch to English',
    'header.tooltips.settings': 'الإعدادات',
    'header.tooltips.theme.day': 'الوضع النهاري',
    'header.tooltips.theme.night': 'الوضع الليلي',
    'header.tooltips.activity': 'سجل النشاط',
    'header.tooltips.backup': 'النسخ الاحتياطي',
    'header.tooltips.logout': 'تسجيل خروج',
    'header.notifications.title': '🔔 التنبيهات',
    'header.notifications.clearAll': 'مسح الكل',
    'header.notifications.empty': 'لا توجد تنبيهات',
    'header.role.admin': 'مدير عام',
    'header.role.manager': 'مشرف',
    'header.role.branch_manager': 'مدير فرع',
    'header.role.cashier': 'بائع / كاشير',
    'header.role.viewer': 'مشاهد / مدقق',

    // ─── PWA ───
    'pwa.install.title': 'ثبّت التطبيق على هاتفك',
    'pwa.install.sub': 'يعمل بدون إنترنت',
    'pwa.install.btn': 'تثبيت',
    'pwa.installed': '✅ تم تثبيت التطبيق',
    'pwa.manualHint': 'افتح قائمة المتصفح → "إضافة إلى الشاشة الرئيسية"',

    // ─── Update ───
    'update.available': '🎉 إصدار جديد متوفر',
    'update.btn': 'تحديث',

    // ─── Lock ───
    'lock.title': '🔒 التطبيق مقفل',
    'lock.subtitle': 'أدخل كلمة المرور للمتابعة',
    'lock.passwordPlaceholder': 'كلمة المرور',
    'lock.unlockBtn': '🔓 فتح',
    'lock.logoutBtn': 'تسجيل خروج',
    'lock.errors.wrongPassword': 'كلمة المرور خاطئة',
    'lock.errors.userNotFound': 'المستخدم غير موجود',
    'lock.unlocked': '🔓 تم الفتح',

    // ─── Language ───
    'lang.ar': 'العربية',
    'lang.en': 'English',
    'lang.switch': 'تبديل اللغة',
    // ═══════════════════════════════════════════════════════
    //  Batch 6.2b — Dashboard Header + Filter + Live KPI
    // ═══════════════════════════════════════════════════════

    // ─── Morning Alert ───
    'notif.morning.title': 'تنبيه صباحي',
    'notif.morning.ok': 'حسناً',

    // ─── Dashboard Header ───
    'dashboard.title': '📊 لوحة المتابعة',
    'dashboard.subtitle': 'إدخال ومتابعة المبيعات اليومية',
    'dashboard.backTooltip': 'عودة للرئيسية',

    // ─── Dashboard Filter ───
    'dashboard.filter.date': '📅 التاريخ',
    'dashboard.filter.branch': '🏬 الفرع',
    'dashboard.filter.today': 'اليوم',
    'dashboard.filter.yesterday': 'أمس',
    'dashboard.filter.minus7': '-7',
    'dashboard.filter.plus1': '+1',

    // ─── Historical Mode Notice ───
    'dashboard.historical.notice': 'وضع الإدخال التاريخي — تعدّل بيانات {day} ({date})',
    'dashboard.historical.backToday': 'اليوم',

    // ─── Empty State ───
    'dashboard.empty.selectBranch': 'اختر فرعاً للبدء',

    // ─── Live KPI Section ───
    'dashboard.live.title': '⚡ مؤشرات مباشرة',
    'dashboard.live.totalBranch': '💰 إجمالي الفرع',
    'dashboard.live.staffPrefix': 'موظفين: ',
    'dashboard.live.extraPrefix': ' + إضافي: ',
    'dashboard.live.basePct': '🎯 % الأساسي',
    'dashboard.live.heroesPct': '🔥 % التحدي',
    'dashboard.live.championsPct': '🏆 % الأبطال',
    'dashboard.live.topSeller': '🌟 بطل اليوم',
    'dashboard.live.noTopSeller': '—',
    'dashboard.live.topSellerHint': '{sales} ({pct}%)',

    // ─── Smart Alerts (Computed) ───
    'dashboard.alert.noSalesToday': 'لم يتم تسجيل مبيعات اليوم بعد',
    'dashboard.alert.baseAchieved': 'تم تحقيق التارجت الأساسي ({pct}%) — واصل للتحدي',
    'dashboard.alert.heroesAchieved': 'ممتاز! تم تحقيق تارجت التحدي ({pct}%) — واصل للأبطال',
    'dashboard.alert.championsAchieved': 'رائع! تم تحقيق تارجت الأبطال ({pct}%)',
    // ═══════════════════════════════════════════════════════
    //  Batch 6.2c — Dashboard Targets + Inv/Pcs + Staff
    // ═══════════════════════════════════════════════════════

    // ─── Branch Targets Section ───
    'dashboard.target.title': '🎯 تارجت الفرع',
    'dashboard.target.baseLabel': '🎯 التارجت الأساسي',
    'dashboard.target.heroesLabel': '🔥 تارجت التحدي',
    'dashboard.target.championsLabel': '🏆 تارجت الأبطال',
    'dashboard.target.manualExtraLabel': '💰 مبيعات عامة (بدون موظف)',

    // ─── Invoice / Pieces Section ───
    'dashboard.invPcs.title': '📊 مؤشرات الفرع — الفواتير والقطع',
    'dashboard.invPcs.subtitle': 'أدخل عدد الفواتير وعدد القطع للفرع ككل في هذا اليوم',
    'dashboard.invPcs.invoicesLabel': '📄 عدد الفواتير',
    'dashboard.invPcs.invoicesHint': 'إجمالي عمليات البيع في اليوم',
    'dashboard.invPcs.piecesLabel': '📦 عدد القطع',
    'dashboard.invPcs.piecesHint': 'إجمالي القطع المباعة في اليوم',
    'dashboard.invPcs.uptLabel': '🎯 UPT — معدل القطع/فاتورة',
    'dashboard.invPcs.uptHint': '{pieces} ÷ {invoices}',
    'dashboard.invPcs.atvLabel': '💰 ATV — معدل قيمة الفاتورة',
    'dashboard.invPcs.atvHint': 'ر.س / فاتورة',

    // ─── Staff Table — Section Header & Actions ───
    'dashboard.staff.title': '💰 إدخال مبيعات الموظفين',
    'dashboard.staff.actions.excel': '📊 Excel',
    'dashboard.staff.actions.compare': '📊 مقارنة',
    'dashboard.staff.actions.markAllPresent': '✅ الكل حاضر',
    'dashboard.staff.actions.autoDistHint': '⚡ التوزيع تلقائي',
    'dashboard.staff.actions.clearAll': '🗑️ تصفير',

    // ─── Staff Table — Empty ───
    'dashboard.staff.empty': '⚠️ لا يوجد موظفون',

    // ─── Staff Table — Columns ───
    'dashboard.staff.table.attendance': 'حضور',
    'dashboard.staff.table.employee': 'الموظف',
    'dashboard.staff.table.target': '🎯 الأساسي',
    'dashboard.staff.table.heroesTarget': '🔥 التحدي',
    'dashboard.staff.table.championsTarget': '🏆 الأبطال',
    'dashboard.staff.table.sales': '💰 المبيعات',
    'dashboard.staff.table.basePct': '% أساسي',
    'dashboard.staff.table.heroesPct': '% تحدي',
    'dashboard.staff.table.championsPct': '% أبطال',

    // ─── Staff Table — Total Row ───
    'dashboard.staff.table.total': 'الإجمالي',
    'dashboard.staff.table.presentCount': '{count} حاضر',

    // ─── Staff Table — Pagination ───
    'dashboard.staff.pagination.prev': 'السابق',
    'dashboard.staff.pagination.next': 'التالي',
    'dashboard.staff.pagination.page': 'صفحة {current} من {total}',

    // ─── Staff Mobile Card ───
    'dashboard.staff.mobile.targetLabel': '🎯 الأساسي',
    'dashboard.staff.mobile.heroesLabel': '🔥 التحدي',
    'dashboard.staff.mobile.championsLabel': '🏆 الأبطال',
    'dashboard.staff.mobile.salesLabel': '💰 المبيعات المحققة',

    // ─── Staff Avatar ───
    'dashboard.staff.avatar.uploadTitle': 'تغيير صورة {name}',

    // ─── Chart Section ───
    'dashboard.chart.title': '📊 توزيع مبيعات الموظفين',
    // ═══════════════════════════════════════════════════════
    //  Batch 6.2d — Daily Summary Card + Share
    // ═══════════════════════════════════════════════════════

    // ─── Summary Card Labels ───
    'summary.reportBadge': 'تقرير أداء الفرع اليومي',
    'summary.label.totalSales': 'إجمالي مبيعات اليوم',
    'summary.label.ofBasicTarget': 'من التارجت الأساسي',
    'summary.label.noTargetShort': 'التارجت غير محدد',
    'summary.label.targetsSection': 'مستويات التارجت لليوم',
    'summary.label.baseTarget': 'التارجت الأساسي',
    'summary.label.heroesTarget': 'تحدي اليوم',
    'summary.label.championsTarget': 'تارجت الأبطال',
    'summary.quality.title': 'مؤشرات جودة المبيعات',
    'summary.quality.today': 'اليوم',
    'summary.quality.month': 'الشهر',
    'summary.quality.dailyTag': 'DAILY',
    'summary.quality.monthlyTag': 'MONTHLY',
    'summary.monthly.title': 'أداء الشهر',
    'summary.monthly.mtdSales': 'المبيعات التراكمية',
    'summary.monthly.target': 'تارجت الشهر',
    'summary.pace.title': 'وتيرة تحقيق التارجت الشهري',
    'summary.pace.ahead': 'متقدم على الخطة',
    'summary.pace.onPlan': 'حسب الخطة',
    'summary.pace.behind': 'متأخر عن الخطة',
    'summary.pace.unavailable': 'غير متاح',
    'summary.pace.actual': 'الإنجاز الفعلي',
    'summary.pace.expected': 'الإنجاز المتوقع حسب الخطة',
    'summary.pace.pointUnit': 'نقطة مئوية',
    'summary.pace.pointsUnit': 'نقاط مئوية',
    'summary.pace.noPlan': 'لم يُحدد تارجت الشهر بعد',
    'summary.stat.invoices': 'فواتير',
    'summary.stat.pieces': 'قطع',
    'summary.stat.upt': 'UPT',
    'summary.stat.atv': 'ATV',
    'summary.staff.heroesTitle': 'أبطال اليوم',
    'summary.staff.title': 'أبطال اليوم ({count})',
    'summary.staff.anonymous': 'موظف {n}',
    'summary.footer.systemTag': 'SAMX | Sales Management System',
    'summary.footer.poweredBy': 'SAMX | Sales Management System',
    'summary.shareBtn': '📤 مشاركة اللوحة',

    // ─── Summary Smart Messages ───
    'summary.msg.noTarget': 'لم يتم تحديد تارجت اليوم بعد',
    'summary.msg.noSales': 'لم يتم تسجيل مبيعات اليوم بعد',
    'summary.msg.exceededTitle': 'إنجاز رائع',
    'summary.msg.exceededBody': 'تجاوزنا التارجت الأساسي بفارق {extra} {currency}',
    'summary.msg.exceeded': '🎉 إنجاز رائع! تجاوزنا التارجت الأساسي بفارق {extra} (+{pct}%)',
    'summary.msg.closeTitle': 'أداء قريب من الهدف',
    'summary.msg.closeBody': 'باقي {remaining} {currency} لتحقيق التارجت الأساسي',
    'summary.msg.close': '💪 قريبون! باقي {remaining} لتحقيق التارجت',
    'summary.msg.lowTitle': 'فرصة للتعويض',
    'summary.msg.lowBody': 'نحتاج دفعة غداً بإذن الله — باقي {remaining} {currency}',
    'summary.msg.low': '⚠️ نحتاج دفعة غداً بإذن الله — باقي {remaining}',

    // ─── Share Modal ───
    'modal.share.title': 'مشاركة بطاقة اليوم',
    'modal.share.options': '⚙️ خيارات العرض',
    'modal.share.showNames': '👤 الأسماء',
    'modal.share.showAbsolute': '🔢 أرقام المبيعات',
    'modal.share.showInvoices': '📄 الفواتير',
    'modal.share.showPieces': '📦 القطع',
    'modal.share.showUPT': '🎯 UPT',
    'modal.share.showATV': '💰 ATV',
    'modal.share.sort': '📊 ترتيب الموظفين',
    'modal.share.sort.best': '🏆 الأفضل أولاً',
    'modal.share.sort.attendance': '📋 حسب الحضور',
    'modal.share.sort.alphabetical': '🔤 أبجدياً',
    'modal.share.preview': '👁️ معاينة مباشرة',
    'modal.share.btnImage': '📷 صورة',
    'modal.share.btnText': '💬 نص',
    'modal.share.btnCopy': '📋',
    'modal.share.hint': '💡 التعديلات تُطبَّق فوراً على البطاقة في اللوحة',

    // ─── Share Text ───
    'share.text.reportTitle': '📊 تقرير مبيعات {company}',
    'share.text.branch': '🏬 {branch}',
    'share.text.dateLine': '📅 {date} • {day}',
    'share.text.totalSales': '💰 إجمالي المبيعات: {amount}',
    'share.text.baseTarget': '🎯 التارجت الأساسي: {amount} ({pct}%)',
    'share.text.heroesTarget': '🔥 تارجت التحدي: {amount} ({pct}%)',
    'share.text.championsTarget': '🏆 تارجت الأبطال: {amount} ({pct}%)',
    'share.text.invoices': '📄 الفواتير: {count}',
    'share.text.pieces': '📦 القطع: {count}',
    'share.text.upt': '🎯 UPT: {value}',
    'share.text.atv': '💰 ATV: {value}',
    'share.text.staffListHeader': '👥 أداء الموظفين ({sort}):',
    'share.text.sortBy.best': 'الأعلى مبيعاً',
    'share.text.sortBy.attendance': 'حسب الحضور',
    'share.text.sortBy.alphabetical': 'أبجدياً',
    'share.text.staffBrief': '{n}. {name} — {pct}% {icon}',
    'share.text.staffFull': '{n}. {name} • {sales} • {pct}% {icon}',
    'share.text.staffFullNoSales': '{n}. {name} • {pct}% {icon}',   // ⭐ v23.9-FIX

    // ─── Share Forecast ───
    'share.forecast.title': '📊 *توقع نهاية الشهر*',
    'share.forecast.branch': '🏬 الفرع: {branch}',
    'share.forecast.month': '📅 الشهر: {month}',
    'share.forecast.currentSales': '💰 المبيعات الحالية: {amount}',
    'share.forecast.avgDaily': '📈 المعدل اليومي: {amount}',
    'share.forecast.daysRemaining': '📅 الأيام المتبقية: {count} يوم',
    'share.forecast.expectedSales': '🔮 *المتوقع نهاية الشهر: {amount}*',
    'share.forecast.target': '🎯 التارجت: {amount}',
    'share.forecast.expectedPct': '📊 النسبة المتوقعة: {pct}%',

    'modal.share.mobileHint': '💡 على الجوال: إذا تعذرت المشاركة أو التنزيل المباشر ستُفتح نافذة المعاينة للحفظ أو المشاركة الفورية',

    // ─── Share Toasts ───
    'toast.share.title': 'تقرير {branch}',
    'toast.share.generating': '⏳ جارٍ توليد الصورة...',
    'toast.share.noData': '⚠️ لا توجد بيانات للمشاركة',
    'toast.share.noDataCopy': '⚠️ لا توجد بيانات للنسخ',
    'toast.share.noBranch': '⚠️ اختر فرعاً أولاً',
    'toast.share.success': '✅ تمت المشاركة',
    'toast.share.copied': '📋 تم نسخ التقرير',
    'toast.share.imageFailed': '❌ فشل توليد الصورة — تحقق من الاتصال',
    'toast.share.imageCreateFailed': '❌ فشل إنشاء الصورة',
    'toast.share.imageDownloaded': '✅ تم تنزيل صورة التقرير بنجاح',
    'toast.share.imageDownloadedMobile': '✅ تم إرسال الصورة إلى مجلد التنزيلات (Downloads) — ولحفظها في المعرض أو إرسالها فوراً استخدم زر «مشاركة»',
    'toast.share.preparing': 'جاري تجهيز الصورة...',
    'toast.share.timeout': '⚠️ استغرق توليد الصورة وقتاً طويلاً — يرجى المحاولة مرة أخرى',
    'toast.share.previewOpened': '📷 تم تجهيز الصورة — اضغط «مشاركة» أو احفظها بالضغط المطوّل',
    'toast.share.nativeBlockedFallback': '📱 تعذرت المشاركة المباشرة — اضغط «مشاركة» أو احفظ الصورة من المعاينة',
    'toast.share.iosSaveHint': '💡 لحفظ الصورة على جهازك: اضغط مطوّلاً على الصورة أعلاه واختر «إضافة إلى الصور»',
    'toast.share.forecastCopied': '📋 تم نسخ التوقع',
    'toast.share.notCopied': 'لم يتم النسخ — يمكنك تحديده يدوياً:\n\n{text}',

    // ─── Test ───
    'test.hello': 'أهلاً بك في SAMX',
    'test.i18nWorks': 'نظام الترجمة يعمل',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.2e.1 — Days + KPI View
    // ═══════════════════════════════════════════════════════

    // ─── Days of Week ───
    'days.sun': 'الأحد',
    'days.mon': 'الإثنين',
    'days.tue': 'الثلاثاء',
    'days.wed': 'الأربعاء',
    'days.thu': 'الخميس',
    'days.fri': 'الجمعة',
    'days.sat': 'السبت',

    // ─── KPI View ───
    'kpi.title': '🎯 مؤشرات الأداء',
    'kpi.subtitle': 'UPT / ATV / نسبة التحقيق',
    'kpi.filter.date': '📅 التاريخ',
    'kpi.filter.branch': '🏬 الفرع',
    'kpi.filter.month': '📅 الشهر',
    'kpi.filter.chooseBranch': '— اختر فرعاً —',
    'kpi.empty.selectBranch': 'اختر فرعاً لعرض مؤشرات الأداء',
    'kpi.upt.today': '🎯 UPT — اليوم',
    'kpi.upt.unit': 'قطعة / فاتورة',
    'kpi.atv.today': '💰 ATV — اليوم',
    'kpi.atv.unit': 'ر.س / فاتورة',
    'kpi.achieve.today': '🎯 تحقيق الفرع — اليوم',
    'kpi.achieve.month': '🏆 تحقيق الفرع — الشهر',
    'kpi.month.title': '📅 مؤشرات الشهر ({month})',
    'kpi.month.upt': '🎯 UPT الشهر',
    'kpi.month.atv': '💰 ATV الشهر',
    'kpi.month.invoices': '📄 فواتير الشهر',
    'kpi.month.pieces': '📦 قطع الشهر',
    'kpi.month.activeDays': '📅 أيام نشطة',
    'kpi.trend.title': '📈 آخر 7 أيام — UPT و ATV',
    'kpi.trend.colDate': 'التاريخ',
    'kpi.trend.colDay': 'اليوم',
    'kpi.trend.colSales': '💰 المبيعات',
    'kpi.trend.colInvoices': '📄 فواتير',
    'kpi.trend.colPieces': '📦 قطع',
    'kpi.trend.colUpt': '🎯 UPT',
    'kpi.trend.colAtv': '💵 ATV',
    'kpi.rank.title': '👥 ترتيب الموظفين — نسبة التحقيق اليوم',
    'kpi.rank.empty': 'لا توجد بيانات',
    'kpi.rank.sales': '💰 المبيعات',
    'kpi.rank.target': '🎯 التارجت',
    'kpi.rank.pct': 'نسبة التحقيق',
    'kpi.staff.title': '📊 أداء الموظفين — الشهر ({month})',
    'kpi.staff.colNum': '#',
    'kpi.staff.colEmployee': 'الموظف',
    'kpi.staff.colSales': '💰 المبيعات',
    'kpi.staff.colTarget': '🎯 التارجت',
    'kpi.staff.colDays': '📅 أيام',
    'kpi.staff.colPct': '% التحقيق',
    'kpi.noData.title': 'لم يتم إدخال بيانات لهذا اليوم بعد',
    'kpi.noData.hint': 'ارجع إلى لوحة المتابعة لإدخال المبيعات والفواتير والقطع',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.2e.2 — Monthly View + Forecast
    // ═══════════════════════════════════════════════════════

    // ─── Monthly Header ───
    'monthly.title': '📅 المتابعة الشهرية',
    'monthly.subtitle': 'التارجت والمبيعات الشهرية',

    // ─── Monthly Filter ───
    'monthly.filter.month': '📅 الشهر',
    'monthly.filter.branch': '🏬 الفرع',
    'monthly.filter.choose': '— اختر —',
    'monthly.filter.baseTarget': '🎯 التارجت الأساسي',
    'monthly.filter.heroesTarget': '🔥 تارجت التحدي',
    'monthly.filter.championsTarget': '🏆 تارجت الأبطال',

    // ─── Monthly Actions ───
    'monthly.actions.import': '📥 استيراد Excel',
    'monthly.actions.distribute': '✏️ توزيع يدوي',
    'monthly.actions.pdf': '📄 PDF',
    'monthly.actions.excel': '📊 Excel احترافي',

    // ─── Monthly Empty ───
    'monthly.empty.select': 'اختر شهراً وفرعاً',

    // ─── Monthly Summary ───
    'monthly.summary.totalSales': '💰 إجمالي الشهر',
    'monthly.summary.basePct': '🎯 نسبة الأساسي',
    'monthly.summary.heroesPct': '🔥 نسبة التحدي',
    'monthly.summary.championsPct': '🏆 نسبة الأبطال',
    'monthly.summary.daysEntered': '📅 أيام مُدخلة',

    // ─── Monthly Forecast ───
    'monthly.forecast.title': '🔮 توقع نهاية الشهر',
    'monthly.forecast.current': 'جاري',
    'monthly.forecast.pastMonth': 'شهر ماضي',
    'monthly.forecast.share': '📤 مشاركة',
    'monthly.forecast.noData.title': 'لم يتم إدخال مبيعات لهذا الشهر بعد',
    'monthly.forecast.noData.hint': 'ابدأ بإدخال المبيعات اليومية لرؤية التوقع',
    'monthly.forecast.basedOn': 'بناءً على معدل {avg} يومياً خلال {days} يوم نشط',
    'monthly.forecast.currentSales': '💰 المبيعات الحالية',
    'monthly.forecast.expected': '🔮 المتوقع نهاية الشهر',
    'monthly.forecast.target': '🎯 التارجت',
    'monthly.forecast.expectedPct': '📊 النسبة المتوقعة',
    'monthly.forecast.currentLabel': 'الحالي: {value}',
    'monthly.forecast.expectedLabel': 'المتوقع: {value}',
    'monthly.forecast.targetLabel': 'التارجت: {value}',
    'monthly.forecast.pct0': '0%',
    'monthly.forecast.pct50': '50%',
    'monthly.forecast.pct100': '100% (التارجت)',
    'monthly.forecast.remainingDays': '📅 الأيام المتبقية',
    'monthly.forecast.daysUnit': '{count} يوم',
    'monthly.forecast.ofTotalDays': 'من أصل {total} يوم',
    'monthly.forecast.avgDaily': '📈 المعدل اليومي',
    'monthly.forecast.basedOnActiveDays': 'بناءً على {count} يوم نشط',
    'monthly.forecast.requiredDaily': '⚡ المطلوب يومياً',
    'monthly.forecast.forTarget': 'لتحقيق التارجت',
    'monthly.forecast.expectedSurplus': '🎉 الفائض المتوقع',
    'monthly.forecast.aboveTarget': 'فوق التارجت',
    'monthly.forecast.confidence': 'مستوى الثقة:',
    'monthly.forecast.confidenceHigh': '🟢 عالي',
    'monthly.forecast.confidenceMedium': '🟡 متوسط',
    'monthly.forecast.confidenceLow': '🔴 منخفض',
    'monthly.forecast.hint': '💡 التوقع تقريبي بناءً على الأداء الحالي',

    // ─── Forecast Status Labels ───
    'monthly.forecast.status.unavailable': 'غير متاح',
    'monthly.forecast.status.noData': 'لا توجد بيانات بعد',
    'monthly.forecast.status.excellent': 'توقع ممتاز — سيتحقق بأريحية',
    'monthly.forecast.status.achieving': 'متوقع تحقيق التارجت',
    'monthly.forecast.status.close': 'قريب من التارجت — يحتاج دفعة',
    'monthly.forecast.status.risky': 'خطر — يحتاج مجهود إضافي',
    'monthly.forecast.status.critical': 'حرج — بعيد عن التارجت',

    // ─── Monthly Chart ───
    'monthly.chart.title': '📈 تطور المبيعات',

    // ─── Monthly Day-by-Day ───
    'monthly.days.title': '📋 تفصيل يوم بيوم',
    'monthly.days.colDate': 'التاريخ',
    'monthly.days.colDay': 'اليوم',
    'monthly.days.colBase': '🎯 أساسي',
    'monthly.days.colHeroes': '🔥 تحدي',
    'monthly.days.colChampions': '🏆 أبطال',
    'monthly.days.colSales': '💰 المبيعات',
    'monthly.days.colBasePct': '% أساسي',
    'monthly.days.colHeroesPct': '% تحدي',
    'monthly.days.colChampionsPct': '% أبطال',
    'monthly.days.colCumulative': 'تراكمي',
    'monthly.days.today': '• اليوم',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.2e.3 — YoY + Analytics + Leaderboard + Admin
    // ═══════════════════════════════════════════════════════

    // ─── Months ───
    'months.1': 'يناير',
    'months.2': 'فبراير',
    'months.3': 'مارس',
    'months.4': 'أبريل',
    'months.5': 'مايو',
    'months.6': 'يونيو',
    'months.7': 'يوليو',
    'months.8': 'أغسطس',
    'months.9': 'سبتمبر',
    'months.10': 'أكتوبر',
    'months.11': 'نوفمبر',
    'months.12': 'ديسمبر',

    // ─── YoY View ───
    'yoy.title': '📆 المقارنة السنوية',
    'yoy.subtitle': 'مقارنة سنة بسنة (YoY)',
    'yoy.filter.year': 'السنة',
    'yoy.filter.branch': 'الفرع',
    'yoy.filter.choose': '— اختر —',
    'yoy.actions.export': '📊 تصدير',
    'yoy.empty.select': 'اختر فرعاً',
    'yoy.summary.totalCurrent': 'إجمالي {year}',
    'yoy.summary.totalPrevious': 'إجمالي {year}',
    'yoy.summary.growth': 'نسبة النمو',
    'yoy.chart.title': '📊 {current} vs {previous}',
    'yoy.compare.title': '📋 مقارنة شهرية',
    'yoy.compare.colMonth': 'الشهر',
    'yoy.compare.colDiff': 'الفارق',
    'yoy.compare.colGrowth': 'النمو',
    'yoy.compare.editHint': 'اضغط على أي رقم في عمودي السنوات للتعديل اليدوي المباشر',
    'yoy.compare.clickToEdit': 'اضغط للتعديل اليدوي',
    'yoy.compare.manualBadge': 'معدل يدوياً',
    'yoy.compare.saved': 'تم حفظ قيمة الشهر وتحديث المقارنة ✅',
    'yoy.compare.cleared': 'تمت استعادة قيمة الشهر من المبيعات اليومية ↩️',
    'yoy.compare.invalidNumber': 'يرجى إدخال رقم صحيح غير سالب ⚠️',
    'log.yoy.edit': 'تعديل رقم شهر في المقارنة السنوية',

    // ─── Analytics View ───
    'analytics.title': '📈 التحليلات',
    'analytics.subtitle': 'تحليل اتجاه المبيعات',
    'analytics.filter.branch': 'الفرع',
    'analytics.filter.range': 'المدة',
    'analytics.filter.choose': '— اختر —',
    'analytics.range.7': 'آخر 7 أيام',
    'analytics.range.14': 'آخر 14 يوم',
    'analytics.range.30': 'آخر 30 يوم',
    'analytics.range.90': 'آخر 90 يوم',
    'analytics.empty.select': 'اختر فرعاً',
    'analytics.summary.total': '📊 إجمالي المدة',
    'analytics.summary.avg': '📈 المتوسط اليومي',
    'analytics.summary.best': '🏆 أفضل يوم',
    'analytics.summary.days': '📅 عدد الأيام',
    'analytics.chart.title': '📈 اتجاه المبيعات',

    // ─── Leaderboard View ───
    'leaderboard.title': '🏆 ترتيب الفروع',
    'leaderboard.subtitle': 'ترتيب الفروع حسب الأداء',
    'leaderboard.today.title': 'ترتيب اليوم',
    'leaderboard.filter.date': 'التاريخ:',
    'leaderboard.actions.excel': '📊 Excel',
    'leaderboard.empty': 'لا بيانات',

    // ─── Admin View ───
    'admin.title': '👑 لوحة المدير',
    'admin.subtitle': 'نظرة شاملة على جميع الفروع',
    'admin.totals.title': '📊 إجمالي الفروع',
    'admin.totals.date': 'التاريخ:',
    'admin.kpi.totalBranches': '🏬 إجمالي الفروع',
    'admin.kpi.totalSales': '💰 إجمالي المبيعات',
    'admin.kpi.achieved': '✅ فروع حقّقت التارجت',
    'admin.kpi.registered': '✅ الفروع المسجلة',
    'admin.kpi.lagging': '🚨 فروع متأخرة',
    'admin.status.title': '📋 حالة الفروع',
    'admin.branch.staffCount': '{count} موظف',
    'admin.branch.presentCount': '{count} حاضر',
    'admin.branch.base': '🎯 الأساسي',
    'admin.branch.heroes': '🔥 التحدي',
    'admin.branch.champions': '🏆 الأبطال',
    'admin.status.unrecorded': 'لم يُسجَّل',
    'admin.status.recorded': '✅ تم الرصد',
    'admin.status.achieved': '✅ محقق',
    'admin.status.excellent': '✅ ممتاز',
    'admin.status.good': '⚠️ جيد',
    'admin.status.late': '🚨 متأخر',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.3a — Branches + Staff + Users
    // ═══════════════════════════════════════════════════════

    // ─── Branches View ───
    'branches.title': '🏬 إدارة الفروع',
    'branches.subtitle': '{count} فرع مسجل',
    'branches.noPermission': '⛔ ليس لديك صلاحية',
    'branches.importQuick.title': '📥 استيراد سريع من Excel',
    'branches.importQuick.sub': 'استورد الفروع والموظفين دفعة واحدة من ملف Excel',
    'branches.importQuick.btn': '📥 رفع ملف Excel',
    'branches.form.addTitle': '➕ إضافة فرع',
    'branches.form.editTitle': '✏️ تعديل فرع',
    'branches.form.name': 'الاسم',
    'branches.form.code': 'الكود',
    'branches.errors.nameCode': 'أدخل الاسم والكود',
    'branches.errors.codeUsed': 'الكود مستخدم',
    'branches.toast.edited': 'تم التعديل',
    'branches.toast.added': 'تمت الإضافة',
    'branches.toast.deleted': 'تم الحذف',
    'branches.confirm.delete': 'حذف الفرع؟ سيتم حذف موظفيه وبياناتهم.',
    'branches.list.title': '📋 الفروع ({count})',
    'branches.list.empty': 'لا نتائج',
    'branches.list.info': 'كود: {code} • موظفون: {count}',

    // ─── Staff View ───
    'staffView.title': '👥 إدارة الموظفين',
    'staffView.subtitle': '{count} موظف مسجل',
    'staffView.noPermission': '⛔ ليس لديك صلاحية',
    'staffView.form.addTitle': '➕ إضافة موظف',
    'staffView.form.editTitle': '✏️ تعديل موظف',
    'staffView.form.name': 'الاسم',
    'staffView.form.code': 'الرقم الوظيفي',
    'staffView.form.jobTitle': 'المسمى',
    'staffView.form.branch': 'الفرع',
    'staffView.form.choose': '— اختر —',
    'staffView.errors.incomplete': 'أكمل جميع الحقول',
    'staffView.toast.edited': 'تم التعديل',
    'staffView.toast.added': 'تمت الإضافة',
    'staffView.toast.deleted': 'تم الحذف',
    'staffView.confirm.delete': 'حذف الموظف؟',
    'staffView.list.title': '👥 الموظفون ({count})',
    'staffView.list.searchPlaceholder': '🔍 بحث بالاسم أو الرقم...',
    'staffView.list.colPhoto': 'الصورة',
    'staffView.list.colName': 'الاسم',
    'staffView.list.colJob': 'المسمى',
    'staffView.list.colCode': 'الرقم',
    'staffView.list.colBranch': 'الفرع',
    'staffView.list.colActions': 'إجراءات',

    // ─── Users View ───
    'users.title': '🔐 إدارة المستخدمين',
    'users.subtitle': '{count} مستخدم',
    'users.noPermission': '⛔ مدير عام فقط',
    'users.form.addTitle': '➕ إضافة مستخدم',
    'users.form.editTitle': '✏️ تعديل',
    'users.form.fullName': 'الاسم الكامل',
    'users.form.username': 'اسم المستخدم',
    'users.form.password': 'كلمة المرور',
    'users.form.role': 'الدور',
    'users.form.branch': 'الفرع',
    'users.form.choose': '— اختر —',
    'users.form.permissions': '🔐 الصلاحيات',
    'users.errors.nameUser': 'أدخل الاسم واسم المستخدم',
    'users.errors.passwordShort': 'كلمة المرور 4 أحرف على الأقل',
    'users.errors.userExists': 'اسم المستخدم موجود',
    'users.toast.edited': 'تم التعديل',
    'users.toast.added': 'تمت الإضافة',
    'users.toast.deleted': 'تم الحذف',
    'users.toast.cannotDeleteSelf': '⚠️ لا يمكنك حذف حسابك الحالي',
    'users.toast.cannotDeleteLastAdmin': '⚠️ لا يمكن حذف آخر مدير عام في النظام',
    'users.confirm.delete': 'حذف المستخدم "{name}"؟',
    'users.list.title': '👤 المستخدمون ({count})',
    'users.list.you': '(أنت)',
    'users.list.colName': 'الاسم',
    'users.list.colUser': 'المستخدم',
    'users.list.colRole': 'الدور',
    'users.list.colBranch': 'الفرع',
    'users.list.colActions': 'إجراءات',

    // ─── Permissions ───
    'permissions.enterDailySales': 'إدخال المبيعات اليومية',
    'permissions.editTarget': 'تعديل التارجت',
    'permissions.manageBranches': 'إدارة الفروع',
    'permissions.manageStaff': 'إدارة الموظفين',
    'permissions.exportReports': 'تصدير التقارير',
    'permissions.viewFinancialReports': 'رؤية التقارير المالية',
    'permissions.editPastDays': 'تعديل مبيعات الأيام السابقة',
    'toast.dateLocked': 'هذا التاريخ مقفل ولا يمكن تعديله 🔒',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.3b.1 — Settings Modal: Shell + Appearance + Colors + Layout
    // ═══════════════════════════════════════════════════════

    // ─── Settings Modal Shell ───
    'settings.title': '⚙️ الإعدادات',
    'settings.saveFooter': '💾 حفظ الإعدادات',
    'settings.closeFooter': 'إغلاق',

    // ─── Settings Tabs (labels only — emoji in const) ───
    'settings.tabs.appearance': 'المظهر والسمة',
    'settings.tabs.identity': 'الهوية والمنشأة',
    'settings.tabs.labels': 'المصطلحات والقطاع',
    'settings.tabs.system': 'النظام والبيانات',
    'settings.tabs.colors': 'الألوان',
    'settings.tabs.layout': 'التخطيط',
    'settings.tabs.language': 'اللغة',
    'settings.tabs.about': 'عن التطبيق',
    'settings.tabs.data': 'البيانات',

    // ─── Appearance Tab ───
    'settings.appearance.fontSize': '📝 حجم الخط',
    'settings.appearance.small': 'صغير',
    'settings.appearance.large': 'كبير',
    'settings.appearance.currentSize': 'الحجم الحالي: {size}px',
    'settings.appearance.fontFamily': '🔤 نوع الخط',
    'settings.appearance.density': '📐 كثافة الواجهة',
    'settings.appearance.density.compact': 'مضغوطة',
    'settings.appearance.density.normal': 'عادية',
    'settings.appearance.density.cozy': 'مريحة',
    'settings.appearance.currencyFormat': '💰 شكل رمز العملة',
    'settings.appearance.currencySymbol': 'الرمز الرسمي (⃁)',
    'settings.appearance.currencyText': 'النص الصريح (ر.س)',
    'settings.appearance.currencyHint': 'يدعم الرمز الرسمي الجديد كافة الهواتف والحواسيب بدون أي رموز مفقودة.',
    'settings.appearance.presets': '🎨 ثيمات جاهزة',
    'settings.appearance.mode': '🌗 الوضع',
    'settings.appearance.mode.dark': '🌙 ليلي',
    'settings.appearance.mode.light': '☀️ نهاري',
    'settings.appearance.mode.auto': '🔄 تلقائي',
    'settings.appearance.lightTheme': '🎨 نمط الوضع النهاري',
    'settings.appearance.lightTheme.classic': '🌞 كلاسيكي',
    'settings.appearance.lightTheme.warm': '🍦 دافئ',
    'settings.appearance.lightTheme.gray': '🌫️ رمادي',

    // ─── Colors Tab ───
    'settings.colors.title': '🎨 لون الهوية الرئيسي',
    'settings.colors.subtitle': 'يُطبّق على الأزرار والعناصر المميزة',

    // ─── Layout Tab ───
    'settings.layout.staffPerPage': '👥 موظفون في الصفحة',
    'settings.layout.autoDist': '⚡ التوزيع التلقائي للتارجت',
    'settings.layout.autoDist.desc': 'عند التفعيل، يتم توزيع تارجت الفرع تلقائياً على الحاضرين.',
    'settings.layout.autoDist.on': '✅ مُفعّل',
    'settings.layout.autoDist.off': '⛔ معطّل',
    'settings.pace.title': '📈 هامش التفاوت لتصنيف الوتيرة الشهرية',
    'settings.pace.desc': 'يُصنَّف الأداء «حسب الخطة» إذا كان الفرق بين الإنجاز الفعلي والمتوقع ضمن ±{tol} نقاط مئوية.',
    'settings.pace.customLabel': 'قيمة مخصصة (± نقطة مئوية):',

    // ─── Theme Presets (Names + Descriptions) ───
    'theme.shiaka-gold.name': 'الشياكة الذهبي',
    'theme.shiaka-gold.desc': 'الثيم الرسمي — ذهبي وكحلي',
    'theme.royal-blue.name': 'الأزرق الملكي',
    'theme.royal-blue.desc': 'احترافي وأنيق',
    'theme.emerald-fresh.name': 'الزمردي المنعش',
    'theme.emerald-fresh.desc': 'مريح للعين',
    'theme.elegant-light.name': 'النهاري الكلاسيكي',
    'theme.elegant-light.desc': 'أبيض نقي وأنيق',
    'theme.warm-light.name': 'النهاري الدافئ',
    'theme.warm-light.desc': 'بيج مريح للعين',
    'theme.violet-lux.name': 'البنفسجي الفخم',
    'theme.violet-lux.desc': 'فخم ومميز',

    // ─── Color Palette Names ───
    'color.gold': 'ذهبي',
    'color.royal': 'أزرق ملكي',
    'color.emerald': 'أخضر زمردي',
    'color.violet': 'بنفسجي',
    'color.orange': 'برتقالي',
    'color.crimson': 'أحمر داكن',
    'color.teal': 'تركواز',
    'color.black': 'أسود أنيق',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.3b.2 — Identity + Labels + Language Info + About + Data
    // ═══════════════════════════════════════════════════════

    // ─── Identity Tab ───
    'settings.identity.intro.title': '🏢 هوية شركتك',
    'settings.identity.intro.desc': 'خصص الشعار والاسم والحقوق — ستظهر في كل مكان داخل التطبيق (الواجهات + التقارير).',
    'settings.identity.logo.title': '🖼️ شعار الشركة',
    'settings.identity.logo.preview': 'المعاينة',
    'settings.identity.logo.upload': '📁 رفع شعار جديد',
    'settings.identity.logo.remove': '🗑️ حذف الشعار المخصص',
    'settings.identity.logo.specs': '📏 الحجم الموصى به: 512×512 بكسل',
    'settings.identity.logo.formats': '🎨 الصيغ المدعومة: PNG • JPG • SVG • WebP',
    'settings.identity.logo.maxSize': '⚠️ الحد الأقصى: 500 كيلوبايت',
    'settings.identity.info.title': '📝 معلومات الشركة',
    'settings.identity.info.companyName': '🏢 اسم الشركة',
    'settings.identity.info.companyDesc': '💬 الوصف المختصر',
    'settings.identity.info.copyright': '©️ نص الحقوق',
    'settings.identity.info.namePlaceholder': 'مثال: SAMX',
    'settings.identity.info.descPlaceholder': 'مثال: إدارة المبيعات',
    'settings.identity.info.copyrightPlaceholder': 'مثال: © 2026 SAMX',
    'settings.identity.info.save': '💾 حفظ التغييرات',
    'settings.identity.wizard.title': '🧙 معالج الإعداد الأولي',
    'settings.identity.wizard.desc': 'أعد تشغيل المعالج لتحديث بياناتك خطوة بخطوة.',
    'settings.identity.wizard.restart': '🚀 إعادة تشغيل المعالج',
    'settings.identity.manage.title': '⚙️ إدارة الهوية',
    'settings.identity.manage.export': '📤 تصدير الهوية (JSON)',
    'settings.identity.manage.import': '📥 استيراد الهوية',
    'settings.identity.manage.reset': '🔄 إعادة تعيين للوضع الافتراضي',

    // ─── Labels Tab ───
    'settings.labels.intro.title': '🏷️ مسميات شركتك',
    'settings.labels.intro.desc': 'خصّص المصطلحات لتتناسب مع قطاعك. اختر قالباً جاهزاً أو حرّر يدوياً.',
    'settings.labels.templates.title': '🎯 قوالب جاهزة',
    'settings.labels.edit.title': '✏️ تحرير المسميات',
    'settings.labels.edit.branch': '🏬 الفرع (مفرد)',
    'settings.labels.edit.branchPlural': '🏬 الفروع (جمع)',
    'settings.labels.edit.staff': '👤 الموظف (مفرد)',
    'settings.labels.edit.staffPlural': '👥 الموظفون (جمع)',
    'settings.labels.edit.invoice': '📄 الفاتورة (مفرد)',
    'settings.labels.edit.invoicePlural': '📄 الفواتير (جمع)',
    'settings.labels.edit.piece': '📦 القطعة (مفرد)',
    'settings.labels.edit.piecePlural': '📦 القطع (جمع)',
    'settings.labels.edit.target': '🎯 التارجت',
    'settings.labels.edit.manager': '👔 المدير',
    'settings.labels.edit.hint': '💾 الحفظ تلقائي — التغييرات تُطبَّق فوراً',

    // ─── Sector Templates ───
    'sector.general.name': 'عام',
    'sector.general.desc': 'مناسب لأي شركة',
    'sector.retail.name': 'تجزئة / متاجر',
    'sector.retail.desc': 'معرض • بائع • قطع',
    'sector.restaurant.name': 'مطاعم / كافيهات',
    'sector.restaurant.desc': 'فرع • نادل • طلبات',
    'sector.pharmacy.name': 'صيدليات',
    'sector.pharmacy.desc': 'صيدلية • صيدلي • وصفات',
    'sector.custom.name': 'مخصص',
    'sector.custom.desc': 'تحرير يدوي كامل',

    // ─── Language Tab (extra info) ───
    'settings.language.intro.title': '🌍 لغة التطبيق',
    'settings.language.intro.desc': 'اختر لغة واجهة التطبيق. النصوص تُترجَم تلقائياً عبر نظام i18n.',
    'settings.language.choose': '🗣️ اختر اللغة',
    'settings.language.info.title': 'ℹ️ معلومات',
    'settings.language.info.current': 'اللغة الحالية',
    'settings.language.info.dir': 'الاتجاه',
    'settings.language.info.keys': 'عدد المفاتيح المُترجمة',
    'settings.language.ar': 'العربية',
    'settings.language.en': 'English',
    'settings.language.arDesc': 'RTL — من اليمين لليسار',
    'settings.language.enDesc': 'LTR — Left to Right',
    'settings.language.active': '✓ مفعَّلة',
    'settings.language.activeEn': '✓ Active',
    'settings.language.warning.title': '⚠️ ملاحظة مهمة',
    'settings.language.warning.desc': 'بعض الشاشات لم تُرحَّل بالكامل بعد — نعمل على ذلك تدريجياً في المراحل القادمة.',

    // ─── About Tab ───
    'settings.about.tagline': 'نظام متكامل لإدارة المبيعات',
    'settings.about.version': 'الإصدار',
    'settings.about.owner.title': '👤 المالك',
    'settings.about.owner.name': 'الاسم',
    'settings.about.dev.title': '👨‍💻 المطور',
    'settings.about.dev.name': 'الاسم',
    'settings.about.contact.title': '📞 التواصل والدعم',
    'settings.about.contact.whatsapp': 'واتساب الدعم',
    'settings.about.contact.email': 'البريد الإلكتروني',
    'settings.about.copyright.title': '📜 الحقوق',
    'settings.about.copyright.reserved': 'جميع الحقوق محفوظة',
    'settings.about.copyright.protected': 'هذا التطبيق محمي بموجب حقوق الملكية الفكرية',

    // ─── Data Tab ───
    'settings.data.title': '💾 إدارة البيانات',
    'settings.data.export': '📤 تصدير الإعدادات (JSON)',
    'settings.data.import': '📥 استيراد الإعدادات',
    'settings.data.reset': '🔄 إعادة تعيين الإعدادات',
    'settings.data.storage.title': '📊 معلومات التخزين',
    'settings.data.storage.branches': 'الفروع',
    'settings.data.storage.staff': 'الموظفون',
    'settings.data.storage.days': 'الأيام المُسجَّلة',
    'settings.data.storage.backups': 'النسخ الاحتياطية',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.3c — Search + Compare + Activity + Backup + Import + Bulk
    // ═══════════════════════════════════════════════════════

    // ─── Search Modal ───
    'search.placeholder': 'ابحث في الفروع، الموظفين، المستخدمين...',
    'search.empty.title': 'اكتب للبحث في كل البيانات',
    'search.empty.sub': 'فروع • موظفين • مستخدمين',
    'search.noResults': 'لا نتائج لـ "{query}"',
    'search.group.branches': '🏬 الفروع',
    'search.group.staff': '👥 الموظفون',
    'search.group.users': '🔐 المستخدمون',
    'search.type.branch': 'فرع',
    'search.type.staff': 'موظف',
    'search.type.user': 'مستخدم',
    'search.subtitle.branch': 'كود: {code} • {count} موظف',
    'search.subtitle.staff': '{job} • {branch} • رقم: {code}',
    'search.subtitle.user': '@{username} • {role}',

    // ─── Compare Modal ───
    'modal.compare.title': '📊 مقارنة الموظفين',
    'modal.compare.noBranch': 'اختر فرعاً أولاً',
    'modal.compare.noStaff': 'لا يوجد موظفون في هذا الفرع',
    'modal.compare.subtitle': 'ترتيب موظفي فرع {branch} بتاريخ {date}',
    'modal.compare.sales': '💰 المبيعات',
    'modal.compare.target': '🎯 الأساسي',
    'modal.compare.achievement': '📊 % الأساسي',
    'modal.compare.heroes': '🔥 التحدي',
    'modal.compare.champions': '🏆 الأبطال',

    // ─── Activity Log Modal (v23.22: سجل التدقيق المتقدم) ───
    'modal.activity.title': 'سجل التدقيق والعمليات',
    'modal.activity.subtitle': 'تتبع فوري ومحمي لكافة العمليات والتعديلات الحساسة',
    'modal.activity.empty': 'لا توجد عمليات مسجلة مطابقة للبحث أو التصفية',
    'modal.activity.clear': 'مسح السجل',
    'modal.activity.export': 'تصدير CSV',
    'modal.activity.searchPlaceholder': '🔍 بحث بالموظف، الفرع، أو العملية...',
    'modal.activity.stat.total': 'إجمالي العمليات',
    'modal.activity.stat.today': 'عمليات اليوم',
    'modal.activity.stat.sales': 'المبيعات والتارجت',
    'modal.activity.stat.security': 'أمان ونظام',
    'modal.activity.filter.all': 'الكل',
    'modal.activity.filter.sales': 'مبيعات',
    'modal.activity.filter.targets': 'تارجت',
    'modal.activity.filter.closes': 'اليوميات',
    'modal.activity.filter.users': 'المستخدمين',
    'modal.activity.filter.security': 'أمان',
    'modal.activity.filter.system': 'النظام',
    'modal.activity.filter.today': 'اليوم',

    // ─── Backup Modal ───
    'modal.backup.title': '💾 النسخ الاحتياطي',
    'modal.backup.info': '✅ نسخ تلقائية كل ساعة + نسخة يومية',
    'modal.backup.export': '⬇️ تصدير نسخة (JSON)',
    'modal.backup.import': '⬆️ استيراد نسخة',
    'modal.backup.auto.header': '📚 النسخ التلقائية ({count})',
    'modal.backup.auto.empty': 'لا توجد',
    'modal.backup.auto.restore': 'استعادة',
    'modal.backup.clearAll': '🗑️ حذف الكل',

    // ─── Import Modal (Monthly Target) ───
    'modal.import.title': '📥 استيراد التارجت الشهري',
    'modal.import.format.title': '📋 التنسيقات المدعومة:',
    'modal.import.format.basic': '• ورقة BASIC: التارجت الأساسي',
    'modal.import.format.challenge': '• ورقة Challenge: تارجت التحدي',
    'modal.import.format.champions': '• ورقة Champions (اختيارية): تارجت الأبطال',
    'modal.import.format.branch': '• كل فرع مع كوده واسمه',
    'modal.import.chooseFile': '📁 اختر ملف Excel',
    'modal.import.meta.month': '📅 الشهر المكتشف',
    'modal.import.meta.days': '📆 عدد الأيام',
    'modal.import.meta.basic': '✅ BASIC',
    'modal.import.meta.challenge': '🔥 Challenge',
    'modal.import.meta.champions': '🏆 Champions',
    'modal.import.meta.exists': 'موجود',
    'modal.import.meta.missing': 'غير موجود',
    'modal.import.stats.matched': '✅ فروع مطابقة',
    'modal.import.stats.unmatched': '⚠️ غير مطابقة (تخطي)',
    'modal.import.stats.conflicts': '🔔 عندها بيانات',
    'modal.import.unmatched.header': '⚠️ فروع في الملف غير موجودة في النظام (ستُتخطى):',
    'modal.import.unmatched.more': '... و {count} أكثر',
    'modal.import.conflicts.header': '🔔 فروع عندها بيانات مسبقة في {month} (سيتم استبدالها):',
    'modal.import.preview.header': '📋 الفروع المطابقة ({count})',
    'modal.import.col.code': 'كود',
    'modal.import.col.name': 'اسم الفرع',
    'modal.import.col.basic': '🎯 BASIC',
    'modal.import.col.challenge': '🔥 Challenge',
    'modal.import.col.champions': '🏆 Champions',
    'modal.import.col.status': 'حالة',
    'modal.import.note': '⚠️ الرمز ⚠️ يعني وجود اختلاف بين عمود "إجمالي الشهر" ومجموع الأعمدة اليومية — سيُستخدم المجموع (الأدق).',
    'modal.import.confirm': '✅ تأكيد الاستيراد ({count} فرع)',
    'modal.import.cancel': 'إلغاء',

    // ─── Bulk Import Modal ───
    'modal.bulk.title': '📥 استيراد الفروع والموظفين',
    'modal.bulk.format.title': '📋 تنسيق الملف المطلوب:',
    'modal.bulk.format.colA': 'عمود A: كود الفرع',
    'modal.bulk.format.colB': 'عمود B: اسم الفرع',
    'modal.bulk.format.colC': 'عمود C: اسم الموظف',
    'modal.bulk.format.colD': 'عمود D: الرقم الوظيفي',
    'modal.bulk.format.colE': 'عمود E (اختياري): المسمى الوظيفي',
    'modal.bulk.format.jobs': '💼 المسميات المتاحة:',
    'modal.bulk.format.jobsDefault': 'إذا كان العمود E فارغاً → "بائع" افتراضياً',
    'modal.bulk.format.skipFirst': '⚠️ الصف الأول يُعتبر عناوين ويتم تجاهله',
    'modal.bulk.chooseFile': '📁 اختر ملف Excel (.xlsx / .xls / .csv)',
    'modal.bulk.preview.title': '👁️ معاينة الاستيراد',
    'modal.bulk.stats.newBranches': 'فروع جديدة',
    'modal.bulk.stats.existingBranches': 'فروع موجودة',
    'modal.bulk.stats.newStaff': 'موظفين جدد',
    'modal.bulk.stats.duplicates': 'مكررون (تخطي)',
    'modal.bulk.newBranches.header': '✨ الفروع الجديدة:',
    'modal.bulk.existingBranches.header': '🔄 الفروع الموجودة (سيُضاف لها الموظفون):',
    'modal.bulk.existingBranches.count': '{count} موظف',
    'modal.bulk.newStaff.header': '👥 الموظفون الجدد ({count})',
    'modal.bulk.newStaff.hint': 'يمكنك تعديل المسمى الوظيفي لكل موظف 👇',
    'modal.bulk.col.employee': 'الموظف',
    'modal.bulk.col.code': 'الرقم',
    'modal.bulk.col.branch': 'الفرع',
    'modal.bulk.col.jobTitle': '💼 المسمى الوظيفي',
    'modal.bulk.duplicates.header': '⚠️ موظفون مكررون (سيتم تخطيهم):',
    'modal.bulk.duplicates.more': '... و {count} أكثر',
    'modal.bulk.conflicts.title': '⚠️ تنبيهات:',
    'modal.bulk.confirm': '✅ تأكيد الاستيراد ({branches} فرع + {staff} موظف)',
    'modal.bulk.cancel': 'إلغاء',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.4a.1 — Confirm + Alert dialogs
    // ═══════════════════════════════════════════════════════

    // ─── Confirm dialogs ───
    'confirm.logout': 'تسجيل الخروج؟',
    'confirm.restoreBackup': 'استعادة النسخة من {date}؟',
    'confirm.clearActivityLog': 'مسح سجل النشاط؟',
    'confirm.distributeTargets': 'توزيع التارجت على الحاضرين؟',
    'confirm.clearAllSales': 'تصفير المبيعات؟',
    'confirm.clearAllDistDays': 'تصفير جميع القيم؟',
    'confirm.clearDistribution': 'إزالة التوزيع؟',
    'confirm.removeLogo': 'حذف الشعار المخصص والعودة للشعار الافتراضي؟',
    'confirm.applySectorTemplate': 'تطبيق قالب "{name}"؟\n\nسيتم استبدال جميع المسميات الحالية.',
    'confirm.resetBranding': 'إعادة تعيين الهوية للوضع الافتراضي (SAMX)؟',
    'confirm.restartWizard': 'إعادة تشغيل معالج الإعداد الأولي؟\n\nملاحظة: لن يتم حذف البيانات الحالية.',
    'confirm.importBranding': 'استبدال الهوية الحالية؟',
    'confirm.importBackup': 'استبدال البيانات الحالية؟',
    'confirm.clearAllData': 'حذف جميع البيانات؟',
    'confirm.clearAllDataFinal': 'تأكيد أخير — لا يمكن التراجع!',
    'confirm.importSettings': 'استبدال الإعدادات الحالية؟',
    'confirm.resetSettings': 'إعادة تعيين جميع الإعدادات للوضع الافتراضي؟',
    'confirm.removeStaffPhoto': 'حذف صورة الموظف؟',

    // ─── Alert dialogs ───
    'alert.excel.libFailed': '⚠️ فشل تحميل مكتبة Excel — تحقق من الاتصال بالإنترنت',
    'alert.excel.sheetNotFound': '⚠️ لم يتم العثور على ورقة "BASIC" أو "Challenge" أو "Champions" في الملف.',
    'alert.excel.readError': 'خطأ في قراءة الملف: {error}',
    'alert.excel.emptyFile': 'الملف فارغ أو لا يحتوي على بيانات',
    'alert.excel.insufficientRows': 'الملف لا يحتوي على صفوف بيانات كافية',
    'alert.excel.noDateColumns': '⚠️ لم يتم العثور على أعمدة تواريخ في الملف.',
    'alert.import.noMonth': 'لم يتم تحديد الشهر',
    'alert.bulk.emptyFile': 'الملف فارغ أو لا يحتوي على بيانات صالحة',
    'alert.bulk.nothingToImport': 'لا يوجد شيء للاستيراد',
    'alert.setup.completeError': 'خطأ في إكمال الإعداد: {error}',
    'alert.logo.sizeTooLarge': 'حجم الشعار كبير جداً. الحد الأقصى 500 كيلوبايت',
    'alert.logo.unsupportedFormat': 'صيغة الشعار غير مدعومة. استخدم PNG أو JPG أو SVG أو WebP',
    'alert.photo.sizeTooLarge': 'حجم الصورة كبير جداً. الحد الأقصى 500 كيلوبايت',

    // ─── Confirm dialogs with dynamic counts (Import) ───
    'confirm.import.conflicts': '⚠️ تنبيه مهم\n\nيوجد {count} فرع عندها بيانات مسبقة في شهر {month}:\n{names}\n\nسيتم استبدال جميع البيانات الموجودة.\n\nهل تريد المتابعة؟',
    'confirm.import.conflicts.extra': ' و {count} آخرين',
    'confirm.import.mismatched': '⚠️ يوجد {count} فرع فيها اختلاف بين عمود "إجمالي الشهر" ومجموع الأعمدة اليومية.\n\nسيتم استخدام الإجمالي المحسوب من الأعمدة اليومية (الأدق).\n\nهل تريد المتابعة؟',
    'confirm.import.final': 'سيتم استيراد:\n• {branches} فرع مطابق\n• الشهر: {month}\n• عدد الأيام: {days}\n\nهل تريد المتابعة؟',
    'confirm.bulk.invalidJobs': '⚠️ يوجد {count} موظف بمسمى وظيفي غير معروف.\n\nسيتم تعيين "بائع" لهم تلقائياً.\n\nهل تريد المتابعة؟',
    'confirm.bulk.final': 'سيتم استيراد:\n• {branches} فرع جديد\n• {staff} موظف جديد\n\nهل تريد المتابعة؟',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.4a.2 — Toast Messages
    // ═══════════════════════════════════════════════════════

    // ─── Login / Session ───
    'toast.login.welcome': 'مرحباً {name}',

    // ─── Settings ───
    'toast.settings.saved': '✅ تم حفظ الإعدادات',
    'toast.settings.reset': '🔄 تم إعادة التعيين',
    'toast.settings.exported': '📤 تم تصدير الإعدادات',
    'toast.settings.imported': '📥 تم استيراد الإعدادات',

    // ─── Theme / Appearance ───
    'toast.theme.dark': '🌙 وضع ليلي',
    'toast.theme.light': '☀️ وضع نهاري',
    'toast.theme.auto': '🔄 وضع تلقائي',
    'toast.theme.applied': '🎨 تم تطبيق ثيم "{name}"',
    'toast.theme.colorChanged': '🎨 تم تغيير اللون إلى {name}',

    // ─── Attendance / Distribution ───
    'toast.attendance.allPresent': 'الكل حاضر ✅',
    'toast.attendance.distributed': 'وزّع على {count} حاضر',
    'toast.distribution.saved': 'تم الحفظ ({count} يوم)',
    'toast.distribution.cleared': 'تم الإزالة',
    'toast.distribution.evenly': 'تم التوزيع المتساوي',
    'toast.sales.reset': 'تم التصفير',

    // ─── PWA / Connection ───
    'toast.pwa.installed': '✅ تم التثبيت',
    'toast.pwa.appInstalled': '✅ تم تثبيت التطبيق',
    'toast.pwa.manualHint': 'افتح قائمة المتصفح → "إضافة إلى الشاشة الرئيسية"',
    'toast.connection.online': '🟢 متصل بالإنترنت',
    'toast.connection.offline': '🔴 غير متصل — البيانات محفوظة محلياً',

    // ─── Backup ───
    'toast.backup.trimmed': '⚠️ تم تقليل النسخ الاحتياطية لتوفير مساحة',
    'toast.backup.noSpace': '⚠️ لم تتوفر مساحة — حُذفت النسخ القديمة',
    'toast.backup.restored': '✅ تمت الاستعادة',
    'toast.backup.exported': 'تم التصدير',
    'toast.backup.imported': 'تم الاستيراد',
    'toast.backup.cleared': 'تم الحذف',

    // ─── Lock ───
    'toast.lock.unlocked': '🔓 تم الفتح',

    // ─── Import / Bulk ───
    'toast.import.loaded': '✅ تم تحميل {matched} فرع مطابق{unmatched}{conflicts}',
    'toast.import.unmatchedPart': ' • {count} غير مطابق',
    'toast.import.conflictsPart': ' • {count} عندها بيانات',
    'toast.import.success': '✅ تم استيراد {branches} فرع و {days} توزيع يومي',
    'toast.bulk.success': '✅ تم استيراد {branches} فرع و {staff} موظف',

    // ─── Navigation ───
    'toast.date.navigated': '📅 انتقلت إلى {date} — يمكنك تعديل البيانات',
    'toast.search.navigated': '↗️ تم الانتقال إلى {title}',

    // ─── Staff Photo ───
    'toast.photo.uploaded': '📸 تم رفع الصورة',
    'toast.photo.deleted': '🗑️ تم حذف الصورة',

    // ─── Branding / Identity ───
    'toast.branding.saved': '✅ تم حفظ الهوية',
    'toast.branding.logoUploaded': '🖼️ تم رفع الشعار بنجاح',
    'toast.branding.logoRemoved': '🗑️ تم حذف الشعار',
    'toast.branding.templateApplied': '✅ تم تطبيق قالب "{name}"',
    'toast.branding.customMode': '⚙️ يمكنك تحرير كل مسمى يدوياً',
    'toast.branding.exported': '📤 تم تصدير الهوية',
    'toast.branding.imported': '📥 تم استيراد الهوية',
    'toast.branding.reset': '🔄 تم إعادة التعيين',

    // ─── Migration ───
    'toast.migration.success': '✅ تم ترحيل بياناتك تلقائياً ({count} عنصر)',

    // ─── Setup Wizard ───
    'toast.setup.completed': '🎉 تم إعداد التطبيق بنجاح!',
    'toast.setup.logoUploaded': '🖼️ تم رفع الشعار',
    'toast.setup.incomplete': '⚠️ أكمل البيانات المطلوبة',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.4a.3 — Notifications + Morning Alert + Log Activity
    // ═══════════════════════════════════════════════════════

    // ─── Notifications (Smart) ───
    'notif.branchesNotRecorded.title': '⏰ فروع لم تسجل مبيعات اليوم',
    'notif.branchesNotRecorded.bodyOne': 'فرع {branch} لم يسجل بعد',
    'notif.branchesNotRecorded.bodyMany': '{count} فروع لم تسجل بعد: {list}',
    'notif.branchesNotRecorded.ellipsis': '...',
    'notif.heroesTarget.title': '🔥 تارجت التحدي!',
    'notif.heroesTarget.body': 'فرع {branch} حقق {pct}% من التحدي',
    'notif.championsTarget.title': '🏆 تارجت الأبطال!',
    'notif.championsTarget.body': 'فرع {branch} حقق {pct}% من الأبطال',
    'notif.lowAchievement.title': '⚠️ تحقيق منخفض',
    'notif.lowAchievement.body': 'فرع {branch} عند {pct}% فقط',
    'notif.confetti.title': '🔥 تارجت التحدي!',
    'notif.confetti.body': 'تم تحقيق تارجت التحدي ({pct}%)',
    'notif.confetti.championsTitle': '🏆 تارجت الأبطال!',
    'notif.confetti.championsBody': 'تم تحقيق تارجت الأبطال ({pct}%)',

    // ─── Morning Alert ───
    'morning.oneBranch': 'لم يتم إدخال مبيعات أمس في فرع: {branch}',
    'morning.manyBranches': 'لم يتم إدخال مبيعات أمس في {count} فروع: {list}',
    'morning.manyMore': ' و {count} أخرى',
    'morning.listSeparator': '، ',

    // ─── Activity Log (Action Titles) ───
    'log.unknown': 'غير معروف',
    'log.login': 'تسجيل دخول',
    'log.logout': 'تسجيل خروج',
    'log.branch.add': 'إضافة فرع',
    'log.branch.edit': 'تعديل فرع',
    'log.branch.delete': 'حذف فرع',
    'log.staff.add': 'إضافة موظف',
    'log.staff.edit': 'تعديل موظف',
    'log.staff.delete': 'حذف موظف',
    'log.user.add': 'إضافة مستخدم',
    'log.user.edit': 'تعديل مستخدم',
    'log.user.delete': 'حذف مستخدم',
    'log.settings.edit': 'تعديل الإعدادات',
    'log.settings.updated': 'تم تحديث الإعدادات العامة',
    'log.excel.daily': 'تصدير Excel',
    'log.excel.monthly': 'تصدير Excel شهري',
    'log.distribution.manual': 'توزيع يدوي',
    'log.import.monthly': 'استيراد تارجت شهري',
    'log.import.bulk': 'استيراد من Excel',
    'log.template.apply': 'تطبيق قالب قطاع',
    'log.branding.edit': 'تعديل الهوية',
    'log.branding.edited': 'تم تحديث بيانات الشركة',
    'log.branding.logoUpdate': 'تحديث الشعار',
    'log.branding.logoDelete': 'حذف الشعار',
    'log.branding.reset': 'إعادة تعيين الهوية',
    'log.setup.branchAdded': 'إضافة فرع (المعالج)',
    'log.setup.completed': 'إكمال معالج الإعداد',
    'log.backup.export': 'تصدير نسخة',
    'log.backup.import': 'استيراد نسخة',
    'log.backup.importDetails': '{branches} فرع، {staff} موظف',
    'log.clearAll': 'حذف جميع البيانات',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.4b.1 — PDF + CSV Exports
    // ═══════════════════════════════════════════════════════

    // ─── Shared Report Keys (KPIs) ───
    'report.kpi.totalSales': 'إجمالي المبيعات',
    'report.kpi.baseTarget': '🎯 التارجت الأساسي',
    'report.kpi.heroesTarget': '🔥 تارجت التحدي',
    'report.kpi.championsTarget': '🏆 تارجت الأبطال',
    'report.kpi.invoices': '📄 الفواتير',
    'report.kpi.pieces': '📦 القطع',
    'report.kpi.upt': '🎯 UPT',
    'report.kpi.atv': '💰 ATV',
    'report.kpi.attendance': 'الحضور',
    'report.kpi.basePct': '📊 نسبة الأساسي',
    'report.kpi.heroesPct': '📊 نسبة التحدي',
    'report.kpi.championsPct': '📊 نسبة الأبطال',
    'report.kpi.daysEntered': '📅 أيام مُدخلة',

    // ─── Shared Report Keys (Row Status) ───
    'report.present': 'حاضر',
    'report.absent': 'غائب',
    'report.total': 'الإجمالي',
    'report.presentCount': '{count} حاضر',

    // ─── Shared Report Keys (Column Headers) ───
    'report.col.num': '#',
    'report.col.employee': 'الموظف',
    'report.col.jobTitle': 'المسمى',
    'report.col.jobTitleFull': 'المسمى الوظيفي',
    'report.col.attendance': 'الحضور',
    'report.col.target': '🎯 الأساسي',
    'report.col.targetSimple': 'الأساسي',
    'report.col.heroesTarget': '🔥 التحدي',
    'report.col.heroesTargetFull': 'تارجت التحدي',
    'report.col.championsTarget': '🏆 الأبطال',
    'report.col.championsTargetFull': 'تارجت الأبطال',
    'report.col.sales': 'المبيعات',
    'report.col.basePct': '% أساسي',
    'report.col.heroesPct': '% تحدي',
    'report.col.championsPct': '% أبطال',
    'report.col.basePctShort': '% أساسي',
    'report.col.heroesPctShort': '% تحدي',
    'report.col.championsPctShort': '% أبطال',
    'report.col.date': 'التاريخ',
    'report.col.day': 'اليوم',
    'report.col.base': '🎯 أساسي',
    'report.col.heroes': '🔥 تحدي',
    'report.col.champions': '🏆 أبطال',
    'report.col.cumulative': 'تراكمي',
    'report.col.branch': 'الفرع',

    // ─── PDF Daily Report ───
    'pdf.daily.title': 'تقرير المبيعات اليومي - {company}',
    'pdf.daily.branch': 'الفرع: {name} ({code})',
    'pdf.daily.date': 'التاريخ: {date} • {day}',

    // ─── PDF Monthly Report ───
    'pdf.monthly.title': 'تقرير المبيعات الشهرية - {company}',
    'pdf.monthly.branchMonth': 'الفرع: {name} • الشهر: {month}',

    // ─── PDF Toasts ───
    'toast.pdf.preparing': 'جارٍ التحضير...',
    'toast.pdf.exported': 'تم التصدير',
    'toast.pdf.csvFallback': '⚠️ فشل تجهيز PDF — يتم التصدير كـ CSV',

    // ─── CSV Daily Report ───
    'csv.daily.title': 'تقرير يومي - {branch} - {date}',
    'csv.totalSalesLine': 'إجمالي الفرع',
    'csv.baseLine': '🎯 أساسي',
    'csv.heroesLine': '🔥 تحدي',
    'csv.championsLine': '🏆 أبطال',
    'csv.basePctLine': '% أساسي',
    'csv.heroesPctLine': '% تحدي',
    'csv.championsPctLine': '% أبطال',
    'csv.invoicesLine': '📄 فواتير',
    'csv.piecesLine': '📦 قطع',
    'csv.uptLine': 'UPT',
    'csv.atvLine': 'ATV',

    // ─── CSV Monthly Report ───
    'csv.monthly.title': 'تقرير شهري - {branch} - {month}',

    // ─── CSV YoY Report ───
    'csv.yoy.title': 'مقارنة سنوية - {branch} - {current} vs {previous}',
    'csv.yoy.colMonth': 'الشهر',
    'csv.yoy.colDiff': 'الفارق',
    'csv.yoy.colGrowth': 'النمو%',
    'csv.yoy.totalCurrent': 'إجمالي {year}',
    'csv.yoy.totalPrevious': 'إجمالي {year}',
    'csv.yoy.growthLine': 'النمو',

    // ─── CSV Toasts ───
    'toast.csv.exported': 'تم التصدير',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.4b.2 — Excel Exports (Daily + Monthly + Leaderboard)
    // ═══════════════════════════════════════════════════════

    // ─── Excel Common ───
    'excel.code': 'الكود',
    'excel.date': 'التاريخ',
    'excel.day': 'اليوم',

    // ─── Excel Daily Report ───
    'excel.daily.title': 'تقرير المبيعات اليومي - {branch}',
    'excel.daily.sheetName': 'التقرير اليومي',
    'excel.daily.kpi.totalSales': '💰 إجمالي المبيعات',
    'excel.daily.kpi.baseTarget': '🎯 التارجت الأساسي',
    'excel.daily.kpi.heroesTarget': '🔥 تارجت التحدي',
    'excel.daily.kpi.championsTarget': '🏆 تارجت الأبطال',
    'excel.daily.kpi.basePct': '📊 نسبة الأساسي',
    'excel.daily.kpi.heroesPct': '🔥 نسبة التحدي',
    'excel.daily.kpi.championsPct': '🏆 نسبة الأبطال',
    'excel.daily.kpi.invoices': '📄 الفواتير',
    'excel.daily.kpi.pieces': '📦 القطع',
    'excel.daily.kpi.upt': '🎯 UPT',
    'excel.daily.kpi.atv': '💰 ATV',
    'excel.daily.kpi.attendance': '👥 الحضور',
    'excel.daily.col.num': '#',
    'excel.daily.col.employee': 'الموظف',
    'excel.daily.col.jobTitle': 'المسمى الوظيفي',
    'excel.daily.col.attendance': 'الحضور',
    'excel.daily.col.target': 'الأساسي',
    'excel.daily.col.heroesTarget': 'تارجت التحدي',
    'excel.daily.col.championsTarget': 'تارجت الأبطال',
    'excel.daily.col.sales': 'المبيعات',
    'excel.daily.col.basePct': '% أساسي',
    'excel.daily.col.heroesPct': '% تحدي',
    'excel.daily.col.championsPct': '% أبطال',
    'excel.daily.col.total': 'الإجمالي',
    'excel.daily.col.presentCount': '{count} حاضر',
    'excel.daily.row.present': 'حاضر',
    'excel.daily.row.absent': 'غائب',

    // ─── Excel Monthly Report — Sheet 1 (Summary) ───
    'excel.monthly.title': 'تقرير شهر {month} - {branch}',
    'excel.monthly.summarySheet': '📊 ملخص عام',
    'excel.monthly.kpi.totalSales': '💰 إجمالي المبيعات',
    'excel.monthly.kpi.baseTarget': '🎯 التارجت الأساسي',
    'excel.monthly.kpi.heroesTarget': '🔥 تارجت التحدي',
    'excel.monthly.kpi.championsTarget': '🏆 تارجت الأبطال',
    'excel.monthly.kpi.basePct': '📊 نسبة الأساسي',
    'excel.monthly.kpi.heroesPct': '🔥 نسبة التحدي',
    'excel.monthly.kpi.championsPct': '🏆 نسبة الأبطال',
    'excel.monthly.kpi.daysEntered': '📅 أيام مُدخلة',
    'excel.monthly.forecast.title': '🔮 توقع نهاية الشهر',
    'excel.monthly.forecast.expected': '📈 المتوقع',
    'excel.monthly.forecast.expectedPct': '📊 النسبة المتوقعة',
    'excel.monthly.forecast.requiredDaily': '⚡ المطلوب يومياً',

    // ─── Excel Monthly Report — Sheet 2 (Days) ───
    'excel.monthly.daysSheet': '📅 تفصيل يوم بيوم',
    'excel.monthly.days.title': '📅 تفصيل يوم بيوم',
    'excel.monthly.days.col.date': 'التاريخ',
    'excel.monthly.days.col.day': 'اليوم',
    'excel.monthly.days.col.baseTarget': 'التارجت الأساسي',
    'excel.monthly.days.col.heroesTarget': 'تارجت التحدي',
    'excel.monthly.days.col.championsTarget': 'تارجت الأبطال',
    'excel.monthly.days.col.sales': 'المبيعات',
    'excel.monthly.days.col.basePct': '% أساسي',
    'excel.monthly.days.col.heroesPct': '% تحدي',
    'excel.monthly.days.col.championsPct': '% أبطال',
    'excel.monthly.days.col.cumulative': 'تراكمي',

    // ─── Excel Leaderboard ───
    'excel.leaderboard.title': '🏆 ترتيب الفروع',
    'excel.leaderboard.sheetName': '🏆 الترتيب',
    'excel.leaderboard.col.num': '#',
    'excel.leaderboard.col.branch': 'الفرع',
    'excel.leaderboard.col.sales': 'المبيعات',
    'excel.leaderboard.col.target': 'الأساسي',
    'excel.leaderboard.col.heroesTarget': 'تارجت التحدي',
    'excel.leaderboard.col.championsTarget': 'تارجت الأبطال',
    'excel.leaderboard.col.basePct': '% أساسي',
    'excel.leaderboard.col.heroesPct': '% تحدي',
    'excel.leaderboard.col.championsPct': '% أبطال',

    // ─── Excel Toasts ───
    'toast.excel.preparing': '⏳ جاري تحضير ملف Excel...',
    'toast.excel.preparingMulti': '⏳ جاري تحضير ملف Excel متعدد الشيتات...',
    'toast.excel.libFailed': '⚠️ فشل تحميل المكتبة — يتم التصدير كـ CSV',
    'toast.excel.exported': '✅ تم تصدير ملف Excel احترافي',
    'toast.excel.exportedSheets': '✅ تم تصدير {count} شيت',
    'toast.excel.leaderboardExported': '✅ تم تصدير ترتيب الفروع',
    'toast.excel.failed': '❌ فشل التصدير — جرب CSV',
    'toast.excel.libFailedShort': '⚠️ فشل تحميل المكتبة',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.5 — Setup Wizard + Drawer + Meta
    // ═══════════════════════════════════════════════════════

    // ─── Setup Wizard: Step 0 (Welcome) ───
    'wizard.welcome.title': '🚀 مرحباً بك في SAMX',
    'wizard.welcome.subtitle': 'نظام متكامل لإدارة ومتابعة المبيعات',
    'wizard.welcome.feature.identity': 'هوية شركتك',
    'wizard.welcome.feature.sector': 'القطاع',
    'wizard.welcome.feature.branch': 'أول فرع',
    'wizard.welcome.timeHint': '⏱️ لن يستغرق أكثر من دقيقة',
    'wizard.welcome.start': 'ابدأ الآن →',

    // ─── Setup Wizard: Step 1 (Identity) ───
    'wizard.identity.title': '🏢 هوية شركتك',
    'wizard.identity.subtitle': 'سنستخدمها في التقارير والواجهات',
    'wizard.identity.uploadLogo': '📁 رفع شعار',
    'wizard.identity.removeLogo': '🗑️ حذف',
    'wizard.identity.companyName': 'اسم الشركة',
    'wizard.identity.companyNamePlaceholder': 'مثال: شركة الفهد للتجارة',
    'wizard.identity.companyDesc': 'الوصف المختصر',
    'wizard.identity.companyDescPlaceholder': 'مثال: إدارة المبيعات',
    'wizard.identity.required': '*',

    // ─── Setup Wizard: Step 2 (Sector) ───
    'wizard.sector.title': '🎯 اختر قطاعك',
    'wizard.sector.subtitle': 'سنضبط المسميات تلقائياً حسب قطاعك',

    // ─── Setup Wizard: Step 3 (Branch) ───
    'wizard.branch.title': '🏬 أضف أول فرع',
    'wizard.branch.subtitle': 'يمكنك إضافة بقية الفروع لاحقاً',
    'wizard.branch.code': 'كود الفرع',
    'wizard.branch.name': 'اسم الفرع',
    'wizard.branch.namePlaceholder': 'مثال: فرع الرياض الرئيسي',

    // ─── Setup Wizard: Step 4 (Complete) ───
    'wizard.complete.title': 'تم الإعداد!',
    'wizard.complete.summaryName': '🏢 الاسم:',
    'wizard.complete.summarySector': '🎯 القطاع:',
    'wizard.complete.summaryBranch': '🏬 الفرع:',
    'wizard.complete.defaultCompany': 'شركتي',
    'wizard.complete.defaultSector': 'عام',
    'wizard.complete.defaultBranch': 'الفرع الرئيسي',
    'wizard.complete.hint': '💡 يمكنك تغيير أي شيء من الإعدادات لاحقاً',
    'wizard.complete.startUsing': '🎉 ابدأ الاستخدام',

    // ─── Setup Wizard: Navigation ───
    'wizard.nav.prev': '← السابق',
    'wizard.nav.next': 'التالي →',
    'wizard.nav.skip': 'تخطي',

    // ─── Drawer (Manual Distribution) ───
    'drawer.title': '✏️ توزيع يدوي للتارجت',
    'drawer.filter.month': 'الشهر',
    'drawer.filter.branch': 'الفرع',
    'drawer.filter.choose': '— اختر —',
    'drawer.summary.baseMonthly': '🎯 أساسي شهري',
    'drawer.summary.heroesMonthly': '🔥 تحدي شهري',
    'drawer.summary.championsMonthly': '🏆 أبطال شهري',
    'drawer.summary.baseSum': 'مجموع أساسي',
    'drawer.summary.heroesSum': 'مجموع تحدي',
    'drawer.summary.championsSum': 'مجموع أبطال',
    'drawer.actions.evenly': '⚖️ متساوٍ',
    'drawer.actions.clearValues': '🗑️ تصفير',
    'drawer.input.base': 'أساسي',
    'drawer.input.heroes': 'تحدي',
    'drawer.input.champions': 'أبطال',
    'drawer.actions.save': '💾 حفظ التوزيع',
    'drawer.actions.remove': '🗑️ إزالة',

    // ─── Meta ───
    'meta.ownerName': 'Smeer.S.A',
    'meta.devName': 'SAMX Team',

    // ═══════════════════════════════════════════════════════
    //  Batch 6.6 — Final: Job Titles + Locale Timestamps
    // ═══════════════════════════════════════════════════════

    // ─── Job Titles (for display only — stored value stays Arabic) ───
    'jobTitle.branchManager': 'مدير معرض',
    'jobTitle.assistantBranchManager': 'نائب مدير معرض',
    'jobTitle.areaSupervisor': 'مشرف منطقة',
    'jobTitle.seller': 'بائع',

    // ─── Locale ───
    'locale.code': 'ar-EG',
    'locale.dateTime': 'ar-EG',
    'locale.time': 'ar-EG',

    // ═══════════════════════════════════════════════════════
    //  Batch 7.0 — Seed Versioning
    // ═══════════════════════════════════════════════════════

    'seed.update.title': '🎉 تحديث جديد متوفر',
    'seed.update.body': 'النسخة {version} — {month}',
    'seed.update.btnUpdate': 'تحديث الآن',
    'seed.update.btnLater': 'لاحقاً',
    'seed.update.success': '✅ تم التحديث مع الحفاظ على بياناتك',
    'seed.update.failed': '❌ فشل التحديث — حاول مرة أخرى',
    'seed.export.btn': '📦 تصدير Seed',
    'seed.export.success': '✅ تم تصدير ملف Seed',
    'seed.export.versionPrompt': 'رقم الإصدار الجديد (مثال: 1.0):',
    'seed.reload.btn': '🔄 إعادة تحميل Seed',
    'seed.reload.confirm': 'سيتم إعادة تحميل بيانات Seed. مبيعاتك اليومية ستبقى محفوظة. متابعة؟',
    'seed.export.includeUsersPrompt': 'هل تريد تضمين المستخدمين في Seed؟\n\n⚠️ تنبيه: سيتم تضمين كلمات المرور (مشفرة) في الملف.\nاحفظ الملف في مكان آمن.',
    'settings.data.saveNow': 'حفظ الآن (Force Save)',
  };
})();