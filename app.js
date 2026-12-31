// ================================================================
//  SAMX v25.7.0 — app.js
//  المالك: Smeer.S.A | المطور: SAMX Team
//  © 2026 SAMX - جميع الحقوق محفوظة
// ================================================================

const APP_VERSION = '25.7.0';
const APP_NAME = 'SAMX';

// ⭐ v25.4.13: دالة حسابية نقية لخطة إقفال التارجت الشهري (تمنع القسمة على صفر)
function computeMonthlyClosingPlan({ monthKey, monthBasicTarget, monthSales, endDay, recordedDaysInMonth }) {
  const safeTarget = Math.max(0, Math.round(Number(monthBasicTarget) || 0));
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey) || safeTarget <= 0) return null;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  const daysInMonth = Math.max(28, new Date(year, month, 0).getDate() || 30);
  const clampedEndDay = Math.min(daysInMonth, Math.max(1, Math.round(Number(endDay) || 1)));
  const remainingDays = Math.max(0, daysInMonth - clampedEndDay);
  const safeSales = Math.max(0, Math.round(Number(monthSales) || 0));
  const diff = safeSales - safeTarget; // positive = surplus, negative = deficit
  const remainingTarget = Math.max(0, Math.round(safeTarget - safeSales));
  const surplus = diff >= 0 ? Math.round(diff) : 0;
  const achieved = remainingTarget <= 0;
  const monthEnded = remainingDays === 0;
  const recDays = Math.max(0, Math.round(Number(recordedDaysInMonth) || 0));
  const avgDailyCurrent = recDays > 0 ? Math.round(safeSales / recDays) : 0;
  const requiredDaily = (!achieved && !monthEnded && remainingDays > 0)
    ? Math.max(1, Math.ceil(remainingTarget / remainingDays))
    : 0;
  const mode = achieved ? 'achieved' : (monthEnded ? 'ended' : 'active');
  return {
    monthKey,
    daysInMonth,
    endDay: clampedEndDay,
    remainingDays,
    monthBasicTarget: safeTarget,
    monthSales: safeSales,
    remainingTarget,
    surplus,
    diff: Math.round(diff),
    achieved,
    monthEnded,
    avgDailyCurrent,
    requiredDaily,
    mode,
  };
}

// ⭐ v25.4.14: دوال حسابية نقية لشاشة التشغيل اليومي (Action-First: الإدخال أولاً + الاستنتاج التلقائي + مرتجع يوم الراحة)
function computeStaffDerivedCounts(sales, atv, upt) {
  const s = Number(sales);
  const a = Number(atv);
  const u = Number(upt);
  if (!Number.isFinite(s) || s <= 0 || !Number.isFinite(a) || a <= 0) {
    return { invoices: 0, pieces: 0, hasDerived: false };
  }
  const invoices = Math.max(0, Math.round(s / a));
  const pieces = (invoices > 0 && Number.isFinite(u) && u > 0)
    ? Math.max(0, Math.round(invoices * u))
    : 0;
  return { invoices, pieces, hasDerived: invoices > 0 };
}

function normalizeOffDayReturnSales(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (!raw) return 0;
  const normalized = (typeof normalizeDigits === 'function' ? normalizeDigits(raw) : raw)
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num === 0) return 0;
  return -Math.abs(num);
}

function computeDailyBranchTotals(staffRows, legacyInvoices, legacyPieces, manualExtra) {
  const rows = Array.isArray(staffRows) ? staffRows : [];
  let staffSales = 0;
  let derivedInvoices = 0;
  let derivedPieces = 0;
  let hasAnyDerived = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    staffSales += Number(r.sales) || 0;
    if (r.present) {
      const d = computeStaffDerivedCounts(r.sales, r.atv, r.upt);
      if (d.hasDerived) {
        hasAnyDerived = true;
        derivedInvoices += d.invoices;
        derivedPieces += d.pieces;
      }
    }
  }
  const safeExtra = Number(manualExtra) || 0;
  const totalSales = staffSales + safeExtra;
  const safeLegacyInv = Math.max(0, Math.round(Number(legacyInvoices) || 0));
  const safeLegacyPcs = Math.max(0, Math.round(Number(legacyPieces) || 0));
  const invoices = hasAnyDerived ? derivedInvoices : safeLegacyInv;
  const pieces = hasAnyDerived ? derivedPieces : safeLegacyPcs;
  const isLegacy = !hasAnyDerived && (safeLegacyInv > 0 || safeLegacyPcs > 0);
  const branchATV = invoices > 0 ? totalSales / invoices : 0;
  const branchUPT = invoices > 0 ? pieces / invoices : 0;
  return {
    staffSales,
    totalSales,
    invoices,
    pieces,
    branchATV,
    branchUPT,
    hasAnyDerived,
    isLegacy,
  };
}

// ⭐ v25.4.18: دوال نقية لمرتجع الفروع الأخرى + الاستيراد الذكي من صورة الكاشير (POS OCR)
function normalizeExternalReturn(rawValue) {
  return normalizeOffDayReturnSales(rawValue);
}

function normalizeArabicNameForMatch(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ئ/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

function _levenshteinSimilarity(a, b) {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  const dp = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) dp[j] = j;
  for (let i = 1; i <= la; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  const dist = dp[lb];
  return 1 - dist / Math.max(la, lb);
}

function matchPosPerformerToStaff(ocrName, staffList) {
  const normOcr = normalizeArabicNameForMatch(ocrName);
  if (!normOcr) return null;
  const ocrTokens = normOcr.split(' ').filter(Boolean);
  if (!ocrTokens.length) return null;
  const ocrSorted = [...ocrTokens].sort().join(' ');
  const list = Array.isArray(staffList) ? staffList : [];
  let best = null;

  for (const s of list) {
    if (!s || !s.id || !s.name) continue;
    const normStaff = normalizeArabicNameForMatch(s.name);
    if (!normStaff) continue;
    const staffTokens = normStaff.split(' ').filter(Boolean);
    if (!staffTokens.length) continue;
    const staffSorted = [...staffTokens].sort().join(' ');

    let score = 0;
    if (normOcr === normStaff) {
      score = 100;
    } else if (ocrSorted === staffSorted) {
      score = 95;
    } else {
      const staffSet = new Set(staffTokens);
      const ocrSet = new Set(ocrTokens);
      let overlap = 0;
      for (const tok of ocrSet) {
        if (staffSet.has(tok)) {
          overlap += 1;
        } else if (tok.length >= 3) {
          for (const st of staffSet) {
            if (_levenshteinSimilarity(tok, st) >= 0.8) {
              overlap += 0.85;
              break;
            }
          }
        }
      }
      const maxLen = Math.max(ocrSet.size, staffSet.size);
      const minLen = Math.min(ocrSet.size, staffSet.size);
      if (overlap >= minLen && minLen >= 1 && overlap >= 1.7) {
        score = 80 + Math.round((overlap / maxLen) * 12);
      } else if (ocrTokens.length === 1 && staffTokens.length >= 1) {
        const firstSim = _levenshteinSimilarity(ocrTokens[0], staffTokens[0]);
        if (firstSim >= 0.92 && staffTokens.length === 1) score = 88;
      }
      const simSorted = _levenshteinSimilarity(ocrSorted, staffSorted);
      const simDirect = _levenshteinSimilarity(normOcr, normStaff);
      const simScore = Math.round(Math.max(simSorted, simDirect) * 100);
      if (simScore >= 78 && simScore > score) {
        score = Math.min(92, simScore);
      }
    }

    if (score >= 75 && (!best || score > best.score)) {
      best = {
        staffId: s.id,
        staffName: s.name,
        score,
        exact: score >= 95,
      };
    }
  }
  return best;
}

function reconcilePosOcrDiff(branchNetSales, performers) {
  const rows = Array.isArray(performers) ? performers : [];
  let sum = 0;
  for (const r of rows) {
    if (!r || r.mapping === 'ignore') continue;
    const val = Number(r.netSales);
    if (Number.isFinite(val)) sum += val;
  }
  const performersSum = Math.round(sum * 100) / 100;
  if (branchNetSales === null || branchNetSales === undefined || branchNetSales === '' || !Number.isFinite(Number(branchNetSales))) {
    return { status: 'unknown', branchNetSales: null, performersSum, diff: null };
  }
  const safeBranch = Math.round(Number(branchNetSales) * 100) / 100;
  const diff = Math.round((safeBranch - performersSum) * 100) / 100;
  const status = Math.abs(diff) <= 0.5 ? 'match' : (diff < 0 ? 'negative' : 'positive');
  return { status, branchNetSales: safeBranch, performersSum, diff };
}

// ================================================================
//  ⭐ v25.5.0: مركز المساعدة والدليل التشغيلي الحي (White-Label Dynamic)
//  (In-App Interactive Living Operations Guide — 4 Tabs + Contextual Help)
// ================================================================
const SAMX_HELP_CENTER = Object.freeze({
  version: '25.7.0',
  quickKeywords: Object.freeze({
    ar: ['كاشير', 'صورة', 'قص', 'مرتجع', 'راحة', 'فروع أخرى', 'واتساب', 'ATV', 'UPT', 'تارجت', 'صلاحية', 'تحديث'],
    en: ['POS', 'crop', 'return', 'off day', 'other branch', 'WhatsApp', 'ATV', 'UPT', 'target', 'role', 'update']
  }),
  categories: [
    {
      id: 'routine',
      icon: '⚡',
      title: { ar: 'روتين الـ 3 دقائق', en: '3-Min Routine' },
      subtitle: { ar: 'إغلاق اليوم في 4 خطوات عملية واضحة', en: 'Close the day in 4 clear steps' },
      desc: { ar: 'مسار سريع وموحد لرفع تقرير الكاشير، المطابقة، ومشاركة بطاقة اليوم', en: 'Fast workflow to import POS data, verify totals, and share the daily card' },
      topics: [
        {
          id: 'routine-capture',
          badge: '1',
          requiresEntry: true,
          title: { ar: 'التقاط أو رفع صورة شاشة الكاشير', en: 'Capture or upload the POS screenshot' },
          tags: ['كاشير', 'صورة', 'رفع', 'التقاط', 'استيراد', 'ocr', 'pos', 'capture', 'upload', 'top 5'],
          content: {
            ar: 'من شاشة التشغيل اليومي، اضغط زر «استيراد من صورة الكاشير» واختر لقطة واضحة لقسم Today\'s Top 5 Performers بحيث تكون الأرقام وأسماء الموظفين والتاريخ مقروءة دون ضبابية أو انعكاس شاشة.',
            en: 'From Daily Ops, tap "Import from POS Screenshot" and select a clear capture of the Today\'s Top 5 Performers section with readable dates, names, and numbers.'
          },
          tips: {
            ar: 'تجنب تصوير الشاشة بزاوية مائلة حادة أو مع إضاءة عاكسة مباشرة حتى تُقرأ القيم بدقة من أول محاولة.',
            en: 'Avoid steep angles or strong glare so values are extracted accurately on the first pass.'
          }
        },
        {
          id: 'routine-crop',
          badge: '2',
          hasVisualCropCard: true,
          title: { ar: 'ضبط إطار القصّ والمطابقة البصرية', en: 'Adjust the crop frame accurately' },
          tags: ['قص', 'إطار', 'صورة', 'كاشير', 'مطابقة', 'تاريخ', 'صافي', 'crop', 'frame', 'pos', 'ocr'],
          content: {
            ar: 'حرّك حدود القصّ ليشمل التاريخ + إجمالي صافي مبيعات الفرع + جدول أفضل البائعين فقط. استبعاد القوائم الجانبية والرسوم البيانية يرفع سرعة القراءة ويقلل أخطاء المطابقة.',
            en: 'Trim the frame to include only the report date, branch net sales, and the top performers table. Excluding sidebars and charts improves speed and accuracy.'
          },
          tips: {
            ar: 'كلما كان الإطار مركزاً على الأرقام فقط، كانت الاستجابة أسرع والنتائج أدق دون حاجة لتعديل يدوي.',
            en: 'Tighter framing focused strictly on the numbers yields faster, cleaner extraction.'
          }
        },
        {
          id: 'routine-review',
          badge: '3',
          requiresEntry: true,
          title: { ar: 'مراجعة الفروقات والاعتماد', en: 'Review differences and commit' },
          tags: ['مراجعة', 'فروقات', 'اعتماد', 'مطابقة', 'تارجت', 'صلاحية', 'review', 'diff', 'commit', 'target'],
          content: {
            ar: 'قبل الضغط على اعتماد، راجع ثلاث نقاط: مطابقة التاريخ، ربط كل اسم موظف بسجله الصحيح، وقيمة الفرق بين صافي الفرع ومجموع الموظفين. عند وجود فرق سالب، وجّهه كمرتجع فروع أخرى أو مرتجع يوم راحة لموظف.',
            en: 'Before committing, verify three items: matching report date, accurate staff name mapping, and any variance between branch net sales and staff sum. Assign negative diffs as other-branch or off-day returns.'
          },
          tips: {
            ar: 'يمكنك تعديل أي رقم يدوياً بعد الاعتماد مباشرة قبل إغلاق اليومية.',
            en: 'You can still fine-tune any figure manually after committing and before closing the day.'
          }
        },
        {
          id: 'routine-share',
          badge: '4',
          title: { ar: 'تصدير بطاقة مشاركة اليوم (4:5) للواتساب', en: 'Export the 4:5 daily card for WhatsApp' },
          tags: ['واتساب', 'بطاقة', 'مشاركة', 'تصدير', '4:5', 'إغلاق', 'whatsapp', 'share', 'export', 'card'],
          content: {
            ar: 'بعد التأكد من صحة الأرقام وإغلاق اليومية، افتح نافذة المشاركة لتوليد بطاقة اليوم عالية الوضوح بمقاس (4:5) الملائم لحالة وقروبات الواتساب، مع ملخص الأداء الصافي ونسب تحقيق التارجت.',
            en: 'Once totals are verified, open the Share modal to generate a crisp 4:5 summary card optimized for WhatsApp groups and status updates.'
          },
          tips: {
            ar: 'تظهر شارة «مرتجع فروع أخرى» في البطاقة تلقائياً فقط عندما توجد قيمة سالبة مسجلة لليوم.',
            en: 'The other-branch return chip appears on the card automatically only when a negative value is logged.'
          }
        }
      ]
    },
    {
      id: 'exceptions',
      icon: '🛟',
      title: { ar: 'ماذا أفعل لو...؟', en: 'What if...?' },
      subtitle: { ar: 'دليل الاستثناءات والحلول السريعة', en: 'Practical playbook for daily exceptions' },
      desc: { ar: 'إجابات عملية مباشرة لأكثر الحالات اليومية تكراراً أثناء المطابقة والإغلاق', en: 'Step-by-step answers for common reconciliation edge cases' },
      topics: [
        {
          id: 'exc-return-diff',
          badge: '؟',
          title: {
            ar: 'صافي الكاشير أقل من مجموع الموظفين: مرتجع فروع أخرى أم مرتجع يوم راحة؟',
            en: 'POS net sales is lower than staff sum: Other-branch or off-day return?'
          },
          tags: ['مرتجع', 'فروع أخرى', 'راحة', 'فرق', 'سالب', 'كاشير', 'بدون موظف', 'صلاحية', 'return', 'other branch', 'off day', 'diff'],
          content: {
            ar: 'عندما يكون صافي مبيعات الفرع في الكاشير أقل من مجموع مبيعات الموظفين، فهذا يعني وجود قيمة مرتجع لم تظهر تحت موظف حاضر اليوم. اختر الخيار الصحيح حسب أصل الفاتورة حتى تبقى نسب التقييم عادلة.',
            en: 'When branch net sales in the POS report is below the sum of active sellers, an unassigned return occurred. Pick the right option based on the original invoice owner.'
          },
          comparison: {
            rightTitle: { ar: 'مرتجع فروع أخرى / بدون موظف', en: 'Other-branch / unassigned return' },
            rightPoints: {
              ar: [
                'الفاتورة الأصلية صدرت من فرع آخر أو بدون اسم بائع.',
                'يُخصم من صافي مبيعات الفرع لليوم والشهر فقط.',
                'لا يؤثر على مبيعات أو تارجت أو ATV الموظفين.'
              ],
              en: [
                'Original invoice came from another branch or had no seller.',
                'Deducted from branch daily & monthly net sales only.',
                'Does not affect individual targets or team ATV.'
              ]
            },
            altTitle: { ar: 'مرتجع يوم راحة لموظف', en: 'Staff off-day return' },
            altPoints: {
              ar: [
                'الفاتورة الأصلية تخص موظفاً في هذا الفرع لكنه في يوم راحة/غياب اليوم.',
                'يُسجّل بقيمة سالبة في سجل ذلك الموظف مباشرة.',
                'ينعكس على صافي الفرع وصافي مبيعات الموظف معاً.'
              ],
              en: [
                'Original invoice belongs to a branch employee who is off today.',
                'Recorded as a negative entry on that employee row.',
                'Reflects on both branch net sales and the employee total.'
              ]
            }
          },
          tips: {
            ar: 'تظهر الخانة تلقائياً في شاشة التشغيل اليومي عبر زر «+ مرتجع فرع آخر»، ويمكنك إزالتها في أي وقت بزر «إزالة».',
            en: 'Use "+ Other Branch Return" in Daily Ops to add it, or "Remove" anytime to reset it to zero.'
          }
        },
        {
          id: 'exc-reversed-name',
          badge: '↔',
          title: {
            ar: 'ظهور اسم موظف معكوس في صورة الكاشير (العائلة قبل الاسم الأول)',
            en: 'Reversed employee name detected in the POS screenshot'
          },
          tags: ['معكوس', 'اسم', 'موظف', 'مطابقة', 'عائلة', 'كاشير', 'صورة', 'reversed', 'name', 'mapping', 'staff'],
          content: {
            ar: 'بعض تقارير الكاشير تعرض الاسم بترتيب مقلوب (مثل: «العتيبي أحمد» بدلاً من «أحمد العتيبي»). يحاول النظام مطابقة الكلمات تلقائياً بغض النظر عن الترتيب وتطبيع الهمزات والتاء المربوطة.',
            en: 'Some POS reports reverse name order (last name before first). The matcher automatically compares normalized tokens regardless of word order.'
          },
          tips: {
            ar: 'إذا بقيت صفّة غير مطابقة أو رُبطت بموظف خاطئ، اختر الموظف الصحيح من القائمة المنسدلة بجانب الصف قبل الضغط على اعتماد.',
            en: 'If any row stays unmatched or mis-mapped, simply pick the right staff member from the dropdown before committing.'
          }
        },
        {
          id: 'exc-date-mismatch',
          badge: '!',
          title: {
            ar: 'ظهور تنبيه اختلاف تاريخ صورة الكاشير عن تاريخ اليوم المحدد',
            en: 'POS screenshot date does not match selected date'
          },
          tags: ['تاريخ', 'اختلاف', 'تنبيه', 'صورة', 'كاشير', 'يوم', 'date', 'mismatch', 'warning', 'pos'],
          content: {
            ar: 'يظهر هذا التنبيه الأحمر لحمايتك من ترحيل أرقام أمس أو يوم آخر بالخطأ داخل سجل اليوم المفتوح. تحقق من التاريخ الظاهر في أعلى صورة التقرير مقارنة بالتاريخ المحدد في الشاشة.',
            en: 'This alert prevents accidentally saving yesterday\'s numbers into today\'s register. Compare the date printed on the screenshot with the date selected in the screen.'
          },
          tips: {
            ar: 'أغلق نافذة الاستيراد، غيّر التاريخ من شريط التاريخ إلى اليوم الصحيح ثم أعد الرفع — أو ألغِ الرفع إذا كانت الصورة ليوم خاطئ.',
            en: 'Close the modal, switch to the matching date in the date bar, and re-import — or discard if the screenshot is from the wrong day.'
          }
        },
        {
          id: 'exc-ocr-unavailable',
          badge: '✎',
          title: {
            ar: 'ظهور رسالة «الاستيراد بالصورة غير متاح حالياً»',
            en: '"Image import is currently unavailable" message'
          },
          tags: ['غير متاح', 'خطأ', 'صورة', 'يدوي', 'انقطاع', 'كاشير', 'ocr', 'unavailable', 'manual', 'fallback', 'timeout'],
          content: {
            ar: 'قد يحدث ذلك عند بطء شبكة المعرض أو ضغط مؤقت على خدمة القراءة الآلية. لا تتعطل عن الإغلاق ولا تقلق على بياناتك: أغلق النافذة وأدخل مبيعات الموظفين وعدد الفواتير والقطع مباشرة في شاشة التشغيل اليومي.',
            en: 'This can happen during slow connectivity or temporary service congestion. Close the modal and enter sales, invoices, and pieces directly in Daily Ops — no data is lost.'
          },
          tips: {
            ar: 'الإدخال اليدوي يحفظ تلقائياً في ذاكرة الجهاز حتى بدون إنترنت، ويُزامَن مع الخادم فور عودة الاتصال.',
            en: 'Manual entries save immediately on-device (even offline) and sync automatically once connection resumes.'
          }
        },
        {
          id: 'exc-wa-badge',
          badge: '4:5',
          title: {
            ar: 'اختفاء شارة «مرتجع فروع أخرى» من بطاقة الواتساب',
            en: 'Other-branch return badge is hidden on the WhatsApp card'
          },
          tags: ['واتساب', 'شارة', 'اختفاء', 'مرتجع', 'فروع أخرى', 'صفر', 'بطاقة', 'whatsapp', 'badge', 'zero', 'hidden'],
          content: {
            ar: 'هذا سلوك مقصود لتبقى البطاقة نظيفة وسريعة القراءة. تظهر شارة «مرتجع فروع أخرى» فقط عندما توجد قيمة سالبة مسجّلة لليوم (أقل من 0)، وتُخفى تلقائياً عندما تكون القيمة صفراً.',
            en: 'This is intentional to keep the summary card clean. The badge only displays when a negative other-branch return (< 0) is recorded, and hides automatically when it is zero.'
          },
          tips: {
            ar: 'لإظهارها، تأكد من إدخال المبلغ السالب في خانة «مرتجع فروع أخرى / بدون موظف» ثم أعد فتح معاينة بطاقة المشاركة.',
            en: 'To display it, make sure a negative return amount is entered, then reopen the share card preview.'
          }
        },
        {
          id: 'exc-permissions',
          badge: '🔑',
          title: {
            ar: 'لماذا لا تظهر بعض خطوات الإدخال أو أزرار التعديل في حسابي؟',
            en: 'Why are some entry or edit controls hidden on my account?'
          },
          tags: ['صلاحية', 'صلاحيات', 'مشاهد', 'دور', 'viewer', 'تعديل', 'إخفاء', 'permission', 'role', 'access'],
          content: {
            ar: 'يُكيّف النظام الشاشة والدليل التشغيلي تلقائياً مع دورك. حساب «مشاهد» أو من لديه صلاحية إدخال المبيعات متوقفة يرى المؤشرات والتقارير والشروحات التوضيحية فقط، دون خطوات التعديل أو الإغلاق.',
            en: 'The interface and Help Center adapt automatically to your role. Viewer accounts or users without daily sales entry permission see KPIs, reports, and explanations only.'
          },
          tips: {
            ar: 'إذا كان عملك يتطلب إدخال المبيعات اليومية، تواصل مع مدير النظام لتحديث صلاحية «إدخال المبيعات اليومية».',
            en: 'If your role requires entering daily sales, ask your administrator to enable daily sales entry permission.'
          }
        }
      ]
    },
    {
      id: 'kpis',
      icon: '📊',
      title: { ar: 'معجم المؤشرات بشفافية', en: 'Transparent KPIs' },
      subtitle: { ar: 'تعريف مبسّط + معادلة + مثال رقمي', en: 'Clear formulas with real examples' },
      desc: { ar: 'شرح صريح لكل مؤشر وطريقة حسابه العادلة داخل التقارير اليومية والشهرية', en: 'How every core retail KPI is calculated fairly across daily and monthly views' },
      hasAtvFairnessCallout: true,
      topics: [
        {
          id: 'kpi-branch-net',
          badge: 'NET',
          title: { ar: 'صافي مبيعات الفرع', en: 'Branch Net Sales' },
          formula: 'Net Sales = Staff Sales + Manual Extra + Negative Returns',
          formulaAr: 'مبيعات الموظفين + الإضافات اليدوية + المرتجعات السالبة',
          tags: ['صافي', 'مبيعات', 'فرع', 'مرتجع', 'فروع أخرى', 'تارجت', 'net sales', 'branch', 'return'],
          content: {
            ar: 'إجمالي المبيعات الفعلية للفرع بعد احتساب كافة الموظفين وأي مبيعات عامة وخصم مرتجعات يوم الراحة ومرتجعات الفروع الأخرى، ليتطابق مع الرقم النهائي في تقرير الكاشير.',
            en: 'Actual total branch sales after combining sellers, general extra sales, off-day returns, and other-branch returns so it reconciles with the POS report.'
          },
          example: {
            ar: 'مبيعات الموظفين 10,000 ر.س + مبيعات عامة 0 + مرتجع فروع أخرى (−500 ر.س) = صافي مبيعات الفرع 9,500 ر.س.',
            en: 'Staff sales 10,000 SAR + extra 0 + other-branch return (−500 SAR) = Branch Net Sales 9,500 SAR.'
          }
        },
        {
          id: 'kpi-achievement',
          badge: '%',
          title: { ar: 'نسبة تحقيق التارجت', en: 'Target Achievement %' },
          formula: 'Achievement % = (Branch Net Sales ÷ Target) × 100',
          formulaAr: '(صافي المبيعات الفعلية ÷ التارجت المستهدف) × 100',
          tags: ['تارجت', 'نسبة', 'تحقيق', 'إنجاز', 'أبطال', 'target', 'achievement', 'heroes', 'base'],
          content: {
            ar: 'توضح مدى اقتراب الفرع أو الموظف من التارجت الأساسي المخطط، وكذلك تارجت الأبطال (+15%) الذي يقيس التفوق التشغيلي.',
            en: 'Shows progress toward the planned Base Target as well as the Heroes stretch target (+15%).'
          },
          example: {
            ar: 'إذا كان تارجت اليوم 10,000 ر.س وصافي المبيعات 9,500 ر.س فإن نسبة التحقيق = (9,500 ÷ 10,000) × 100 = 95%.',
            en: 'With a 10,000 SAR target and 9,500 SAR net sales, achievement = (9,500 ÷ 10,000) × 100 = 95%.'
          }
        },
        {
          id: 'kpi-atv',
          badge: 'ATV',
          title: { ar: 'متوسط الفاتورة (ATV)', en: 'Average Transaction Value (ATV)' },
          formula: 'ATV = Eligible Sales (excl. other-branch returns) ÷ Invoices',
          formulaAr: 'المبيعات المؤهلة (بدون مرتجع فروع أخرى) ÷ عدد الفواتير',
          tags: ['atv', 'متوسط', 'فاتورة', 'سلة', 'مرتجع', 'فروع أخرى', 'عادل', 'average', 'transaction', 'basket'],
          content: {
            ar: 'يقيس متوسط قيمة السلة الشرائية لكل عميل. كلما ارتفع، دل ذلك على نجاح الفريق في ترقية البيع واختيار الأصناف الأعلى قيمة.',
            en: 'Measures the average spend per customer invoice. Higher ATV reflects stronger upselling and basket value.'
          },
          example: {
            ar: 'مبيعات مؤهلة 10,000 ر.س ÷ 50 فاتورة = ATV مقداره 200 ر.س للفاتورة الواحدة.',
            en: '10,000 SAR eligible sales ÷ 50 invoices = 200 SAR ATV per invoice.'
          }
        },
        {
          id: 'kpi-upt',
          badge: 'UPT',
          title: { ar: 'متوسط القطع للفاتورة (UPT)', en: 'Units Per Transaction (UPT)' },
          formula: 'UPT = Total Pieces Sold ÷ Invoices Count',
          formulaAr: 'إجمالي القطع المباعة ÷ عدد الفواتير',
          tags: ['upt', 'قطع', 'فاتورة', 'سلة', 'متوسط', 'units', 'pieces', 'cross-selling'],
          content: {
            ar: 'يقيس عدد القطع التي يشتريها العميل في كل فاتورة. انخفاضه عن 1.35 يشير إلى فرص ضائعة في عرض الأصناف التكميلية والبيع الإضافي.',
            en: 'Tracks average items bought per invoice. Below 1.35 signals missed cross-selling and add-on opportunities.'
          },
          example: {
            ar: 'بيع 90 قطعة خلال 50 فاتورة يعطي UPT = 90 ÷ 50 = 1.80 قطعة لكل فاتورة.',
            en: '90 pieces sold across 50 invoices yields UPT = 90 ÷ 50 = 1.80 units per invoice.'
          }
        }
      ]
    },
    {
      id: 'system',
      icon: '✨',
      title: { ar: 'ما الجديد وحالة النظام', en: "What's New & Status" },
      subtitle: { ar: 'ملخص الميزات + فحص الاتصال والكاش', en: 'Release highlights & live health check' },
      desc: { ar: 'نظرة تشغيلية على أحدث التحسينات مع أدوات التحقق من الاتصال وتحديث النسخة', en: 'Operational overview of recent upgrades with live health and cache tools' },
      hasSystemHealthCard: true,
      topics: [
        {
          id: 'rel-25-5',
          badge: 'v25.5.0',
          badgeType: 'latest',
          title: { ar: 'مركز المساعدة والدليل التشغيلي الحي المحدّث', en: 'Upgraded Living Help Center' },
          tags: ['25.5.0', 'دليل', 'مساعدة', 'بحث', 'تبويبات', 'صلاحية', 'تحديث', 'كاش', 'help', 'guide', 'status', 'cache'],
          content: {
            ar: 'إعادة بناء مركز المساعدة في 4 تبويبات عملية مع بحث فوري يبرز الكلمات المطابقة، توجيه ذكي حسب الصلاحية، بطاقة مقارنة بصرية لقصّ صورة الكاشير، أزرار مساعدة سياقية (؟)، وبطاقة حالة النظام الحيّة مع فحص الاتصال وتنظيف الكاش.',
            en: 'Rebuilt into 4 focused tabs with instant highlighted search, role-aware guidance, a visual crop guide, contextual (?) triggers, and a live system health & cache refresh card.'
          }
        },
        {
          id: 'rel-pos-ocr',
          badge: 'OCR',
          badgeType: 'major',
          title: { ar: 'الاستيراد الذكي من صورة الكاشير (POS OCR)', en: 'Smart POS Screenshot Import (OCR)' },
          tags: ['كاشير', 'صورة', 'قص', 'استيراد', 'ocr', 'pos', 'تحديث', 'مهلة', 'import'],
          content: {
            ar: 'استخراج تلقائي للتاريخ وصافي الفرع وصفوف البائعين من لقطة شاشة الكاشير مع إطار قصّ تفاعلي، مطابقة الأسماء العربية المعكوسة، واكتشاف فروقات المجاميع قبل الاعتماد، ومهلة معالجة محسّنة حتى 25 ثانية.',
            en: 'Extracts report date, branch net sales, and seller rows from POS screenshots with interactive cropping, reversed Arabic name matching, diff detection, and an extended 25-second timeout.'
          }
        },
        {
          id: 'rel-ext-return',
          badge: '−',
          badgeType: 'feature',
          title: { ar: 'خانة مرتجع الفروع الأخرى / بدون موظف', en: 'Other-branch / unassigned return field' },
          tags: ['مرتجع', 'فروع أخرى', 'بدون موظف', 'راحة', 'atv', 'return', 'other branch'],
          content: {
            ar: 'تتيح مطابقة صافي الفرع مع الكاشير عند وجود مرتجع خارجي أو بدون موظف، مع خصمه من صافي الفرع فقط وإبقاء مؤشرات وتارجت الموظفين وATV عادلة تماماً.',
            en: 'Reconciles branch net sales with external returns while keeping individual targets and team ATV fair.'
          }
        },
        {
          id: 'rel-wa-card',
          badge: '4:5',
          badgeType: 'feature',
          title: { ar: 'بطاقة مشاركة اليوم المحسّنة للواتساب', en: 'Enhanced 4:5 WhatsApp daily card' },
          tags: ['واتساب', 'بطاقة', 'مشاركة', '4:5', 'شارة', 'whatsapp', 'share', 'card'],
          content: {
            ar: 'تنسيق أنيق ومتوازن بنسبة 4:5 مناسبة لقروبات الواتساب، مع إظهار شارة مرتجع الفروع الأخرى شرطياً عند وجود قيمة سالبة فقط وإخفائها تلقائياً عند الصفر.',
            en: 'Balanced 4:5 layout tailored for WhatsApp groups, conditionally displaying the other-branch return badge only when negative.'
          }
        },
        {
          id: 'rel-archive',
          badge: 'سابق',
          badgeType: 'default',
          isArchive: true,
          title: { ar: 'ملخص الإصدارات السابقة', en: 'Previous releases summary' },
          tags: ['25.3.0', '25.2.0', '25.1.0', '25.0.0', 'بصمة', 'أمان', 'سحابة', 'توقعات', 'archive', 'passkey', 'security', 'forecasting'],
          content: {
            ar: '• v25.3.0: الدخول السريع بالبصمة والوجه (Passkey) مع حفظ محلي آمن.\n• v25.2.0: حوكمة الصلاحيات على مستوى الخادم وحماية البيانات السحابية من المسح.\n• v25.1.0: إطلاق الدليل التشغيلي القابل للطباعة PDF وشارة التحديثات.\n• v25.0.0: مركز الذكاء الإحصائي ومحرك التوقعات الموزون لأيام الأسبوع.',
            en: '• v25.3.0: Device-bound Biometrics / Passkey quick sign-in.\n• v25.2.0: Server-side RBAC hardening and zero-wipe cloud protection.\n• v25.1.0: Printable PDF guide and unread update indicator.\n• v25.0.0: Statistical Intelligence Center and weighted forecasting engine.'
          }
        }
      ]
    }
  ]
});

// ⭐ v23.3: مجمّدة (frozen) لتجنب reactivity — لا تتغير أبداً
const JOB_TITLES = Object.freeze(['مدير معرض','نائب مدير معرض','مشرف منطقة','بائع']);

// ⭐ v25.4.10: مساعدات التوزيع التلقائي الموزون حسب الدور (مدير المعرض = وزن قابل للتعديل 0..100%، البائع = 100%)
function normalizeManagerTargetWeight(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 60;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function isBranchManagerStaff(staffMember) {
  if (!staffMember || typeof staffMember !== 'object') return false;
  const role = String(staffMember.role || '').trim().toLowerCase();
  if (role === 'branch_manager') return true;
  const title = String(staffMember.jobTitle || '').trim().toLowerCase();
  return title === 'مدير معرض' || title === 'مدير فرع' || title === 'branch_manager' || title === 'branch manager';
}

function computeWeightedTargetShares(presentStaff, totalTarget, managerWeightPct = 60) {
  const list = Array.isArray(presentStaff) ? presentStaff : [];
  if (!list.length) return [];
  const total = Math.max(0, Math.round(Number(totalTarget) || 0));
  if (total === 0) return list.map(() => 0);

  const mgrWeight = normalizeManagerTargetWeight(managerWeightPct) / 100;
  const rawWeights = list.map(s => (isBranchManagerStaff(s) ? mgrWeight : 1.0));
  let totalWeight = rawWeights.reduce((sum, w) => sum + w, 0);
  let weights = rawWeights;

  // حالة أمان: منع القسمة على صفر عند غياب أي وزن موجب (مثلاً مدير معرض وحيد مع وزن 0%)
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    weights = list.map(() => 1.0);
    totalWeight = list.length;
  }

  const shares = weights.map(w => Math.round((total * w) / totalWeight));
  const diff = total - shares.reduce((sum, v) => sum + v, 0);

  if (diff !== 0) {
    // إضافة فرق التقريب البسيط إلى أول بائع حاضر (أو أول موظف ذي وزن موجب عند غياب البائعين)
    let adjustIdx = list.findIndex((s, i) => !isBranchManagerStaff(s) && weights[i] > 0);
    if (adjustIdx === -1) {
      adjustIdx = weights.findIndex(w => w > 0);
    }
    if (adjustIdx === -1) adjustIdx = 0;

    if (shares[adjustIdx] + diff >= 0) {
      shares[adjustIdx] += diff;
    } else {
      let remaining = diff;
      for (let i = 0; i < list.length && remaining !== 0; i++) {
        const candidate = shares[i] + remaining;
        if (candidate >= 0) {
          shares[i] = candidate;
          remaining = 0;
        } else if (remaining < 0 && shares[i] > 0) {
          remaining += shares[i];
          shares[i] = 0;
        }
      }
    }
  }
  return shares;
}

const PERMISSION_LIST = Object.freeze([
  { key:'enterDailySales', icon:'📊', label:'إدخال المبيعات اليومية' },
  { key:'editTarget', icon:'🎯', label:'تعديل التارجت' },
  { key:'manageBranches', icon:'🏬', label:'إدارة الفروع' },
  { key:'manageStaff', icon:'👥', label:'إدارة الموظفين' },
  { key:'exportReports', icon:'📄', label:'تصدير التقارير' },
  { key:'viewFinancialReports', icon:'💰', label:'رؤية التقارير المالية' },
  { key:'editPastDays', icon:'⏳', label:'تعديل مبيعات الأيام السابقة' },
]);

const DEFAULT_PERMISSIONS = {
  enterDailySales: true, editTarget: false, manageBranches: false,
  manageStaff: false, exportReports: true, viewFinancialReports: true,
  editPastDays: false,
};

const ROLE_PERMISSIONS = {
  admin: { enterDailySales: true, editTarget: true, manageBranches: true, manageStaff: true, exportReports: true, viewFinancialReports: true, editPastDays: true },
  manager: { enterDailySales: true, editTarget: true, manageBranches: false, manageStaff: false, exportReports: true, viewFinancialReports: true, editPastDays: true },
  branch_manager: { enterDailySales: true, editTarget: true, manageBranches: false, manageStaff: true, exportReports: true, viewFinancialReports: false, editPastDays: false },
  cashier: { enterDailySales: true, editTarget: false, manageBranches: false, manageStaff: false, exportReports: false, viewFinancialReports: false, editPastDays: false },
  viewer: { enterDailySales: false, editTarget: false, manageBranches: false, manageStaff: false, exportReports: true, viewFinancialReports: true, editPastDays: false },
};

// ================================================================
//  ⭐ v23.3: ثوابت ثابتة مجمّدة — تُخرَج من reactive لتوفير الذاكرة
//  Vue 3 يتخطى Object.freeze() — لا proxy، لا watchers، لا refs
// ================================================================
const COLOR_PALETTE_CONST = Object.freeze([
  { id: 'gold', name: 'ذهبي', primary: '#d4a84b', secondary: '#e6c074', rgb: '212,168,75' },
  { id: 'royal', name: 'أزرق ملكي', primary: '#1e40af', secondary: '#3b82f6', rgb: '30,64,175' },
  { id: 'emerald', name: 'أخضر زمردي', primary: '#047857', secondary: '#10b981', rgb: '4,120,87' },
  { id: 'violet', name: 'بنفسجي', primary: '#6d28d9', secondary: '#a78bfa', rgb: '109,40,217' },
  { id: 'orange', name: 'برتقالي', primary: '#c2410c', secondary: '#fb923c', rgb: '194,65,12' },
  { id: 'crimson', name: 'أحمر داكن', primary: '#991b1b', secondary: '#ef4444', rgb: '153,27,27' },
  { id: 'teal', name: 'تركواز', primary: '#0f766e', secondary: '#14b8a6', rgb: '15,118,110' },
  { id: 'black', name: 'أسود أنيق', primary: '#1f2937', secondary: '#4b5563', rgb: '31,41,55' },
]);

const THEME_PRESETS_CONST = Object.freeze([
  { id: 'shiaka-gold', name: 'SAMX الذهبي', desc: 'السمة الرسمية — ذهبي وكحلي', primary: 'gold', mode: 'dark', colors: ['#d4a84b', '#e6c074', '#0b1220', '#111a2e'] },
  { id: 'royal-blue', name: 'الأزرق الملكي', desc: 'احترافي وأنيق', primary: 'royal', mode: 'dark', colors: ['#1e40af', '#3b82f6', '#0b1220', '#111a2e'] },
  { id: 'emerald-fresh', name: 'الزمردي المنعش', desc: 'مريح للعين', primary: 'emerald', mode: 'dark', colors: ['#047857', '#10b981', '#0b1220', '#111a2e'] },
  { id: 'elegant-light', name: 'النهاري الكلاسيكي', desc: 'أبيض نقي وأنيق', primary: 'gold', mode: 'light', lightTheme: 'classic', colors: ['#d4a84b', '#e6c074', '#f8fafc', '#ffffff'] },
  { id: 'warm-light', name: 'النهاري الدافئ', desc: 'بيج مريح للعين', primary: 'orange', mode: 'light', lightTheme: 'warm', colors: ['#c2410c', '#fb923c', '#faf6ef', '#fffefb'] },
  { id: 'violet-lux', name: 'البنفسجي الفخم', desc: 'فخم ومميز', primary: 'violet', mode: 'dark', colors: ['#6d28d9', '#a78bfa', '#0b1220', '#111a2e'] },
]);

const SETTINGS_TABS_CONST = Object.freeze([
  { id: 'branding', icon: '🎨', label: 'الهوية والمظهر' },
  { id: 'operations', icon: '🎯', label: 'التشغيل والتارجت' },
  { id: 'security', icon: '🛡️', label: 'الصلاحيات والأمان' },
  { id: 'data', icon: '☁️', label: 'البيانات والنسخ' },
]);

const SECTOR_TEMPLATES_CONST = Object.freeze([
  { id: 'general', name: 'عام', icon: '🏢', desc: 'مناسب لأي شركة',
    labels: { branch: 'فرع', branchPlural: 'فروع', staff: 'موظف', staffPlural: 'موظفين',
      sales: 'مبيعات', invoice: 'فاتورة', invoicePlural: 'فواتير',
      piece: 'قطعة', piecePlural: 'قطع', target: 'تارجت', manager: 'مدير' } },
  { id: 'retail', name: 'تجزئة / متاجر', icon: '🛒', desc: 'معرض • بائع • قطع',
    labels: { branch: 'معرض', branchPlural: 'معارض', staff: 'بائع', staffPlural: 'بائعين',
      sales: 'مبيعات', invoice: 'فاتورة', invoicePlural: 'فواتير',
      piece: 'قطعة', piecePlural: 'قطع', target: 'تارجت', manager: 'مدير معرض' } },
  { id: 'restaurant', name: 'مطاعم / كافيهات', icon: '🍔', desc: 'فرع • نادل • طلبات',
    labels: { branch: 'فرع', branchPlural: 'فروع', staff: 'موظف', staffPlural: 'موظفين',
      sales: 'إيرادات', invoice: 'طلب', invoicePlural: 'طلبات',
      piece: 'وجبة', piecePlural: 'وجبات', target: 'هدف', manager: 'مدير فرع' } },
  { id: 'pharmacy', name: 'صيدليات', icon: '💊', desc: 'صيدلية • صيدلي • وصفات',
    labels: { branch: 'صيدلية', branchPlural: 'صيدليات', staff: 'صيدلي', staffPlural: 'صيادلة',
      sales: 'مبيعات', invoice: 'وصفة', invoicePlural: 'وصفات',
      piece: 'علبة', piecePlural: 'علب', target: 'هدف', manager: 'مدير صيدلية' } },
  { id: 'custom', name: 'مخصص', icon: '⚙️', desc: 'تحرير يدوي كامل', labels: null },
]);

const AUTO_BACKUP_INTERVAL = 60 * 60 * 1000;
const AUTO_LOCK_AFTER = 15 * 60 * 1000;

// ================================================================
//  ⭐ v23.4: دوال التاريخ المحلي (تحل مشكلة UTC)
//  السبب: toISOString() تُرجع التاريخ بتوقيت UTC وقد تعطي يوماً
//  خاطئاً قبل الساعة 3 صباحاً في السعودية (UTC+3).
// ================================================================
function localDateStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function localMonthStr(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ⭐ v23.27: توحيد صيغ التواريخ القياسية (YYYY-MM-DD) لكافة العمليات واستيراد الإكسل
function normalizeDateStr(val) {
  if (val === null || val === undefined || val === '') return null;
  
  if (val instanceof Date && !isNaN(val.getTime())) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}-${String(val.getDate()).padStart(2, '0')}`;
  }

  // دعم الأرقام التسلسلية من ملفات Excel (مثل 46314)
  if (typeof val === 'number' || (/^\d{4,5}(\.\d+)?$/.test(String(val).trim()))) {
    const num = typeof val === 'number' ? val : parseFloat(val);
    if (num > 20000 && num < 80000) {
      const excelEpoch = new Date(Date.UTC(1899, 11, 30));
      const ms = Math.round(num) * 24 * 60 * 60 * 1000;
      const d = new Date(excelEpoch.getTime() + ms);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
  }

  // تنظيف السلسلة وتحويل الأرقام الهندية/العربية
  let str = String(val).replace(/[\u0660-\u0669]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
  if (!str) return null;

  // YYYY-MM-DD أو YYYY/MM/DD
  const ymdMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
  if (ymdMatch) {
    const y = ymdMatch[1];
    const m = String(parseInt(ymdMatch[2], 10)).padStart(2, '0');
    const d = String(parseInt(ymdMatch[3], 10)).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // DD-MM-YYYY أو DD/MM/YYYY أو MM-DD-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})/);
  if (dmyMatch) {
    let a = parseInt(dmyMatch[1], 10);
    let b = parseInt(dmyMatch[2], 10);
    let y = dmyMatch[3];
    if (y.length === 2) y = '20' + y;
    let day = a, month = b;
    if (a > 12 && b <= 12) {
      day = a; month = b;
    } else if (b > 12 && a <= 12) {
      day = b; month = a;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsed = Date.parse(str);
  if (!isNaN(parsed)) {
    const d = new Date(parsed);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  return null;
}

// ⭐ v25.3.11: محلل مفاتيح السجلات اليومية الموحد (يدعم معرّفات الفروع المحتوية على _ مثل id_xxx دون تقطيع)
function parseDailyKey(key) {
  if (!key || typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (!trimmed) return null;

  let rawDate = '';
  let rawBranchId = '';
  let m;
  if ((m = trimmed.match(/^(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})\|(.+)$/)) ||
      (m = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\|(.+)$/))) {
    rawDate = m[1];
    rawBranchId = m[2];
  } else if ((m = trimmed.match(/^(.+)\|(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})$/)) ||
             (m = trimmed.match(/^(.+)\|(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})$/))) {
    rawBranchId = m[1];
    rawDate = m[2];
  } else if ((m = trimmed.match(/^(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})_(.+)$/)) ||
             (m = trimmed.match(/^(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})_(.+)$/))) {
    rawDate = m[1];
    rawBranchId = m[2];
  } else if ((m = trimmed.match(/^(.+)_(\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})$/)) ||
             (m = trimmed.match(/^(.+)_(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})$/))) {
    rawBranchId = m[1];
    rawDate = m[2];
  } else {
    return null;
  }

  const normDate = normalizeDateStr(rawDate);
  const branchId = String(rawBranchId || '').trim();
  if (!normDate || !branchId) return null;
  const canonicalKey = `${normDate}|${branchId}`;
  return {
    normDate,
    branchId,
    canonicalKey,
    isCanonical: trimmed === canonicalKey,
  };
}

function _scoreDailyRecordRichness(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  let score = 0;
  if (rec.staffData && typeof rec.staffData === 'object') {
    for (const s of Object.values(rec.staffData)) {
      score += (Number(s?.sales) || 0) > 0 ? 10 : 1;
    }
  }
  if ((Number(rec.baseTarget) || 0) > 0) score += 5;
  if ((Number(rec.heroesTarget) || 0) > 0) score += 2;
  if ((Number(rec.championsTarget) || 0) > 0) score += 2;
  if ((Number(rec.invoices) || 0) > 0) score += 4;
  if ((Number(rec.pieces) || 0) > 0) score += 4;
  if ((Number(rec.manualExtra) || 0) > 0) score += 3;
  if ((Number(rec.externalReturn) || 0) < 0) score += 3;
  if (rec.isClosed) score += 1;
  return score;
}

function _getDailySalesSum(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  let total = 0;
  if (rec.staffData && typeof rec.staffData === 'object') {
    for (const s of Object.values(rec.staffData)) {
      total += Number(s?.sales) || 0;
    }
  }
  total += Number(rec.manualExtra) || 0;
  if (total === 0 && Number(rec.sales) > 0) total = Number(rec.sales);
  const extRet = Number(rec.externalReturn) || 0;
  if (extRet < 0) total += extRet;
  return total;
}

function _getEffectiveDailyTimestamp(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  return Math.max(
    Number(rec.updatedAt) || 0,
    Number(rec.closedAt) || 0,
    Number(rec.reopenedAt) || 0
  );
}

function _isPlaceholderDailyRecord(rec) {
  if (!rec || typeof rec !== 'object') return true;
  if (rec.isClosed === true || Number(rec.closedAt) > 0 || Number(rec.reopenedAt) > 0) return false;
  if (_getDailySalesSum(rec) > 0) return false;
  if ((Number(rec.externalReturn) || 0) < 0) return false;
  if (Number(rec.invoices) > 0 || Number(rec.pieces) > 0) return false;
  return true;
}

function _mergeTwoDailyRecords(existing, incoming) {
  if (!existing || typeof existing !== 'object') return incoming;
  if (!incoming || typeof incoming !== 'object') return existing;
  const exTs = _getEffectiveDailyTimestamp(existing);
  const inTs = _getEffectiveDailyTimestamp(incoming);
  const exRich = _scoreDailyRecordRichness(existing);
  const inRich = _scoreDailyRecordRichness(incoming);
  const exPlaceholder = _isPlaceholderDailyRecord(existing);
  const inPlaceholder = _isPlaceholderDailyRecord(incoming);

  let primary;
  if (exPlaceholder && !inPlaceholder) {
    primary = incoming;
  } else if (inPlaceholder && !exPlaceholder) {
    primary = existing;
  } else {
    primary = (inTs > exTs || (inTs === exTs && inRich >= exRich)) ? incoming : existing;
  }
  const secondary = primary === incoming ? existing : incoming;

  const merged = Object.assign({}, secondary, primary);
  const mergedStaff = Object.assign({}, secondary.staffData || {});
  Object.entries(primary.staffData || {}).forEach(([sId, psd]) => {
    const ssd = mergedStaff[sId];
    if (!ssd) {
      mergedStaff[sId] = Object.assign({}, psd);
    } else {
      mergedStaff[sId] = Object.assign({}, ssd, psd);
      if ((Number(psd?.sales) || 0) === 0 && (Number(ssd?.sales) || 0) > 0 && inTs === exTs) {
        mergedStaff[sId].sales = Number(ssd.sales);
      }
      if ((Number(psd?.target) || 0) === 0 && (Number(ssd?.target) || 0) > 0) {
        mergedStaff[sId].target = Number(ssd.target);
      }
    }
  });
  merged.staffData = mergedStaff;
  if ((Number(merged.invoices) || 0) === 0 && (Number(secondary.invoices) || 0) > 0) merged.invoices = Number(secondary.invoices);
  if ((Number(merged.pieces) || 0) === 0 && (Number(secondary.pieces) || 0) > 0) merged.pieces = Number(secondary.pieces);
  if ((Number(merged.baseTarget) || 0) === 0 && (Number(secondary.baseTarget) || 0) > 0) merged.baseTarget = Number(secondary.baseTarget);
  if ((Number(merged.heroesTarget) || 0) === 0 && (Number(secondary.heroesTarget) || 0) > 0) merged.heroesTarget = Number(secondary.heroesTarget);
  if ((Number(merged.championsTarget) || 0) === 0 && (Number(secondary.championsTarget) || 0) > 0) merged.championsTarget = Number(secondary.championsTarget);

  const closedAtMax = Math.max(Number(existing.closedAt) || 0, Number(incoming.closedAt) || 0);
  const reopenedAtMax = Math.max(Number(existing.reopenedAt) || 0, Number(incoming.reopenedAt) || 0);
  if (primary.isClosed === true && closedAtMax >= reopenedAtMax) {
    merged.isClosed = true;
    if (closedAtMax > 0) merged.closedAt = closedAtMax;
  } else if (secondary.isClosed === true && primary.isClosed !== false && closedAtMax >= reopenedAtMax) {
    merged.isClosed = true;
    if (closedAtMax > 0) merged.closedAt = closedAtMax;
  } else if (reopenedAtMax > closedAtMax && (primary.isClosed === false || secondary.isClosed === false)) {
    merged.isClosed = false;
    merged.reopenedAt = reopenedAtMax;
  }

  merged.updatedAt = Math.max(exTs, inTs, closedAtMax, reopenedAtMax);
  return merged;
}

// ================================================================
//  ⭐ v25.6.0: دوال نقية مساعدة لشاشة المقارنة السنوية (#yoy — المرحلة الأولى)
// ================================================================
const YOY_ALL_BRANCHES_ID = '__ALL__';
const YOY_MIN_YEARS = 2;
const YOY_MAX_YEARS = 4;
const YOY_INCOMPLETE_DAYS_THRESHOLD = 25;

function buildYoYAvailableYears(currentYear, daily, yoyManualTotals) {
  const nowYear = Number(currentYear) || new Date().getFullYear();
  const yearsSet = new Set();
  for (let y = nowYear; y >= nowYear - 5; y--) {
    yearsSet.add(y);
  }
  const addYear = (rawY) => {
    const y = Number(rawY);
    if (Number.isInteger(y) && y >= 2000 && y <= nowYear + 1) {
      yearsSet.add(y);
    }
  };
  if (daily && typeof daily === 'object') {
    for (const k of Object.keys(daily)) {
      const parsed = parseDailyKey(k);
      if (parsed && parsed.normDate && parsed.normDate.length >= 4) {
        addYear(parsed.normDate.slice(0, 4));
      }
    }
  }
  if (yoyManualTotals && typeof yoyManualTotals === 'object') {
    for (const [k, v] of Object.entries(yoyManualTotals)) {
      if (v === null || v === undefined || v === '') continue;
      const num = Number(v);
      if (!Number.isFinite(num) || num <= 0) continue;
      const m = String(k || '').match(/^(\d{4})-\d{2}\|/);
      if (m) addYear(m[1]);
    }
  }
  return Array.from(yearsSet).sort((a, b) => b - a);
}

function normalizeYoYSelectedYears(selectedYears, primaryYearFallback) {
  const fallbackPrimary = Number(primaryYearFallback) || new Date().getFullYear();
  const unique = [];
  const seen = new Set();
  if (Array.isArray(selectedYears)) {
    for (const rawY of selectedYears) {
      const y = Number(rawY);
      if (Number.isInteger(y) && y >= 2000 && y <= 2100 && !seen.has(y)) {
        seen.add(y);
        unique.push(y);
      }
    }
  }
  unique.sort((a, b) => b - a);
  if (unique.length === 0) {
    return [fallbackPrimary, fallbackPrimary - 1];
  }
  if (unique.length === 1) {
    unique.push(unique[0] - 1);
  }
  return unique.slice(0, YOY_MAX_YEARS);
}

function resolveYoYBaseYear(selectedYears, requestedBaseYear) {
  const sorted = normalizeYoYSelectedYears(selectedYears);
  const primary = sorted[0];
  const req = Number(requestedBaseYear);
  if (Number.isInteger(req) && req !== primary && sorted.includes(req)) {
    return req;
  }
  // افتراضياً: السنة السابقة مباشرة لأحدث سنة مختارة إن وُجدت، وإلا التي تليها ترتيبياً
  if (sorted.includes(primary - 1)) return primary - 1;
  return sorted[1];
}

function isYoYMonthCompleted(year, monthNum, refDate) {
  const ref = refDate instanceof Date && !isNaN(refDate.getTime()) ? refDate : new Date();
  const ry = ref.getFullYear();
  const rm = ref.getMonth() + 1;
  const y = Number(year);
  const m = Number(monthNum);
  return y < ry || (y === ry && m < rm);
}

function getYoYDaysInMonth(year, monthNum) {
  return new Date(Number(year), Number(monthNum), 0).getDate() || 30;
}

function getYoYGrowthHeatMeta(growth, hasBase) {
  if (!hasBase || !Number.isFinite(Number(growth))) {
    return { level: 0, dir: 'zero', cssClass: 'is-zero', bgStyle: {} };
  }
  const g = Number(growth);
  if (Math.abs(g) < 0.05) {
    return { level: 0, dir: 'flat', cssClass: 'is-zero', bgStyle: {} };
  }
  const abs = Math.abs(g);
  let alpha = 0.07;
  let level = 1;
  if (abs >= 30) { alpha = 0.24; level = 4; }
  else if (abs >= 15) { alpha = 0.18; level = 3; }
  else if (abs >= 5) { alpha = 0.12; level = 2; }
  const dir = g > 0 ? 'up' : 'down';
  const cssClass = g > 0 ? `is-ok yoy-heat-up-${level}` : `is-danger yoy-heat-down-${level}`;
  const rgba = g > 0 ? `rgba(16, 185, 129, ${alpha})` : `rgba(244, 63, 94, ${alpha})`;
  return { level, dir, cssClass, bgStyle: { '--yoy-heat-bg': rgba } };
}

function buildYoYSparklineMeta(values, width = 76, height = 22, pad = 3) {
  const nums = Array.isArray(values) ? values.map(v => Math.max(0, Number(v) || 0)) : [];
  if (nums.length < 2) {
    return { points: '', lastX: 0, lastY: height / 2, trend: 'flat', hasData: false };
  }
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  const hasData = maxVal > 0;
  const span = maxVal - minVal;
  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);
  const coords = nums.map((val, idx) => {
    const x = pad + (idx / (nums.length - 1)) * innerW;
    const norm = span > 0 ? (val - minVal) / span : 0.5;
    const y = pad + (1 - norm) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });
  const first = nums[0];
  const last = nums[nums.length - 1];
  const trend = last > first ? 'up' : (last < first ? 'down' : 'flat');
  const lastPt = coords[coords.length - 1];
  return {
    points: coords.map(c => `${c[0]},${c[1]}`).join(' '),
    lastX: lastPt[0],
    lastY: lastPt[1],
    trend,
    hasData,
  };
}

// ================================================================
//  ⭐ v25.7.0: محرك الذكاء الإحصائي الفوري (#yoy — المرحلة الثانية)
//  دوال نقية 100% محلية (0ms) بدون أي استدعاء API خارجي أو تعديل لقاعدة البيانات
// ================================================================
const YOY_NOTE_MAX_LEN = 120;
const YOY_ANOMALY_THRESHOLD_PCT = 20;
const YOY_WHATIF_MIN = -20;
const YOY_WHATIF_MAX = 30;

function sanitizeYoYNoteText(val) {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, YOY_NOTE_MAX_LEN);
}

function mergeYoYNotesWithTombstones(localMap, cloudMap) {
  const merged = {};
  if (localMap && typeof localMap === 'object') {
    for (const [k, v] of Object.entries(localMap)) {
      if (v === null) {
        merged[k] = null;
      } else if (v !== undefined) {
        const clean = sanitizeYoYNoteText(v);
        if (clean) merged[k] = clean;
      }
    }
  }
  if (cloudMap && typeof cloudMap === 'object') {
    for (const [k, v] of Object.entries(cloudMap)) {
      if (v === null) {
        delete merged[k];
      } else if (merged[k] === null) {
        // الإبقاء على إشارة المسح المحلية المعلّقة لحين تأكيد رفعها إلى السحابة
      } else if (v !== undefined) {
        const clean = sanitizeYoYNoteText(v);
        if (clean) merged[k] = clean;
      }
    }
  }
  return merged;
}

function computeYoYSeasonalityForecast(monthlyRows, opts = {}) {
  const rows = Array.isArray(monthlyRows) ? monthlyRows : [];
  const currentYear = Number(opts.currentCalYear) || new Date().getFullYear();
  const baseYear = Number(opts.baseYear) || (currentYear - 1);
  const cutoffMonth = Math.min(12, Math.max(1, Number(opts.cutoffMonth) || 1));
  const cutoffDay = Math.max(1, Number(opts.cutoffDay) || 1);
  const ytdCurrent = Math.max(0, Number(opts.ytdCurrent) || 0);
  const ytdBase = Math.max(0, Number(opts.ytdBase) || 0);
  const rawWhatIf = Number(opts.whatIfPct) || 0;
  const whatIfPct = Math.min(YOY_WHATIF_MAX, Math.max(YOY_WHATIF_MIN, rawWhatIf));
  const selectedYears = Array.isArray(opts.selectedYears) ? opts.selectedYears.map(Number) : [currentYear, baseYear];

  const histYears = Array.from(new Set(selectedYears.filter(y => Number.isInteger(y) && y < currentYear)))
    .sort((a, b) => b - a);
  const validHistYears = [];
  const weightSumByMonth = {};
  for (let m = 1; m <= 12; m++) weightSumByMonth[m] = 0;

  for (const y of histYears) {
    const yearTotal = rows.reduce((s, r) => s + Math.max(0, Number(r.valuesByYear?.[y]) || 0), 0);
    if (yearTotal <= 0) continue;
    validHistYears.push(y);
    for (let m = 1; m <= 12; m++) {
      const row = rows.find(r => r.monthNum === m);
      const val = Math.max(0, Number(row?.valuesByYear?.[y]) || 0);
      weightSumByMonth[m] += val / yearTotal;
    }
  }

  const weights = {};
  const histCount = validHistYears.length;
  for (let m = 1; m <= 12; m++) {
    weights[m] = histCount > 0 ? (weightSumByMonth[m] / histCount) : (1 / 12);
  }

  const baseFullTotal = rows.reduce((s, r) => s + Math.max(0, Number(r.valuesByYear?.[baseYear]) || 0), 0);
  const daysInCutoffMonth = getYoYDaysInMonth(currentYear, cutoffMonth);
  const cutoffMonthElapsedFrac = Math.min(1, cutoffDay / daysInCutoffMonth);

  let completedWeight = 0;
  for (let m = 1; m < cutoffMonth; m++) completedWeight += weights[m];
  completedWeight += weights[cutoffMonth] * cutoffMonthElapsedFrac;
  const remainingWeight = Math.max(0, 1 - completedWeight);

  // ربط الأثر الموسمي بتاريخ السنة الأساسية مع احترام متوسط أوزان السنوات التاريخية المتاحة
  const baseCompletedApprox = ytdBase > 0
    ? Math.min(baseFullTotal, ytdBase)
    : baseFullTotal * completedWeight;
  const baseRemaining = Math.max(0, baseFullTotal - baseCompletedApprox);

  let histAnnualAvg = baseFullTotal;
  if (histCount > 1) {
    const sumAnnual = validHistYears.reduce((acc, y) => acc + rows.reduce((s, r) => s + Math.max(0, Number(r.valuesByYear?.[y]) || 0), 0), 0);
    histAnnualAvg = sumAnnual / histCount;
  }

  let paceRatio = 1;
  if (ytdBase > 0) {
    paceRatio = ytdCurrent / ytdBase;
  } else if (completedWeight > 0 && histAnnualAvg > 0 && ytdCurrent > 0) {
    paceRatio = ytdCurrent / (histAnnualAvg * completedWeight);
  }

  const seasonalBaselineRemaining = histCount > 1
    ? (baseRemaining * 0.65 + (histAnnualAvg * remainingWeight) * 0.35)
    : baseRemaining;

  const hasForecast = (baseFullTotal > 0 || ytdCurrent > 0) && (validHistYears.length > 0 || ytdCurrent > 0);
  const whatIfFactor = 1 + (whatIfPct / 100);
  const projectedRemaining = hasForecast
    ? Math.max(0, seasonalBaselineRemaining * paceRatio * whatIfFactor)
    : 0;
  const projectedTotal = ytdCurrent + projectedRemaining;
  const projectedDiff = projectedTotal - baseFullTotal;
  const projectedGrowth = baseFullTotal > 0 ? (projectedDiff / baseFullTotal) * 100 : 0;

  return {
    currentYear,
    baseYear,
    ytdCurrent,
    ytdBase,
    baseFullTotal,
    baseRemaining,
    historicalYearsUsed: validHistYears,
    completedWeight,
    remainingWeight,
    weights,
    paceRatio,
    whatIfPct,
    projectedRemaining,
    projectedTotal,
    projectedDiff,
    projectedGrowth,
    hasForecast,
  };
}

function computeYoYRunRateToBeat(opts = {}) {
  const refDate = opts.refDate instanceof Date && !isNaN(opts.refDate.getTime()) ? opts.refDate : new Date();
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1;
  const day = refDate.getDate();

  const daysInMonth = getYoYDaysInMonth(year, month);
  const monthRemDays = Math.max(0, daysInMonth - day);
  const baseMonthTotal = Math.max(0, Number(opts.baseMonthTotal) || 0);
  const currMonthSoFar = Math.max(0, Number(opts.currMonthSoFar) || 0);
  const mTarget0 = baseMonthTotal;
  const mTarget10 = baseMonthTotal * 1.1;

  const endOfYear = new Date(year, 11, 31);
  const startOfToday = new Date(year, refDate.getMonth(), day);
  const yearRemDays = Math.max(0, Math.round((endOfYear - startOfToday) / 86400000));
  const baseYearTotal = Math.max(0, Number(opts.baseYearTotal) || 0);
  const ytdCurrent = Math.max(0, Number(opts.ytdCurrent) || 0);
  const yTarget0 = baseYearTotal;
  const yTarget10 = baseYearTotal * 1.1;

  const calcPace = (target, soFar, remDays) => {
    const gap = Math.max(0, target - soFar);
    if (gap <= 0) return { needed: 0, achieved: target > 0 };
    if (remDays <= 0) return { needed: gap, achieved: false };
    return { needed: gap / remDays, achieved: false };
  };

  const m0 = calcPace(mTarget0, currMonthSoFar, monthRemDays);
  const m10 = calcPace(mTarget10, currMonthSoFar, monthRemDays);
  const y0 = calcPace(yTarget0, ytdCurrent, yearRemDays);
  const y10 = calcPace(yTarget10, ytdCurrent, yearRemDays);

  return {
    month: {
      remainingDays: monthRemDays,
      baseTarget: baseMonthTotal,
      currentSoFar: currMonthSoFar,
      target0: mTarget0,
      target10: mTarget10,
      needed0: m0.needed,
      needed10: m10.needed,
      alreadyBeat0: m0.achieved,
      alreadyBeat10: m10.achieved,
      hasBase: baseMonthTotal > 0,
    },
    year: {
      remainingDays: yearRemDays,
      baseTarget: baseYearTotal,
      currentSoFar: ytdCurrent,
      target0: yTarget0,
      target10: yTarget10,
      needed0: y0.needed,
      needed10: y10.needed,
      alreadyBeat0: y0.achieved,
      alreadyBeat10: y10.achieved,
      hasBase: baseYearTotal > 0,
    },
  };
}

function computeYoYMomentum(monthlyRows, currentCalYear, primaryYear, baseYear, refDate) {
  const rows = Array.isArray(monthlyRows) ? monthlyRows : [];
  const ref = refDate instanceof Date && !isNaN(refDate.getTime()) ? refDate : new Date();
  const isCurrentPrimary = Number(primaryYear) === Number(currentCalYear);
  const cutoffMonth = ref.getMonth() + 1;

  // استبعاد الأشهر المستقبلية في السنة الجارية حتى لا تُشوّه متوسط الزخم
  let eligible = rows.filter(r => {
    const curr = Number(r.valuesByYear?.[primaryYear]) || 0;
    const prev = Number(r.valuesByYear?.[baseYear]) || 0;
    if (isCurrentPrimary && r.monthNum > cutoffMonth) return false;
    if (isCurrentPrimary && r.monthNum === cutoffMonth && curr <= 0) return false;
    return prev > 0 && curr > 0;
  });

  if (isCurrentPrimary) {
    const completedOnly = eligible.filter(r => r.monthNum < cutoffMonth);
    if (completedOnly.length >= 3) eligible = completedOnly;
  }

  if (eligible.length < 2) {
    return { status: 'insufficient', recentGrowth: 0, overallGrowth: 0, delta: 0, monthsCount: eligible.length, recentMonths: [] };
  }

  const allCurr = eligible.reduce((s, r) => s + (Number(r.valuesByYear?.[primaryYear]) || 0), 0);
  const allBase = eligible.reduce((s, r) => s + (Number(r.valuesByYear?.[baseYear]) || 0), 0);
  const overallGrowth = allBase > 0 ? ((allCurr - allBase) / allBase) * 100 : 0;

  const recentSlice = eligible.slice(-Math.min(3, eligible.length));
  const recCurr = recentSlice.reduce((s, r) => s + (Number(r.valuesByYear?.[primaryYear]) || 0), 0);
  const recBase = recentSlice.reduce((s, r) => s + (Number(r.valuesByYear?.[baseYear]) || 0), 0);
  const recentGrowth = recBase > 0 ? ((recCurr - recBase) / recBase) * 100 : 0;
  const delta = recentGrowth - overallGrowth;

  let status = 'stable';
  if (delta >= 3) status = 'accelerating';
  else if (delta <= -3) status = 'slowing';

  return {
    status,
    recentGrowth,
    overallGrowth,
    delta,
    monthsCount: eligible.length,
    recentMonths: recentSlice.map(r => r.monthNum),
  };
}

function computeYoYCAGR(yearTotalsMap, selectedYears, currentCalYear) {
  const years = Array.isArray(selectedYears) ? selectedYears.map(Number).filter(Number.isInteger) : [];
  if (years.length < 3 || !yearTotalsMap || typeof yearTotalsMap !== 'object') {
    return { available: false, reason: 'need3', value: 0, fromYear: null, toYear: null, span: 0, isFullYearsOnly: false };
  }
  const positiveYears = Array.from(new Set(years))
    .filter(y => (Number(yearTotalsMap[y]) || 0) > 0)
    .sort((a, b) => a - b);

  if (positiveYears.length < 2) {
    return { available: false, reason: 'insufficient', value: 0, fromYear: null, toYear: null, span: 0, isFullYearsOnly: false };
  }

  // تفضيل السنوات المكتملة عند وجود سنتين مكتملتين فأكثر لتجنّب تشويه التقدير بسبب السنة الجارية
  const completedPositive = positiveYears.filter(y => y < Number(currentCalYear));
  const useCompleted = completedPositive.length >= 2;
  const pool = useCompleted ? completedPositive : positiveYears;
  const fromYear = pool[0];
  const toYear = pool[pool.length - 1];
  const span = toYear - fromYear;
  const startVal = Number(yearTotalsMap[fromYear]) || 0;
  const endVal = Number(yearTotalsMap[toYear]) || 0;

  if (span <= 0 || startVal <= 0 || endVal <= 0) {
    return { available: false, reason: 'insufficient', value: 0, fromYear, toYear, span, isFullYearsOnly: useCompleted };
  }

  const value = (Math.pow(endVal / startVal, 1 / span) - 1) * 100;
  return {
    available: Number.isFinite(value),
    reason: '',
    value: Number.isFinite(value) ? value : 0,
    fromYear,
    toYear,
    span,
    startVal,
    endVal,
    isFullYearsOnly: useCompleted,
  };
}

function computeYoYDriversAndAnomalies(monthlyRows, primaryYear, baseYear, currentCalYear, refDate, anomalyThreshold = YOY_ANOMALY_THRESHOLD_PCT) {
  const rows = Array.isArray(monthlyRows) ? monthlyRows : [];
  const ref = refDate instanceof Date && !isNaN(refDate.getTime()) ? refDate : new Date();
  const isCurrentPrimary = Number(primaryYear) === Number(currentCalYear);
  const cutoffMonth = ref.getMonth() + 1;

  // استبعاد الأشهر المستقبلية الصفرية للسنة الجارية من محركات التراجع والتنبيهات
  const comparable = rows.filter(r => {
    const prev = Number(r.valuesByYear?.[baseYear]) || 0;
    const curr = Number(r.valuesByYear?.[primaryYear]) || 0;
    if (prev <= 0) return false;
    if (isCurrentPrimary && r.monthNum > cutoffMonth && curr <= 0) return false;
    if (isCurrentPrimary && r.monthNum === cutoffMonth && curr <= 0) return false;
    return true;
  }).map(r => {
    const curr = Number(r.valuesByYear?.[primaryYear]) || 0;
    const prev = Number(r.valuesByYear?.[baseYear]) || 0;
    const diff = curr - prev;
    const growth = prev > 0 ? (diff / prev) * 100 : 0;
    return {
      monthNum: r.monthNum,
      monthName: r.monthName || String(r.monthNum),
      current: curr,
      previous: prev,
      diff,
      growth,
    };
  });

  const completedComparable = isCurrentPrimary
    ? comparable.filter(x => x.monthNum < cutoffMonth)
    : comparable;
  const topGrowth = comparable.filter(x => x.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 2);
  const topDrop = completedComparable.filter(x => x.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 2);
  const anomalyMonthSet = new Set(
    completedComparable
      .filter(x => Math.abs(x.growth) >= anomalyThreshold)
      .map(x => x.monthNum)
  );
  const anomalies = completedComparable.filter(x => anomalyMonthSet.has(x.monthNum)).sort((a, b) => Math.abs(b.growth) - Math.abs(a.growth));

  // الأشهر الذهبية من سنة الأساس المكتملة (أو سنة المقارنة إن لم تتوفر أساس)
  const baseTotal = rows.reduce((s, r) => s + Math.max(0, Number(r.valuesByYear?.[baseYear]) || 0), 0);
  const goldenYear = baseTotal > 0 ? Number(baseYear) : Number(primaryYear);
  const goldenTotal = rows.reduce((s, r) => s + Math.max(0, Number(r.valuesByYear?.[goldenYear]) || 0), 0);
  let goldenMonths = [];
  let goldenSharePct = 0;
  if (goldenTotal > 0) {
    goldenMonths = rows
      .map(r => ({
        monthNum: r.monthNum,
        monthName: r.monthName || String(r.monthNum),
        value: Math.max(0, Number(r.valuesByYear?.[goldenYear]) || 0),
        sharePct: (Math.max(0, Number(r.valuesByYear?.[goldenYear]) || 0) / goldenTotal) * 100,
      }))
      .filter(x => x.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 3);
    goldenSharePct = goldenMonths.reduce((s, x) => s + x.sharePct, 0);
  }

  return {
    topGrowth,
    topDrop,
    anomalies,
    anomalyMonthNums: Array.from(anomalyMonthSet),
    goldenYear,
    goldenMonths,
    goldenSharePct,
  };
}

function buildYoYExecutiveBrief(ctx) {
  const {
    lang = 'ar',
    primaryYear,
    baseYear,
    ytd,
    totalPrimary,
    totalBase,
    overallGrowth,
    forecast,
    momentum,
    cagr,
    drivers,
    notesCount = 0,
    fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US'),
  } = ctx || {};

  const isEn = lang === 'en';
  const lines = [];
  const ltr = (s) => `\u200E${s}\u200E`;

  if (ytd && ytd.hasBase) {
    const absG = Math.abs(ytd.growth).toFixed(1);
    const sign = ytd.diff >= 0 ? '+' : '-';
    const absD = fmt(Math.abs(ytd.diff));
    lines.push(
      isEn
        ? `YTD through ${ytd.dateLabel}: ${ytd.currentYear} stands at ${fmt(ytd.currentTotal)} vs ${fmt(ytd.baseTotal)} in ${ytd.baseYear} (${sign}${absD}, ${ytd.growth >= 0 ? 'up' : 'down'} ${absG}%).`
        : `أداء نفس الفترة المنقضية حتى ${ytd.dateLabel}: سجّلت ${ytd.currentYear} نحو ${fmt(ytd.currentTotal)} مقابل ${fmt(ytd.baseTotal)} في ${ytd.baseYear} (${ytd.growth >= 0 ? 'نمو' : 'تراجع'} ${ltr(absG + '%')} بفارق ${ltr(sign + absD)}).`
    );
  } else if (totalBase > 0) {
    const absG = Math.abs(overallGrowth).toFixed(1);
    const diff = totalPrimary - totalBase;
    lines.push(
      isEn
        ? `Full-year ${primaryYear} vs ${baseYear}: ${fmt(totalPrimary)} vs ${fmt(totalBase)} (${overallGrowth >= 0 ? 'up' : 'down'} ${absG}%, ${diff >= 0 ? '+' : '-'}${fmt(Math.abs(diff))}).`
        : `إجمالي ${primaryYear} مقابل ${baseYear}: ${fmt(totalPrimary)} مقابل ${fmt(totalBase)} (${overallGrowth >= 0 ? 'نمو' : 'تراجع'} ${ltr(absG + '%')} بفارق ${ltr((diff >= 0 ? '+' : '-') + fmt(Math.abs(diff)))}).`
    );
  }

  if (drivers) {
    const g0 = drivers.topGrowth && drivers.topGrowth[0];
    const d0 = drivers.topDrop && drivers.topDrop[0];
    if (g0 && d0) {
      lines.push(
        isEn
          ? `Key drivers: ${g0.monthName} led growth (+${fmt(g0.diff)}, +${g0.growth.toFixed(1)}%), while ${d0.monthName} caused the largest drag (-${fmt(Math.abs(d0.diff))}, ${d0.growth.toFixed(1)}%).`
          : `أبرز المحرّكات: قاد ${g0.monthName} النمو (${ltr('+' + fmt(g0.diff))}، ${ltr('+' + g0.growth.toFixed(1) + '%')})، بينما مثّل ${d0.monthName} الفجوة الأكبر (${ltr('-' + fmt(Math.abs(d0.diff)))}، ${ltr(d0.growth.toFixed(1) + '%')}).`
      );
    } else if (g0) {
      lines.push(
        isEn
          ? `Top growth driver: ${g0.monthName} contributed +${fmt(g0.diff)} (+${g0.growth.toFixed(1)}%) vs ${baseYear}.`
          : `أكبر محرّك للنمو: شهر ${g0.monthName} بأثر ${ltr('+' + fmt(g0.diff))} (${ltr('+' + g0.growth.toFixed(1) + '%')}) مقارنة بسنة ${baseYear}.`
      );
    } else if (d0) {
      lines.push(
        isEn
          ? `Largest gap: ${d0.monthName} dropped -${fmt(Math.abs(d0.diff))} (${d0.growth.toFixed(1)}%) vs ${baseYear}.`
          : `أكبر فجوة تراجع: شهر ${d0.monthName} بانخفاض ${ltr('-' + fmt(Math.abs(d0.diff)))} (${ltr(d0.growth.toFixed(1) + '%')}) مقارنة بسنة ${baseYear}.`
      );
    }
  }

  if (forecast && forecast.hasForecast) {
    const fSign = forecast.projectedGrowth >= 0 ? '+' : '-';
    const wfNote = forecast.whatIfPct !== 0
      ? (isEn ? ` (What-If ${forecast.whatIfPct > 0 ? '+' : ''}${forecast.whatIfPct}%)` : ` (محاكاة ${ltr((forecast.whatIfPct > 0 ? '+' : '') + forecast.whatIfPct + '%')})`)
      : '';
    lines.push(
      isEn
        ? `Seasonality-weighted forecast${wfNote}: projected close for ${forecast.currentYear} is ${fmt(forecast.projectedTotal)} (${fSign}${Math.abs(forecast.projectedGrowth).toFixed(1)}% vs ${forecast.baseYear}).`
        : `التوقع الموسمي لنهاية ${forecast.currentYear}${wfNote}: إغلاق متوقع عند ${fmt(forecast.projectedTotal)} (${forecast.projectedGrowth >= 0 ? 'نمو' : 'تراجع'} ${ltr(Math.abs(forecast.projectedGrowth).toFixed(1) + '%')} مقابل ${forecast.baseYear}).`
    );
  } else if (cagr && cagr.available) {
    lines.push(
      isEn
        ? `Multi-year pace (${cagr.fromYear}–${cagr.toYear}): CAGR stands at ${cagr.value >= 0 ? '+' : ''}${cagr.value.toFixed(1)}% per year.`
        : `المسار متعدد السنوات (${ltr(cagr.fromYear + '–' + cagr.toYear)}): معدل النمو السنوي المركّب ${ltr((cagr.value >= 0 ? '+' : '') + cagr.value.toFixed(1) + '%')}.`
    );
  }

  if (momentum && momentum.status !== 'insufficient') {
    const statusMapAr = { accelerating: 'تسارع إيجابي', stable: 'مستقر', slowing: 'تباطؤ يحتاج تنشيط' };
    const statusMapEn = { accelerating: 'Accelerating', stable: 'Stable', slowing: 'Slowing — Needs Push' };
    const goldenBit = (drivers && drivers.goldenMonths && drivers.goldenMonths.length > 0)
      ? (isEn
        ? ` Top seasonal months (${drivers.goldenMonths.map(x => x.monthName).join(', ')}) generate ${drivers.goldenSharePct.toFixed(0)}% of ${drivers.goldenYear}.`
        : ` وتشكّل الأشهر الذهبية (${drivers.goldenMonths.map(x => x.monthName).join('، ')}) نحو ${ltr(drivers.goldenSharePct.toFixed(0) + '%')} من مبيعات ${drivers.goldenYear}.`)
      : '';
    const noteBit = notesCount > 0
      ? (isEn ? ` (${notesCount} operational note(s) attached).` : ` (${notesCount} ملاحظة تشغيلية موثّقة).`)
      : '';
    lines.push(
      isEn
        ? `Momentum is ${statusMapEn[momentum.status]} (last 3 active months ${momentum.recentGrowth >= 0 ? '+' : ''}${momentum.recentGrowth.toFixed(1)}% vs ${momentum.overallGrowth >= 0 ? '+' : ''}${momentum.overallGrowth.toFixed(1)}% avg).${goldenBit}${noteBit}`
        : `مؤشر الزخم: ${statusMapAr[momentum.status]} (آخر 3 أشهر نشطة ${ltr((momentum.recentGrowth >= 0 ? '+' : '') + momentum.recentGrowth.toFixed(1) + '%')} مقابل متوسط ${ltr((momentum.overallGrowth >= 0 ? '+' : '') + momentum.overallGrowth.toFixed(1) + '%')}).${goldenBit}${noteBit}`
    );
  }

  return lines.slice(0, 4);
}

function buildYoYWhatsAppSummary(meta) {
  const {
    lang = 'ar',
    companyName = '',
    appVersion = '',
    branchName = '',
    years = [],
    primaryYear,
    baseYear,
    ytd,
    totalPrimary,
    totalBase,
    overallGrowth,
    briefLines = [],
    notesList = [],
    whatIfPct = 0,
    fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US'),
    currencyLabel = 'ر.س',
  } = meta || {};

  const isEn = lang === 'en';
  const lines = [];
  lines.push(isEn ? `📊 *${companyName} — Executive YoY Report*` : `📊 *${companyName} — التقرير التنفيذي للمقارنة السنوية*`);
  lines.push(isEn ? `Branch: ${branchName}` : `الفرع: ${branchName}`);
  lines.push(isEn ? `Years: ${years.join(' · ')} (Base: ${baseYear})` : `السنوات: ${years.join(' · ')} (الأساس: ${baseYear})`);
  if (whatIfPct !== 0) {
    lines.push(isEn ? `What-If Scenario: ${whatIfPct > 0 ? '+' : ''}${whatIfPct}%` : `محاكاة الأشهر المتبقية: ${whatIfPct > 0 ? '+' : ''}${whatIfPct}%`);
  }
  lines.push('━━━━━━━━━━━━━━');

  if (ytd && ytd.hasBase) {
    lines.push(
      isEn
        ? `• *YTD (${ytd.dateLabel}):* ${fmt(ytd.currentTotal)} vs ${fmt(ytd.baseTotal)} ${currencyLabel} (${ytd.growth >= 0 ? '↑' : '↓'} ${Math.abs(ytd.growth).toFixed(1)}%)`
        : `• *نفس الفترة (حتى ${ytd.dateLabel}):* ${fmt(ytd.currentTotal)} مقابل ${fmt(ytd.baseTotal)} ${currencyLabel} (${ytd.growth >= 0 ? '↑' : '↓'} ${Math.abs(ytd.growth).toFixed(1)}%)`
    );
  }
  lines.push(
    isEn
      ? `• *${primaryYear} Total:* ${fmt(totalPrimary)} ${currencyLabel}`
      : `• *إجمالي ${primaryYear}:* ${fmt(totalPrimary)} ${currencyLabel}`
  );
  lines.push(
    isEn
      ? `• *${baseYear} Base:* ${fmt(totalBase)} ${currencyLabel} (${overallGrowth >= 0 ? '↑' : '↓'} ${Math.abs(overallGrowth).toFixed(1)}%)`
      : `• *إجمالي الأساس ${baseYear}:* ${fmt(totalBase)} ${currencyLabel} (${overallGrowth >= 0 ? '↑' : '↓'} ${Math.abs(overallGrowth).toFixed(1)}%)`
  );

  if (briefLines.length > 0) {
    lines.push('');
    lines.push(isEn ? '*Reading Between the Lines:*' : '*قراءة ما بين السطور:*');
    briefLines.forEach(line => lines.push(`- ${line}`));
  }

  if (notesList.length > 0) {
    lines.push('');
    lines.push(isEn ? '*Operational Notes:*' : '*ملاحظات تشغيلية موثّقة:*');
    notesList.slice(0, 8).forEach(item => {
      lines.push(`- ${item.label}: ${item.text}`);
    });
  }

  if (appVersion) {
    lines.push('');
    lines.push(`${companyName} · v${appVersion}`);
  }
  return lines.join('\n');
}

// ⭐ v25.3.3: استخراج الشهر القياسي (YYYY-MM) بدقة من أي صيغة تاريخ أو مفتاح
function extractYearMonth(val) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return `${val.getFullYear()}-${String(val.getMonth() + 1).padStart(2, '0')}`;
  }
  let str = String(val).replace(/[\u0660-\u0669]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
  if (!str) return '';

  // إذا كانت القيمة بالفعل YYYY-MM
  if (/^\d{4}[\/\-\.]\d{1,2}$/.test(str)) {
    const parts = str.split(/[\/\-\.]/);
    return `${parts[0]}-${String(parseInt(parts[1], 10)).padStart(2, '0')}`;
  }

  // محاولة التطبيع القياسي كـ YYYY-MM-DD
  const norm = normalizeDateStr(str);
  if (norm && norm.length >= 7) {
    return norm.slice(0, 7);
  }

  // YYYY-MM في بداية السلسلة
  const ymMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})/);
  if (ymMatch) {
    const m = parseInt(ymMatch[2], 10);
    if (m >= 1 && m <= 12) {
      return `${ymMatch[1]}-${String(m).padStart(2, '0')}`;
    }
  }

  // DD-MM-YYYY أو MM-YYYY
  const myMatch = str.match(/(\d{1,2})[\/\-\.](\d{4})/);
  if (myMatch) {
    const m = parseInt(myMatch[1], 10);
    if (m >= 1 && m <= 12) {
      return `${myMatch[2]}-${String(m).padStart(2, '0')}`;
    }
  }

  return '';
}

// ================================================================
//  Hash, PBKDF2 & Local Offline Verifier Functions (v25.3.7)
// ================================================================
const SAMX_PBKDF2_ITERATIONS = 100000;
const SAMX_LOCAL_VERIFIERS_KEY = 'samx_local_verifiers';
const SAMX_OFFLINE_PROFILES_KEY = 'samx_offline_profiles';
const SAMX_AUTH_TOKEN_KEY = 'samx_auth_token';

function simpleHash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const p1 = (h2 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h1 >>> 0).toString(16).padStart(8, '0');
  let extra = '';
  for (let r = 0; r < 3; r++) {
    let x = r * 9973;
    for (let i = 0; i < str.length; i++) x = (Math.imul(x, 31) + str.charCodeAt(i) + r) >>> 0;
    extra += (x >>> 0).toString(16).padStart(8, '0');
  }
  return p1 + p2 + extra;
}

async function sha256(text) {
  if (typeof text !== 'string') text = String(text || '');
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = new TextEncoder().encode(text);
      const hash = await crypto.subtle.digest('SHA-256', buf);
      return 'w_' + Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) {}
  }
  return 'f_' + simpleHash(text);
}

// ⭐ v23.29: تحويل الأرقام العربية/الفارسية إلى لاتينية لمنع فشل تسجيل الدخول على الهواتف
function normalizeDigits(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/[\u0660-\u0669]/g, d => '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(d)])
    .replace(/[\u06F0-\u06F9]/g, d => '0123456789'['۰۱۲۳۴۵۶۷۸۹'.indexOf(d)]);
}

// ⭐ v24.0.0: فحص التساوي الآمن زمنياً لمنع هجمات التوقيت (Timing-Attack Resistant Equality)
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < a.length ? a.charCodeAt(i) : 0;
    const cb = i < b.length ? b.charCodeAt(i) : 0;
    mismatch |= ca ^ cb;
  }
  return mismatch === 0;
}

function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

async function derivePBKDF2Hex(plain, saltBytes, iterations = SAMX_PBKDF2_ITERATIONS) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(plain)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashPasswordPBKDF2(plainPassword) {
  const normalized = normalizeDigits(String(plainPassword || '').trim());
  if (typeof crypto !== 'undefined' && crypto.subtle && crypto.getRandomValues) {
    try {
      const salt = new Uint8Array(16);
      crypto.getRandomValues(salt);
      const hashHex = await derivePBKDF2Hex(normalized, salt, SAMX_PBKDF2_ITERATIONS);
      if (hashHex) {
        return `pbkdf2$${SAMX_PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hashHex}`;
      }
    } catch (e) {}
  }
  return sha256(normalized);
}

// ⭐ v25.3.7: التحقق المعزز أمنياً مع دعم PBKDF2 + Salt والتوافق الكامل مع التجزئات القديمة
async function verifyPassword(inputPassword, storedHash) {
  if (!inputPassword || !storedHash) return false;
  const p = String(inputPassword).trim();
  const pNorm = normalizeDigits(p);
  const targetHash = String(storedHash).trim();

  // 0. فحص PBKDF2 + Salt
  if (targetHash.startsWith('pbkdf2$')) {
    const parts = targetHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = parseInt(parts[1], 10);
    const saltBytes = hexToBytes(parts[2]);
    const expectedHex = parts[3].toLowerCase();
    if (!Number.isFinite(iterations) || iterations < 1000 || iterations > 1000000 || !saltBytes || !expectedHex) {
      return false;
    }
    try {
      const derivedNorm = await derivePBKDF2Hex(pNorm, saltBytes, iterations);
      if (derivedNorm && timingSafeEqual(derivedNorm, expectedHex)) return true;
      if (pNorm !== p) {
        const derivedRaw = await derivePBKDF2Hex(p, saltBytes, iterations);
        if (derivedRaw && timingSafeEqual(derivedRaw, expectedHex)) return true;
      }
    } catch (e) {}
    return false;
  }

  // 1. فحص عبر sha256 المعزز (النص الأصلي والمطبّع)
  const h1 = await sha256(p);
  if (timingSafeEqual(h1, targetHash)) return true;
  if (pNorm !== p) {
    const h1Norm = await sha256(pNorm);
    if (timingSafeEqual(h1Norm, targetHash)) return true;
  }

  // 2. فحص WebCrypto المجرد (بدون بادئة w_) ومع بادئة w_
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const buf = new TextEncoder().encode(p);
      const hash = await crypto.subtle.digest('SHA-256', buf);
      const rawHex = Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
      if (timingSafeEqual(rawHex, targetHash) || timingSafeEqual('w_' + rawHex, targetHash)) return true;

      if (pNorm !== p) {
        const bufNorm = new TextEncoder().encode(pNorm);
        const hashNorm = await crypto.subtle.digest('SHA-256', bufNorm);
        const rawHexNorm = Array.from(new Uint8Array(hashNorm)).map(b => b.toString(16).padStart(2, '0')).join('');
        if (timingSafeEqual(rawHexNorm, targetHash) || timingSafeEqual('w_' + rawHexNorm, targetHash)) return true;
      }
    } catch (e) {}
  }

  // 3. فحص Fallback hash (بادئة f_ وبدونها)
  const f1 = simpleHash(p);
  if (timingSafeEqual('f_' + f1, targetHash) || timingSafeEqual(f1, targetHash)) return true;
  if (pNorm !== p) {
    const f1Norm = simpleHash(pNorm);
    if (timingSafeEqual('f_' + f1Norm, targetHash) || timingSafeEqual(f1Norm, targetHash)) return true;
  }

  // 4. مطابقة نصية مباشرة للحسابات القديمة غير المشفرة (Legacy Support)
  if (timingSafeEqual(p, targetHash) || timingSafeEqual(pNorm, targetHash)) return true;

  return false;
}

function stripSensitiveUserObj(u) {
  if (!u || typeof u !== 'object') return u;
  const copy = { ...u };
  delete copy.passwordHash;
  delete copy.salt;
  delete copy.password;
  delete copy.newPassword;
  return copy;
}

function loadLocalVerifiers() {
  try {
    const raw = localStorage.getItem(SAMX_LOCAL_VERIFIERS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) {
    return {};
  }
}

async function saveLocalVerifier(username, plainPassword) {
  const uname = normalizeDigits(String(username || '').trim()).toLowerCase();
  const pass = normalizeDigits(String(plainPassword || '').trim());
  if (!uname || !pass) return;
  try {
    const verifierHash = await hashPasswordPBKDF2(pass);
    const map = loadLocalVerifiers();
    map[uname] = { verifierHash, updatedAt: Date.now() };
    localStorage.setItem(SAMX_LOCAL_VERIFIERS_KEY, JSON.stringify(map));
  } catch (e) {}
}

async function verifyLocalVerifier(username, plainPassword) {
  const uname = normalizeDigits(String(username || '').trim()).toLowerCase();
  if (!uname || !plainPassword) return false;
  const map = loadLocalVerifiers();
  const entry = map[uname];
  if (!entry || !entry.verifierHash) return false;
  return verifyPassword(plainPassword, entry.verifierHash);
}

function loadOfflineProfiles() {
  try {
    const raw = localStorage.getItem(SAMX_OFFLINE_PROFILES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveOfflineProfile(userObj) {
  if (!userObj || !userObj.username) return;
  const uname = normalizeDigits(String(userObj.username).trim()).toLowerCase();
  if (!uname) return;
  try {
    const map = loadOfflineProfiles();
    const safeProfile = stripSensitiveUserObj(userObj);
    safeProfile.updatedAt = Date.now();
    map[uname] = safeProfile;
    localStorage.setItem(SAMX_OFFLINE_PROFILES_KEY, JSON.stringify(map));
  } catch (e) {}
}

function getOfflineProfile(username) {
  const uname = normalizeDigits(String(username || '').trim()).toLowerCase();
  if (!uname) return null;
  const map = loadOfflineProfiles();
  return map[uname] || null;
}

// ================================================================
//  ⭐ v25.3.0: WebAuthn / Biometrics Base64URL & Challenge Helpers
// ================================================================
function bufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(base64Url) {
  let base64 = String(base64Url).replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function randomChallenge(length = 32) {
  const arr = new Uint8Array(length);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return arr;
}

// ================================================================
//  Arabic Font for PDF
// ================================================================
let _arabicFontB64 = null;
async function loadArabicFont() {
  if (_arabicFontB64) return _arabicFontB64;
  try {
    const res = await fetch('libs/Amiri-Regular.ttf');
    const buf = await res.arrayBuffer();
    let binary = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    _arabicFontB64 = btoa(binary);
    return _arabicFontB64;
  } catch (e) { return null; }
}

// ⭐ v23: كاش لكل شعار على حدة (يدعم الشعار المخصص) + مهلة أمان لمنع التعليق على الجوال
const _logoCache = {};
async function getLogoDataURL(logoUrl) {
  logoUrl = logoUrl || 'samx-logo.svg';
  if (_logoCache[logoUrl]) return _logoCache[logoUrl];
  if (typeof Image === 'undefined') return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      resolve(val);
    };
    const timeoutId = setTimeout(() => {
      console.warn('[Share] Logo conversion timed out:', logoUrl);
      finish(null);
    }, 3000);

    const drawToPng = (sourceImg) => {
      try {
        const canvas = document.createElement('canvas');
        const w = 400;
        const ratio = (sourceImg.naturalHeight && sourceImg.naturalWidth)
          ? (sourceImg.naturalHeight / sourceImg.naturalWidth)
          : (sourceImg.height && sourceImg.width) ? (sourceImg.height / sourceImg.width) : 1;
        canvas.width = w;
        canvas.height = Math.max(1, Math.round(w * ratio));
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        _logoCache[logoUrl] = dataUrl;
        finish(dataUrl);
      } catch (e) {
        console.warn('[Share] Logo canvas conversion failed:', e);
        finish(null);
      }
    };

    const img = new Image();
    img.crossOrigin = (typeof location !== 'undefined' && location.protocol === 'file:') ? null : 'anonymous';
    img.onload = () => drawToPng(img);
    img.onerror = () => {
      const img2 = new Image();
      img2.onload = () => drawToPng(img2);
      img2.onerror = () => finish(null);
      img2.src = logoUrl;
    };
    img.src = logoUrl;
  });
}

// ================================================================
//  ⭐ v24.3.0: محمل المكتبات الكسول الموحّد (Lazy Load Helper)
//  تحميل ديناميكي غير حاجب للواجهة للمكتبات الثقيلة عند الحاجة فقط
// ================================================================
const _libraryRegistry = {
  xlsx: {
    check: () => window.XLSX && typeof window.XLSX.write === 'function',
    sources: [
      './libs/xlsx.bundle.js',
    ],
    name: 'XLSX (Excel)'
  },
  htmlToImage: {
    check: () => window.htmlToImage && typeof window.htmlToImage.toPng === 'function',
    sources: [
      './libs/html-to-image.min.js',
    ],
    name: 'html-to-image'
  },
  html2canvas: {
    check: () => typeof window.html2canvas === 'function',
    sources: [
      './libs/html2canvas.min.js',
    ],
    name: 'html2canvas'
  },
  pdf: {
    check: () => window.jspdf && window.jspdf.jsPDF,
    groups: [
      ['./libs/jspdf.umd.min.js', './libs/jspdf.plugin.autotable.min.js'],
    ],
    name: 'jsPDF + AutoTable'
  }
};

const _lazyLoadingPromises = {};

function loadScriptSource(src, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve(true);
        return;
      }
      if (existing.dataset.failed === 'true') {
        try { if (existing.parentNode) existing.parentNode.removeChild(existing); } catch (e) {}
      } else {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          existing.dataset.failed = 'true';
          reject(new Error('Timeout waiting for script ' + src));
        }, timeoutMs);
        existing.addEventListener('load', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          existing.dataset.loaded = 'true';
          resolve(true);
        }, { once: true });
        existing.addEventListener('error', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          existing.dataset.failed = 'true';
          reject(new Error('Failed ' + src));
        }, { once: true });
        return;
      }
    }

    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      script.dataset.failed = 'true';
      reject(new Error('Timeout loading ' + src));
    }, timeoutMs);

    script.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.dataset.loaded = 'true';
      resolve(true);
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.dataset.failed = 'true';
      reject(new Error('Failed to load ' + src));
    };
    document.head.appendChild(script);
  });
}

async function lazyLoadLibrary(libKey) {
  const config = _libraryRegistry[libKey];
  if (!config) throw new Error(`Unknown library: ${libKey}`);
  if (config.check()) return true;
  if (_lazyLoadingPromises[libKey]) return _lazyLoadingPromises[libKey];

  _lazyLoadingPromises[libKey] = (async () => {
    try {
      if (config.groups) {
        for (const group of config.groups) {
          try {
            await Promise.all(group.map(src => loadScriptSource(src)));
            if (config.check()) {
              console.log(`[LazyLoad] ✅ ${config.name} loaded`);
              return true;
            }
          } catch (e) {
            console.warn(`[LazyLoad] Group failed for ${config.name}:`, e);
          }
        }
      } else if (config.sources) {
        for (const src of config.sources) {
          try {
            await loadScriptSource(src);
            if (config.check()) {
              console.log(`[LazyLoad] ✅ ${config.name} loaded from ${src}`);
              return true;
            }
          } catch (e) {
            console.warn(`[LazyLoad] Source failed for ${config.name} (${src}):`, e);
          }
        }
      }
      const ok = !!config.check();
      if (!ok) console.error(`[LazyLoad] ❌ Unable to load ${config.name}`);
      return ok;
    } finally {
      _lazyLoadingPromises[libKey] = null;
    }
  })();

  return await _lazyLoadingPromises[libKey];
}

const { createApp, nextTick, markRaw, toRaw } = Vue;

const appInstance = createApp({
  data() {
    return {
      appVersion: APP_VERSION,

      // ⭐ v23.3: نظام الترجمة i18n — Phase 5
      currentLang: (window.SAMX_i18n && window.SAMX_i18n.getLang()) || 'ar',
      supportedLangs: (window.SAMX_i18n && window.SAMX_i18n.SUPPORTED_LANGS) || ['ar', 'en'],

      // ⭐ v23.36: وضع ملء الشاشة (Fullscreen)
      isFullscreen: false,

      // ============ المستخدمين ============
      currentUser: null,
      authToken: '',
      authTokenExpiresAt: 0,
      users: [],
      loginForm: { username: '', password: '' },
      loginError: '',
      loggingIn: false,
      rememberMe: false,
      showLoginPassword: false,
      showLockPassword: false,

      // ⭐ v25.3.0: الدخول السريع بالبصمة أو الوجه (WebAuthn / Biometrics Passkey)
      biometricsSupported: false,
      biometricBinding: null,
      isBiometricLoading: false,
      isBiometricActive: false,
      biometricHint: '',

      // ============ التنقل ============
      currentView: 'welcome',
      previousView: 'welcome',
      sidebarCollapsed: (typeof localStorage !== 'undefined' && localStorage.getItem('samx_sidebar_collapsed') === '1'),
      mobileHeroDetailsOpen: false,

      // ============ البيانات ============
      branches: [],
      staff: [],
      daily: {},
      monthlyTargets: {},
      monthlyHeroesTargets: {},
      monthlyChampionsTargets: {},
      attendance: {},

      // ============ الفلاتر ============
         selectedDate: localDateStr(),
      selectedBranchId: '',
      monthlyMonth: localMonthStr(),
      monthlyBranchId: '',
      expandedMonthlyDays: {},
      yoyYear: new Date().getFullYear(),
      yoySelectedYears: [new Date().getFullYear(), new Date().getFullYear() - 1],
      yoyBaseYear: new Date().getFullYear() - 1,
      yoyViewMode: 'monthly', // 'monthly' | 'quarterly'
      yoyBranchId: '',
      yoyManualTotals: {},
      yoyNotes: {},
      yoyAnalyticsExpanded: true,
      yoyWhatIfPct: 0,
      yoyEditingCell: { year: null, monthNum: null },
      yoyEditingValue: '',
      yoyEditOriginalValue: 0,
      _yoyEditFinished: false,
      showYoYAdjustModal: false,
      yoyAdjustYear: new Date().getFullYear() - 1,
      yoyAdjustDraft: {},
      showYoYNoteModal: false,
      yoyNoteMonthNum: 1,
      yoyNoteYear: new Date().getFullYear(),
      yoyNoteDraft: '',
      showYoYReportModal: false,
      isPrintingYoYReport: false,
      analyticsBranchId: '',
      analyticsRange: 7,

      // ⭐ v25.3.15 / v25.3.16 / v25.3.17: تبويبات لوحة المتابعة + درج التنبيهات + فلتر الموظفين + الشريط العائم
      dashboardTab: 'daily',
      alertsDrawerOpen: false,
      alertsDrawerFilter: 'all',
      staffSalesFilter: 'all', // 'all' | 'achieved' | 'remaining' — بصري فقط ولا يؤثر على الإجماليات
      showPerStaffTargets: false, // ⭐ v25.4.14: طي/إظهار جدول التارجت الفردي داخل بطاقة التارجت السفلية
      previewServerReachable: null, // null | true | false — فحص اتصال فعلي عبر /api/health
      _shareCapabilitiesVersion: 0,
      mobileKeyboardVisible: false,
      _dockInputFocused: false,
      previewLoading: false,

      // ⭐ v25.0.0 / v25.3.18: مركز الذكاء الإحصائي والأهداف الذكية
      smartInsightsTab: 'forecast',
      staffMatrixCategory: 'all',
      insightsSubTab: 'diagnostics', // 'diagnostics' | 'forecast' | 'team'
      insightsPeriodPreset: 'mtd',   // 'mtd' | 'last7' | 'last14' | 'lastMonth' | 'custom'
      insightsCustomStart: '',
      insightsCustomEnd: '',
      whatIfAdjustments: {
        invoicesDeltaPct: 0,
        uptDelta: 0,
        aurDelta: 0,
      },
      // ⭐ v25.4.11: محاكي نهاية الشهر السريع + حالة نسخ الخلاصة التنفيذية
      monthEndSim: {
        atvDelta: 0,
        uptDelta: 0,
        extraInvoicesPerDay: 0,
      },
      execBriefCopied: false,
      _execBriefCopyTimer: null,
      // ⭐ v25.3.19: تقرير أداء المعرض الشامل (Comprehensive Branch Performance Report)
      reportBranchId: '',
      reportPreset: 'mtd', // 'last7' | 'thisWeek' | 'mtd' | 'lastMonth' | 'custom'
      reportStartDate: '',
      reportEndDate: '',
      reportShowGrowth: true,
      reportShowStaff: true,
      reportShowStats: true,
      reportStaffSortKey: 'sales', // 'sales' | 'achievement' | 'dailyProd' | 'attendance'
      reportStaffSortDir: 'desc',  // 'desc' | 'asc'
      reportImageGenerating: false,
      isPrintingPeriodReport: false,
      showSmartTargetModal: false,
      smartTargetForm: {
        targetMonth: '',
        baselineMonth: '',
        growthRate: 10,
        totalCompanyTargetInput: '',
        branchProposals: []
      },

      // ⭐ v25.5.0: مركز المساعدة والدليل التشغيلي الحي التفاعلي
      showHelpCenter: false,
      helpCenterTab: 'routine',
      helpCenterSearch: '',
      helpExpandedIds: [],
      helpHighlightId: '',
      helpHealthStatus: 'idle', // 'idle' | 'checking' | 'online' | 'offline' | 'error'
      helpHealthCheckedAt: '',
      helpHealthLatencyMs: null,
      helpRefreshingCache: false,
      lastReadHelpVersion: (typeof localStorage !== 'undefined' && localStorage.getItem('samx_last_read_help_version')) || '',

      // ============ Drawer ============
      drawerOpen: false,
      distMonth: localMonthStr(),
      distBranchId: '',
      distDays: [],

      // ============ Branch Form ============
      branchForm: { name: '', code: '' },
      editingBranch: null,
      branchError: '',
      searchBranch: '',

      // ============ Staff Form ============
      staffForm: { name: '', code: '', branchId: '', jobTitle: '' },
      editingStaff: null,
      staffError: '',
      searchStaff: '',
      staffBranchFilter: '',

      // ============ User Form ============
      userForm: {
        fullName: '', username: '', password: '', role: 'manager',
        branchId: '', permissions: { ...DEFAULT_PERMISSIONS },
      },
      editingUser: null,
      userError: '',
      searchUsers: '',
      usersRoleFilter: '',

      // ============ UI ============
      darkMode: false,
      showBackupModal: false,
      showImportModal: false,
      importPreview: [],
      importMeta: null,
      showBulkImportModal: false,
      bulkPreview: {
        loaded: false, newBranches: [], existingBranches: [],
        newStaff: [], duplicateStaff: [], branchNameConflicts: [],
      },
      showActivityLog: false,
      activityLog: [],
      activityLogFilter: 'all', // all | financial | targets | closes | users | security | system
      activityLogSearch: '',
      closeDayNote: '',
      closedDays: (typeof localStorage !== 'undefined' && JSON.parse(localStorage.getItem('samx_closed_days') || '{}')) || {},
      showReopenDayModal: false,
      reopenDayReason: '',
      reopenDayError: '',
      notifications: [],
      showNotificationsPanel: false,
      showUserMenu: false,   // ⭐ v23.11.2: قائمة المستخدم في الهيدر
      showMoreMenu: false,   // ⭐ قائمة المزيد على الجوال والتابلت
      toast: '',
      toastType: '',
      _toastTimer: null,
      lastSaveTime: '',
      liveUpdateTime: '',
      kpiFlashClass: { branchSales: '', basePct: '', heroesPct: '', championsPct: '' },
      onlineStatus: navigator.onLine,
      showInstallBanner: false,
      isAppInstalled: false, // ⭐ v23.24: حالة تثبيت التطبيق المستقل
      showUpdateToast: false,
      deferredPrompt: null,
      newWorker: null,
      staffPage: 1,
      isLocked: false,
      lockPassword: '',
      lockError: '',
      _lockTimer: null,

      // ⭐ v25.4.18: مرتجع فروع أخرى + الاستيراد الذكي من صورة الكاشير (POS OCR)
      showExternalReturnRow: false,
      posOcrModalOpen: false,
      posOcrStep: 'crop', // 'crop' | 'review'
      posOcrImageDataUrl: '',
      posOcrImageNaturalW: 0,
      posOcrImageNaturalH: 0,
      posOcrCrop: { x: 0.04, y: 0.06, w: 0.92, h: 0.72 },
      _posOcrDrag: null,
      posOcrLoading: false,
      posOcrError: '',
      posOcrErrorType: 'warning',
      posOcrResult: null,
      posOcrRows: [],
      posOcrDiffHandled: false,
      posOcrQueuedExternalDiff: 0,
      posOcrDiffStaffId: '',
      posOcrDiffAssignSummary: '',

      // Charts
      staffChartInstance: null,
      trendChartInstance: null,
      monthlyChartInstance: null,
      yoyChartInstance: null,

      _dataLoaded: false,   // ⭐ v23.9-SHIELD: لا persist قبل load
      _saveDebounce: null,
      _autoBackupTimer: null,
      _notificationTimer: null,
      _confettiShown: false,
      _championsConfettiShown: false,

      // ============ Settings (v25.4.3 Standalone Tabbed Workspace) ============
      showSettings: false,
      settingsTab: 'branding',
      settingsActiveTab: 'branding',
      settingsTabs: SETTINGS_TABS_CONST,
      settings: {
        fontSize: 15, fontFamily: 'cairo', density: 'normal',
        themeMode: 'light', lightTheme: 'classic',
        primaryColor: 'gold', customPrimaryHex: '#d4a84b', staffPerPage: 20,
        autoDistribute: true,   // ⭐ v23.9-FIX
        currencyFormat: 'symbol', // ⭐ v23.13: 'symbol' (⃁) أو 'text' (ر.س)
        uiScale: 100, // ⭐ v23.15: حجم عرض النوافذ والخطوط (90 | 100 | 115)
        paceTolerance: 3, // ⭐ v25.3.4: هامش التفاوت الافتراضي لتصنيف الوتيرة الشهرية (± نقطة مئوية)
        branchManagerTargetWeight: 60, // ⭐ v25.4.10: وزن تارجت مدير المعرض (%) من حصة البائع
      },

      // ⭐ v19: نظام التخصيص (White-Label)
      branding: {
        companyName: 'SAMX',
        companyDesc: 'إدارة المبيعات',
        copyrightText: '© 2026 SAMX',
        logoDataURL: null,
        labels: {
          branch: 'فرع', branchPlural: 'فروع',
          staff: 'موظف', staffPlural: 'موظفين',
          sales: 'مبيعات', invoice: 'فاتورة', invoicePlural: 'فواتير',
          piece: 'قطعة', piecePlural: 'قطع',
          target: 'تارجت', manager: 'مدير',
        },
        sectorTemplate: 'general',
      },
      brandingForm: { companyName: '', companyDesc: '', copyrightText: '' },
      _brandingSaveDebounce: null,

      colorPalette: COLOR_PALETTE_CONST,
      themePresets: THEME_PRESETS_CONST,
      _autoThemeCheck: null,

      jobTitles: JOB_TITLES,
      permissionList: PERMISSION_LIST,

      showCompareModal: false,
      showSearchModal: false,
      searchQuery: '',
      searchResults: [],
      searchSelectedIndex: 0,
      morningAlert: '',
      lastMorningAlertDate: '',
      staffPhotos: {},
      // ⭐ v23.9-CHART#1: نوع المخطط + Plugins مخصصة
     staffChartKey: 0,
      ptr: {
        visible: false,
        refreshing: false,
        pullDistance: 0,
        text: 'اسحب للتحديث',
        startY: 0,
        active: false,
      },
      staffChartType: (() => {
        try { return localStorage.getItem('samx_staff_chart_type') || 'bar'; } catch(e) { return 'bar'; }
      })(),
      _resizeListenerAttached: false,   // ⭐ v23.12-FIX: منع تراكم listeners

      // ⭐ v23.2: خيارات مشاركة بطاقة اليوم
      shareOptions: {
        showNames: true,
        showAbsolute: true,
        showInvoices: true,
        showPieces: true,
        showUPT: true,
        showATV: true,
        showMonthlyProgress: true, // ⭐ v23.15: نسبة وصول الفرع مع التارجت الشهري
        sortBy: 'best',
        mode: 'full',
      },
      showShareModal: false,
      showInlineSummaryCard: false,
      shareGenerating: false,
      sharePrewarming: false,
      _cachedShareBlob: null,
      _cachedShareDataUrl: null,
      _cachedShareJpegBlob: null,
      _cachedShareJpegDataUrl: '',
      _cachedShareFile: null,
      _cachedShareJpegFile: null,
      _cachedShareKey: '',
      _sharePrewarmPromise: null,
      _sharePrewarmSeq: 0,
      _sharePrewarmDebounce: null,
      _previewObjectUrl: '',
      // ⭐ v23.11.8 / v25.3.13: Modal معاينة الصورة (JPEG Data URL أصلي للهواتف وهواوي)
      showImagePreview: false,
      previewImageUrl: '',
      previewImageBlob: null,
      previewImageJpegBlob: null,
      previewImageJpegDataUrl: '',
      previewImageFilename: '',
      previewImageSource: 'daily', // 'daily' | 'periodReport'
 
      // ⭐ v23.7: Seed Versioning
      seedUpdateAvailable: false,
      seedNewVersion: '',
      seedNewMonth: '',
      // ⭐ v23.6.6: preload fonts (يبقى — يسرّع النقرة الثانية)
      _fontsPreloaded: false,
      // ⭐ v20: Setup Wizard
      setupWizard: { active: false, step: 0, isFirstRun: true },
      setupWizardForm: {
        companyName: '', companyDesc: '', logoDataURL: null,
        sector: 'general', branchCode: 'BR-001', branchName: '',
      },

      // ⭐ v23.18 / v25.4.8: Cloudflare D1 Cloud Sync + Persistent Pending Retry Queue + Cloud Re-Auth
      cloudSyncStatus: 'idle', // 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'unconfigured' | 'pending' | 'reauth'
      lastCloudSyncTime: '',
      cloudSyncError: '',
      pendingSyncKeys: [],
      _cloudSyncDebounce: null,
      _syncRetryTimer: null,
      _syncPushPromise: null,
      _lastSyncErrToastAt: 0,
      _isLoggingOut: false,
      _skipAutoBiometricOnce: false,
      _cloudPulledOnce: false, // ⭐ v23.23: حماية السحابة من الـ push قبل الـ pull
      showCloudReauthModal: false,
      cloudReauthPassword: '',
      cloudReauthError: '',
      cloudReauthLoading: false,
      cloudReauthRememberMe: true,
      showCloudReauthPassword: false,
      loginSyncMsg: '',
      loginSyncMsgType: 'info',
      isUpdatingApp: false,
      // ⭐ v25.3.12: نافذة التنبيه الداخلية للرسائل الطويلة ومتعددة الأسطر
      showAppAlertModal: false,
      appAlertTitle: '',
      appAlertMessage: '',
      // ⭐ v25.4.2: Phase 3 — اللوح الجانبي/السفلي الموحّد + محرر مبيعات الموظف السريع + نافذة التأكيد المتمركزة
      showStaffQuickEdit: false,
      staffQuickEdit: {
        staffId: '',
        staffName: '',
        jobTitle: '',
        attendanceStatus: 'present', // 'present' | 'rest' | 'leave'
        offDayReturn: false,
        sales: '',
        atv: '',
        upt: '',
        target: 0,
        heroesTarget: 0,
        championsTarget: 0,
        initialPresent: true,
      },
      staffOffReasons: {},
      showBranchSheet: false,
      showStaffSheet: false,
      showUserSheet: false,
      isSheetSaving: false,
      confirmModal: {
        open: false,
        title: '',
        message: '',
        tone: 'warning', // 'danger' | 'warning' | 'info'
        confirmText: '',
        cancelText: '',
        busy: false,
      },
    };
  },

  computed: {
    // ⭐ v23.13: رمز العملة المتوافق (الرمز الرسمي الجديد ⃁ أو النص ر.س / SAR)
    currencySymbol() {
      if (this.settings && this.settings.currencyFormat === 'text') {
        return this.currentLang === 'ar' ? 'ر.س' : 'SAR';
      }
      return '\u20C1';
    },

    // ⭐ v23.24: كشف دقيق لوضع التشغيل المستقل (PWA Standalone Mode)
    isStandalone() {
      if (typeof window === 'undefined') return false;
      return window.matchMedia('(display-mode: standalone)').matches ||
             window.navigator.standalone === true ||
             (typeof document !== 'undefined' && document.referrer && document.referrer.includes('android-app://'));
    },

    // ⭐ v25.3.13 / v25.3.17: مؤشر تشخيصي خفيف للجوال وقدرة مشاركة الملفات + حالة الشريط العائم
    isMobileDevice() {
      // eslint-disable-next-line no-unused-expressions
      this._shareCapabilitiesVersion;
      return this._isMobileDevice();
    },

    canShareFiles() {
      // eslint-disable-next-line no-unused-expressions
      this._shareCapabilitiesVersion;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          if (typeof navigator.canShare === 'function') {
            const probe = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'probe.jpg', { type: 'image/jpeg' });
            return Boolean(navigator.canShare({ files: [probe] }));
          }
          return true;
        }
      } catch (e) {
        return false;
      }
      return false;
    },

    isAnyModalOrDrawerOpen() {
      return Boolean(
        this.alertsDrawerOpen ||
        this.showImagePreview ||
        this.showShareModal ||
        this.showSettings ||
        this.showHelpCenter ||
        this.showAppAlertModal ||
        this.showReopenDayModal ||
        this.showBackupModal ||
        this.showImportModal ||
        this.showBulkImportModal ||
        this.showSmartTargetModal ||
        this.showActivityLog ||
        this.showCompareModal ||
        this.showSearchModal ||
        this.showMoreMenu ||
        this.showNotificationsPanel ||
        this.drawerOpen ||
        this.showStaffQuickEdit ||
        this.showBranchSheet ||
        this.showStaffSheet ||
        this.showUserSheet ||
        (this.confirmModal && this.confirmModal.open) ||
        this.isLocked ||
        (this.setupWizard && this.setupWizard.active)
      );
    },

    // ⭐ v25.4.2: شريط الأثر الحي المدمج داخل لوح تعديل مبيعات الموظف (قراءة لحظية دون أي تعديل على معادلات stats-engine)
    staffQuickEditImpact() {
      const f = this.staffQuickEdit || {};
      const isOffReturn = f.attendanceStatus !== 'present' && Boolean(f.offDayReturn);
      const rawSales = Number(f.sales) || 0;
      const salesNum = isOffReturn ? -Math.abs(rawSales) : Math.max(0, rawSales);
      const targetNum = f.attendanceStatus === 'present' ? Math.max(0, Number(f.target) || 0) : 0;
      const pct = targetNum > 0 ? (salesNum / targetNum) * 100 : 0;
      const diff = salesNum - targetNum;
      const isAchieved = targetNum > 0 && salesNum >= targetNum;
      const tone = isOffReturn ? 'low' : (targetNum <= 0 ? 'neutral' : (pct >= 100 ? 'good' : pct >= 70 ? 'warn' : 'low'));
      const derived = (!isOffReturn && f.attendanceStatus === 'present')
        ? computeStaffDerivedCounts(salesNum, f.atv, f.upt)
        : { invoices: 0, pieces: 0, hasDerived: false };
      return {
        salesNum,
        target: targetNum,
        targetNum,
        pct,
        diff,
        remaining: Math.max(0, targetNum - salesNum),
        surplus: Math.max(0, salesNum - targetNum),
        isAchieved,
        isOffReturn,
        derivedInvoices: derived.invoices,
        derivedPieces: derived.pieces,
        tone,
      };
    },

    floatingDockVisible() {
      return Boolean(
        this.currentUser &&
        this.currentView === 'dashboard' &&
        this.dashboardTab === 'daily' &&
        this.selectedBranch &&
        !this.isAnyModalOrDrawerOpen &&
        !this.mobileKeyboardVisible &&
        !this._dockInputFocused
      );
    },

    // ⭐ v25.4.1: صلاحيات وهندسة الغلاف التكيّفي (Adaptive App Shell)
    canViewExecutive() {
      if (!this.currentUser) return false;
      return Boolean(this.isManagement || (Array.isArray(this.allowedBranches) && this.allowedBranches.length > 1));
    },

    canAccessAdminGroup() {
      if (!this.currentUser) return false;
      return Boolean(this.canManageBranches || this.canManageStaff || this.isManagement || this.currentUser.role === 'admin');
    },

    activeShellSection() {
      if (this.currentView === 'settings' || this.showSettings) return 'settings';
      if (this.currentView === 'dashboard') {
        if (this.dashboardTab === 'executive') return 'executive';
        if (this.dashboardTab === 'insights') return 'insights';
        return 'daily';
      }
      if (this.currentView === 'periodReport') return 'periodReport';
      if (this.currentView === 'monthly') return 'monthly';
      if (this.currentView === 'leaderboard') return 'leaderboard';
      if (this.currentView === 'yoy') return 'yoy';
      if (this.currentView === 'admin') return 'admin';
      if (['branches', 'staff', 'users'].includes(this.currentView)) return 'branchesStaff';
      return this.currentView || 'welcome';
    },

    // ⭐ v25.4.1: مؤشرات حية مخزّنة مؤقتاً (Vue-cached computed) لشبكة البطاقات الحية (Live Bento Hub)
    bentoLiveStats() {
      const intel = this.statisticalIntelligence;
      const health = intel && intel.health ? intel.health : null;
      const hasHealthData = Boolean(health && health.hasData);
      const healthScore = hasHealthData ? Math.round(Number(health.score) || 0) : 0;
      const healthGrade = hasHealthData && health.grade ? health.grade : 'watch';
      const healthGradeLabel = hasHealthData
        ? this.t('sic.health.grade.' + healthGrade)
        : this.t('sic.health.noData');
      const recsCount = Array.isArray(intel && intel.recommendations) ? intel.recommendations.length : 0;

      const mtdSales = (intel && intel.summary && Number(intel.summary.sales) > 0)
        ? Math.round(Number(intel.summary.sales))
        : Math.round(Number(this.branchMtdSalesTotal) || Number(this.monthlySummary?.totalSales) || 0);

      const monthlyPct = Number(this.monthlySummary?.basePct) || 0;
      const monthlySales = Math.round(Number(this.monthlySummary?.totalSales) || 0);
      const monthlyTarget = Math.round(Number(this.monthlyBaseTarget) || 0);

      const execKpis = this.executiveKpis || {};
      const execTotal = Number(execKpis.branchesCount) || (this.allowedBranches || []).length;
      const execRecorded = Number(execKpis.recordedBranchesCount) || 0;
      const execLate = Number(this.branchesLate) || 0;

      return {
        todaySales: Math.round(Number(this.branchSales) || 0),
        todayPct: Number(this.basePct) || 0,
        presentCount: Number(this.presentCount) || 0,
        totalStaff: Array.isArray(this.branchStaff) ? this.branchStaff.length : 0,
        invoices: Number(this.branchInvoices) || 0,
        mtdSales,
        healthScore,
        healthGrade,
        healthGradeLabel,
        hasHealthData,
        recsCount,
        monthlyPct,
        monthlySales,
        monthlyTarget,
        execTotal,
        execRecorded,
        execLate,
        execOverallPct: Number(execKpis.overallPct) || 0,
      };
    },

    // ⭐ v25.4.1: إزاحة حلقة التقدم الدائرية للتشغيل الميداني المضغوط على الجوال (r=30, C≈188.5)
    mobileHeroRingDashOffset() {
      const C = 188.4956;
      const clamped = Math.max(0, Math.min(Number(this.basePct) || 0, 100));
      return Number((C * (1 - clamped / 100)).toFixed(2));
    },

    previewDeviceDiagText() {
      const mode = this._isStandalonePWA() ? 'PWA' : 'Web';
      const shareSupported = this.canShareFiles;
      const isOnlineEffective = this.previewServerReachable !== null
        ? Boolean(this.previewServerReachable)
        : Boolean(this.onlineStatus);
      const net = isOnlineEffective ? 'Online' : 'Offline';
      return `Mode: ${mode} | ShareFiles: ${shareSupported ? '✓' : '✗'} | ${net}`;
    },

    todayStr() { return localDateStr(); },
    maxDate() { return this.todayStr; },

    // ⭐ v23.3: i18n helpers
    langDir() {
      return this.currentLang === 'ar' ? 'rtl' : 'ltr';
    },
        isRTL() {
      return this.currentLang === 'ar';
    },
    i18nKeyCount() {
      if (!window.SAMX_i18n || typeof window.SAMX_i18n.stats !== 'function') return 0;
      const s = window.SAMX_i18n.stats();
      return (s.keys && s.keys[this.currentLang]) || 0;
    },
    // ⭐ v23.4-FIX-نهائي: t كـ computed — يضمن 100% إعادة الرسم عند تغيير اللغة
    // هذا هو الحل المضمون. أي محاولة أخرى (method + void) غير موثوقة.
    t() {
      // سطر واحد يكفي — لكن نصرّح بالمتغير لتوضيح النية
      const _currentLang = this.currentLang; // ← Vue يسجّل هذا كـ dependency
      // نُرجع دالة (closure) — تُستدعى بـ t('key') أو t('key', { params }) أو t('key', fallback, { params })
      return (key, fallback, params) => {
        // تجاهل المتغير المحلي — موجود فقط لضمان التتبع
        void _currentLang;
        if (fallback && typeof fallback === 'object' && params === undefined) {
          params = fallback;
          fallback = undefined;
        }
        if (!key) return fallback !== undefined ? fallback : '';
        if (window.SAMX_i18n && typeof window.SAMX_i18n.t === 'function') {
          return window.SAMX_i18n.t(key, fallback, params);
        }
        return fallback !== undefined ? fallback : key;
      };
    },
    dayNameOfSelectedDate() {
      const norm = normalizeDateStr(this.selectedDate) || this.selectedDate;
      const d = new Date(norm + 'T12:00:00');
      const dayKeys = ['days.sun','days.mon','days.tue','days.wed','days.thu','days.fri','days.sat'];
      return this.t(dayKeys[d.getDay()]);
    },
    isTodaySelected() { return this.selectedDate === this.todayStr; },
       isYesterdaySelected() {
      const y = new Date(); y.setDate(y.getDate() - 1);
      return this.selectedDate === localDateStr(y);
    },
    // ⭐ v23-FIX: خصائص قابلة للكتابة مرتبطة بـ dayData
    branchBaseTarget: {
      get() { return Math.round(Number(this.dayData?.baseTarget) || 0); },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.baseTarget = Math.round(Number(val) || 0);
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.autoDistributeCurrentDay();
        this.schedulePersist();
      }
    },
    branchHeroesTarget: {
      get() { return Math.round(Number(this.dayData?.heroesTarget) || 0); },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.heroesTarget = Math.round(Number(val) || 0);
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.autoDistributeCurrentDay();
        this.schedulePersist();
      }
    },
    branchChampionsTarget: {
      get() { return Math.round(Number(this.dayData?.championsTarget) || 0); },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.championsTarget = Math.round(Number(val) || 0);
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.autoDistributeCurrentDay();
        this.schedulePersist();
      }
    },
    branchManualExtra: {
      get() { return Number(this.dayData?.manualExtra) || 0; },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.manualExtra = Number(val) || 0;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
      }
    },
    branchInvoicesInput: {
      get() { return Number(this.dayData?.invoices) || 0; },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.invoices = Number(val) || 0;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
      }
    },
    branchPiecesInput: {
      get() { return Number(this.dayData?.pieces) || 0; },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.pieces = Number(val) || 0;   // ⭐ إصلاح: كانت rec.invoices بالخطأ
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
      }
    },

    // ⭐ v23.50: إجمالي تارجت الشهر المركزي — يقرأ ويحدث في monthlyTargets لتثبيته طوال أيام الشهر
    branchMonthlyTargetInput: {
      get() {
        if (!this.selectedBranchId || !this.selectedDate) return 0;
        const month = this.selectedDate.slice(0, 7);
        const monthlyKey = `${month}|${this.selectedBranchId}`;
        if (this.monthlyTargets && Number(this.monthlyTargets[monthlyKey]) > 0) {
          return Math.round(Number(this.monthlyTargets[monthlyKey])) || 0;
        }
        if (this.dayData && Number(this.dayData.monthlyTarget) > 0) {
          return Math.round(Number(this.dayData.monthlyTarget)) || 0;
        }
        return Math.round(Number(this.branchMonthlyTargetTotal) || 0);
      },
      set(val) {
        if (!this.selectedBranchId || !this.selectedDate) return;
        const cleanNum = typeof val === 'string' ? val.replace(/[^\d]/g, '') : val;
        const numVal = Math.round(Number(cleanNum)) || 0;
        const month = this.selectedDate.slice(0, 7);
        const monthlyKey = `${month}|${String(this.selectedBranchId).trim()}`;
        if (!this.monthlyTargets) this.monthlyTargets = {};
        this.monthlyTargets[monthlyKey] = numVal;

        // مزامنة سجل اليوم أيضاً
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const dayKey = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(dayKey);
        if (rec) {
          rec.monthlyTarget = numVal;
          rec.updatedAt = Date.now();
          this.markSyncPending(dayKey);
        }

        this.schedulePersist();
      }
    },

    // ⭐ v23.15: إجمالي مبيعات الشهر حتى اليوم (MTD Sales) المدخلة يدوياً أو المحسوبة تراكمياً
    branchMtdSalesInput: {
      get() {
        if (this.dayData && this.dayData.mtdSales !== undefined && this.dayData.mtdSales !== null && Number(this.dayData.mtdSales) > 0) {
          return Math.round(Number(this.dayData.mtdSales)) || 0;
        }
        return Math.round(Number(this.branchMtdSalesCalculated) || 0);
      },
      set(val) {
        if (!this.selectedBranchId) return;
        const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
        const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        const cleanNum = typeof val === 'string' ? val.replace(/[^\d]/g, '') : val;
        rec.mtdSales = Math.round(Number(cleanNum)) || 0;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
      }
    },

    // حساب التارجت الشهري الإجمالي للفرع
    branchMonthlyTargetTotal() {
      const bId = this.selectedBranchId || this.monthlyBranchId;
      if (!bId) return 0;
      const month = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                    (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                    localMonthStr();
      const monthlyKey = `${month}|${bId}`;
      // 1. التارجت الشهري المركزي للفرع
      if (this.monthlyTargets && Number(this.monthlyTargets[monthlyKey]) > 0) {
        return Math.round(Number(this.monthlyTargets[monthlyKey]));
      }
      if (this.monthlyTargets) {
        for (const [k, v] of Object.entries(this.monthlyTargets)) {
          const parts = k.split('|');
          if (parts[0] === month && String(parts[1]).trim() === String(bId).trim() && Number(v) > 0) {
            return Math.round(Number(v));
          }
        }
      }
      // 2. إذا أدخل المستخدم قيمة مخصصة في سجل اليوم
      if (this.dayData && Number(this.dayData.monthlyTarget) > 0) {
        return Math.round(Number(this.dayData.monthlyTarget));
      }
      // 3. أو حساب مجموع تارجت أيام الشهر المسجلة للفرع (بدمج الأيام الفريدة دون تكرار المفاتيح)
      let sumDays = 0;
      if (this.daily) {
        const byDate = {};
        for (const [k, d] of Object.entries(this.daily)) {
          if (!d) continue;
          const parsed = parseDailyKey(k);
          if (!parsed) continue;
          const kMonth = extractYearMonth(parsed.normDate);
          if (kMonth === month && parsed.branchId === String(bId).trim()) {
            const prev = byDate[parsed.normDate];
            byDate[parsed.normDate] = prev ? _mergeTwoDailyRecords(prev, d) : d;
          }
        }
        const seenDates = new Set();
        for (const [dateStr, d] of Object.entries(byDate)) {
          if (seenDates.has(dateStr)) continue;
          seenDates.add(dateStr);
          sumDays += Number(d.baseTarget) || 0;
        }
      }
      if (sumDays > 0) return Math.round(sumDays);
      return Math.round((Number(this.dayData.baseTarget) || 0) * 30);
    },

    // حساب المبيعات التراكمية من بداية الشهر حتى اليوم المختار
    branchMtdSalesCalculated() {
      const bId = this.selectedBranchId || this.monthlyBranchId;
      if (!bId || !this.selectedDate) return 0;
      const month = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                    (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                    localMonthStr();
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const byDate = {};
      if (this.daily) {
        for (const [k, d] of Object.entries(this.daily)) {
          if (!d) continue;
          const parsed = parseDailyKey(k);
          if (!parsed) continue;
          const kMonth = extractYearMonth(parsed.normDate);
          if (kMonth === month && parsed.branchId === String(bId).trim() && parsed.normDate <= normSelectedDate) {
            const prev = byDate[parsed.normDate];
            byDate[parsed.normDate] = prev ? _mergeTwoDailyRecords(prev, d) : d;
          }
        }
      }
      let sum = 0;
      const seenDates = new Set();
      for (const [dateStr, d] of Object.entries(byDate)) {
        if (seenDates.has(dateStr)) continue;
        seenDates.add(dateStr);
        if (dateStr === normSelectedDate && typeof this.branchSales === 'number') {
          sum += Number(this.branchSales) || 0;
        } else {
          sum += this.calcDayRecordSales(d);
        }
      }
      if (!seenDates.has(normSelectedDate) && typeof this.branchSales === 'number' && this.branchSales > 0) {
        seenDates.add(normSelectedDate);
        sum += Number(this.branchSales) || 0;
      }
      return Math.round(sum);
    },

    // إجمالي مبيعات الشهر الفعلي المعتمد للحساب والعرض
    branchMtdSalesTotal() {
      if (this.dayData && Number(this.dayData.mtdSales) > 0) {
        return Math.round(Number(this.dayData.mtdSales));
      }
      return Math.round(this.branchMtdSalesCalculated);
    },

    // نسبة وصول الفرع مع تارجت الشهر
    branchMonthlyAchievementPct() {
      const target = this.branchMonthlyTargetTotal;
      if (!target || target <= 0) return 0;
      return (this.branchMtdSalesTotal / target) * 100;
    },

    // رابط الدعم عبر الواتساب بأمان دون رمي خطأ في القالب
    supportWhatsappUrl() {
      const company = encodeURIComponent(this.activeCompanyName || 'SAMX');
      const msg = encodeURIComponent('مرحباً، أحتاج دعم بخصوص تطبيق ');
      return `https://wa.me/966533642710?text=${msg}${company}`;
    },

    selectedBranch() { return this.branches.find(b => b.id === this.selectedBranchId) || null; },
    branchStaff() { return this.staff.filter(s => s.branchId === this.selectedBranchId); },
    dayKey() {
      if (!this.selectedBranchId || !this.selectedDate) return null;
      const normDate = this.normalizeDateStr(this.selectedDate) || this.selectedDate;
      return `${normDate}|${this.selectedBranchId}`;
    },
    // ⭐ v23.27: جلب سجل اليوم للتاريخ والفرع المختارين مع فحص التارجت المستورد من الإكسل
    dayData() {
      const empty = { baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0, staffData: {}, invoices: 0, pieces: 0 };
      try {
        if (!this.selectedBranchId || !this.selectedDate) return empty;
        const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
        let rec = null;
        if (typeof this.getDayRecord === 'function') {
          rec = this.getDayRecord(normDate, this.selectedBranchId, false);
        } else if (this.daily && typeof this.daily === 'object') {
          rec = this.daily[`${normDate}|${this.selectedBranchId}`] || this.daily[`${this.selectedDate}|${this.selectedBranchId}`] || null;
        }
        return rec || empty;
      } catch (e) {
        console.warn('[dayData error]', e);
        return empty;
      }
    },
    presentCount() { return this.branchStaff.filter(s => this.isPresent(s.id)).length; },

    staffRowsComputed() {
      if (!this.selectedBranch) return [];
      const d = this.dayData || { baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0, staffData: {}, invoices: 0, pieces: 0 };
      const staffData = (d && d.staffData && typeof d.staffData === 'object') ? d.staffData : {};
      const presentStaff = this.branchStaff.filter(s => this.isPresent(s.id));
      const pCount = presentStaff.length;
      const anyExplicitBase = presentStaff.some(ps => Number(staffData[ps.id]?.target) > 0);
      const anyExplicitHeroes = presentStaff.some(ps => Number(staffData[ps.id]?.heroesTarget) > 0);
      const anyExplicitChampions = presentStaff.some(ps => Number(staffData[ps.id]?.championsTarget) > 0);

      const presentIndexMap = new Map();
      presentStaff.forEach((ps, idx) => presentIndexMap.set(ps.id, idx));
      const mgrWeightPct = normalizeManagerTargetWeight(this.settings?.branchManagerTargetWeight);
      const fallbackBaseShares = (!anyExplicitBase && Number(d.baseTarget) > 0 && pCount > 0)
        ? computeWeightedTargetShares(presentStaff, d.baseTarget, mgrWeightPct)
        : null;
      const fallbackHeroesShares = (!anyExplicitHeroes && Number(d.heroesTarget) > 0 && pCount > 0)
        ? computeWeightedTargetShares(presentStaff, d.heroesTarget, mgrWeightPct)
        : null;
      const fallbackChampionsShares = (!anyExplicitChampions && Number(d.championsTarget) > 0 && pCount > 0)
        ? computeWeightedTargetShares(presentStaff, d.championsTarget, mgrWeightPct)
        : null;

      const rows = this.branchStaff.map(s => {
        const sd = staffData[s.id] || { target: 0, heroesTarget: 0, championsTarget: 0, sales: 0 };
        let target = Math.round(Number(sd.target) || 0);
        let heroesTarget = Math.round(Number(sd.heroesTarget) || 0);
        let championsTarget = Math.round(Number(sd.championsTarget) || 0);
        const present = this.isPresent(s.id);
        const pIdx = presentIndexMap.get(s.id);

        // ⭐ ربط فوري موزون حسب الدور فقط إذا لم يوزع بعد أي تارجت فردي على الحاضرين
        if (present && pIdx !== undefined) {
          if (fallbackBaseShares && target === 0) {
            target = fallbackBaseShares[pIdx];
          }
          if (fallbackHeroesShares && heroesTarget === 0) {
            heroesTarget = fallbackHeroesShares[pIdx];
          }
          if (fallbackChampionsShares && championsTarget === 0) {
            championsTarget = fallbackChampionsShares[pIdx];
          }
        }

        const sales = Number(sd.sales) || 0;
        const atv = Math.max(0, Number(sd.atv) || 0);
        const upt = Math.max(0, Number(sd.upt) || 0);
        const isOffDayReturn = !present && (Boolean(sd.offDayReturn) || sales < 0);
        const derived = present
          ? computeStaffDerivedCounts(sales, atv, upt)
          : { invoices: 0, pieces: 0, hasDerived: false };
        const pct = target > 0 ? (sales / target) * 100 : 0;
        const heroesPct = heroesTarget > 0 ? (sales / heroesTarget) * 100 : 0;
        const championsPct = championsTarget > 0 ? (sales / championsTarget) * 100 : 0;
        return {
          id: s.id,
          name: s.name,
          code: s.code,
          jobTitle: s.jobTitle,
          target,
          heroesTarget,
          championsTarget,
          sales,
          atv,
          upt,
          isOffDayReturn,
          derivedInvoices: derived.invoices,
          derivedPieces: derived.pieces,
          hasDerived: derived.hasDerived,
          pct,
          heroesPct,
          championsPct,
          present,
        };
      });
      const valid = rows.filter(r => r.present && r.sales > 0);
      let topId = null;
      if (valid.length) {
        valid.sort((a, b) => (b.pct - a.pct) || (b.sales - a.sales));
        topId = valid[0].id;
      }
      return rows.map(r => ({ ...r, isTop: r.id === topId }));
    },
    branchStaffSorted() {
      return [...this.staffRowsComputed].sort((a, b) => {
        if (a.present !== b.present) return a.present ? -1 : 1;
        return a.name.localeCompare(b.name, 'ar');
      });
    },
    paginatedStaff() {
      const perPage = this.settings.staffPerPage || 20;
      const start = (this.staffPage - 1) * perPage;
      return this.staffRowsComputed.slice(start, start + perPage);
    },
    totalStaffPages() {
      const perPage = this.settings.staffPerPage || 20;
      return Math.max(1, Math.ceil(this.staffRowsComputed.length / perPage));
    },
    // ⭐ v25.3.16: فلتر بصري غير مدمّر لقائمة الموظفين (لا يؤثر إطلاقاً على الحسابات أو صف الإجماليات)
    staffFilterCounts() {
      const rows = this.staffRowsComputed || [];
      let achieved = 0;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.present && r.target > 0 && r.pct >= 100) achieved++;
      }
      return {
        all: rows.length,
        achieved,
        remaining: Math.max(0, rows.length - achieved),
      };
    },
    filteredStaffRows() {
      const rows = this.staffRowsComputed || [];
      const mode = this.staffSalesFilter || 'all';
      if (mode === 'achieved') {
        return rows.filter(r => r.present && r.target > 0 && r.pct >= 100);
      }
      if (mode === 'remaining') {
        return rows.filter(r => !(r.present && r.target > 0 && r.pct >= 100));
      }
      return rows;
    },
    filteredBranchStaffSorted() {
      const rows = this.branchStaffSorted || [];
      const mode = this.staffSalesFilter || 'all';
      if (mode === 'achieved') {
        return rows.filter(r => r.present && r.target > 0 && r.pct >= 100);
      }
      if (mode === 'remaining') {
        return rows.filter(r => !(r.present && r.target > 0 && r.pct >= 100));
      }
      return rows;
    },
    filteredPaginatedStaff() {
      const perPage = this.settings.staffPerPage || 20;
      const start = (this.staffPage - 1) * perPage;
      return this.filteredStaffRows.slice(start, start + perPage);
    },
    filteredTotalStaffPages() {
      const perPage = this.settings.staffPerPage || 20;
      return Math.max(1, Math.ceil(this.filteredStaffRows.length / perPage));
    },
    staffSalesTotal() {
      const currentRowsTotal = this.staffRowsComputed.reduce((sum, r) => sum + (Number(r.sales) || 0), 0);
      const sdMap = this.dayData?.staffData;
      if (!sdMap || typeof sdMap !== 'object') return currentRowsTotal;
      const knownIds = new Set(this.staffRowsComputed.map(r => String(r.id)));
      let extraStaffSales = 0;
      for (const [sId, sd] of Object.entries(sdMap)) {
        if (!knownIds.has(String(sId))) {
          extraStaffSales += Number(sd?.sales) || 0;
        }
      }
      return currentRowsTotal + extraStaffSales;
    },
    staffTargetTotal() { return this.staffRowsComputed.filter(r => r.present).reduce((sum, r) => sum + r.target, 0); },
    staffHeroesTargetTotal() { return this.staffRowsComputed.filter(r => r.present).reduce((sum, r) => sum + r.heroesTarget, 0); },
    staffChampionsTargetTotal() { return this.staffRowsComputed.filter(r => r.present).reduce((sum, r) => sum + r.championsTarget, 0); },
    branchExternalReturn() {
      const val = Number(this.dayData?.externalReturn) || 0;
      return val < 0 ? val : 0;
    },
    branchExternalReturnNote() {
      return String(this.dayData?.externalReturnNote || '').trim();
    },
    branchSales() {
      return this.staffSalesTotal + (Number(this.dayData?.manualExtra) || 0) + this.branchExternalReturn;
    },
    basePct() {
      const t = Number(this.dayData?.baseTarget) || 0;
      return t > 0 ? (this.branchSales / t) * 100 : 0;
    },
    heroesPct() {
      const t = Number(this.dayData?.heroesTarget) || 0;
      return t > 0 ? (this.branchSales / t) * 100 : 0;
    },
    championsPct() {
      const t = Number(this.dayData?.championsTarget) || 0;
      return t > 0 ? (this.branchSales / t) * 100 : 0;
    },
    // ⭐ v25.3.16: شارة الحالة المدمجة لبطاقة البطل الموحدة (تعتمد مباشرة على القيم المحسوبة القائمة)
    heroStatusPill() {
      const d = this.dayData || {};
      const sales = Number(this.branchSales) || 0;
      const baseTarget = Math.round(Number(d.baseTarget) || 0);
      const heroesTarget = Math.round(Number(d.heroesTarget) || 0);
      const championsTarget = Math.round(Number(d.championsTarget) || 0);
      if (baseTarget <= 0) {
        return { tone: 'neutral', text: this.t('heroKpi.status.noTarget') };
      }
      if (sales <= 0) {
        return { tone: 'neutral', text: this.t('heroKpi.status.noSales') };
      }
      const diffOverBase = Math.max(0, Math.round(sales - baseTarget));
      if (championsTarget > 0 && this.championsPct >= 100) {
        return {
          tone: 'champions',
          text: this.t('heroKpi.status.championsReached', '', { diff: this.formatSAR(diffOverBase) }),
        };
      }
      if (heroesTarget > 0 && this.heroesPct >= 100) {
        return {
          tone: 'success',
          text: this.t('heroKpi.status.challengeReached', '', { diff: this.formatSAR(diffOverBase) }),
        };
      }
      if (this.basePct >= 100) {
        return {
          tone: 'success',
          text: this.t('heroKpi.status.baseReached', '', { diff: this.formatSAR(diffOverBase) }),
        };
      }
      const remaining = Math.max(0, Math.round(baseTarget - sales));
      return {
        tone: this.basePct >= 70 ? 'warning' : 'danger',
        text: this.t('heroKpi.status.remaining', '', { diff: this.formatSAR(remaining) }),
      };
    },
    // ⭐ v23.10: Pull-to-Refresh style
    ptrIndicatorStyle() {
      // -80 = hidden, 0 = fully visible
      const y = this.ptr.refreshing ? 0 : Math.max(-80, Math.min(this.ptr.pullDistance, 80) - 80);
      return { transform: 'translate(-50%, ' + y + 'px)' };
    },

    // ⭐ v23.9-FIX#3: هل توجد بيانات كافية لرسم الشارت؟
    hasChartData() {
      // ⭐ v23.9-FIX#5: اعرض الشارت إذا فيه موظفون حاضرون (حتى بدون مبيعات)
      const present = this.staffRowsComputed.filter(s => s.present);
      return present.length > 0;
    },
    // ⭐ v25.3.16: الحالة الصفرية الذكية لرسم توزيع مبيعات الموظفين (إجمالي مبيعات الموظفين > 0)
    hasStaffChartData() {
      const present = (this.staffRowsComputed || []).filter(s => s.present);
      if (present.length === 0) return false;
      return Number(this.staffSalesTotal) > 0;
    },

    topSeller() {
      const r = this.staffRowsComputed.find(x => x.isTop);
      return r ? { name: r.name, sales: r.sales, pct: r.pct } : null;
    },
    // ⭐ v23.2 / v25.4.15: قائمة الموظفين مرتّبة حسب خيار المشاركة + إظهار مرتجع يوم الراحة بوضوح
    summaryStaffSorted() {
      const present = this.staffRowsComputed.filter(s => s.present);
      const offDayReturns = this.staffRowsComputed.filter(s => !s.present && s.isOffDayReturn && Number(s.sales) < 0);
      const sortBy = this.shareOptions.sortBy;
      let sortedPresent;
      if (sortBy === 'alphabetical') {
        sortedPresent = [...present].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
      } else if (sortBy === 'attendance') {
        // ترتيب الحضور (نفس ترتيب الإدخال الأصلي)
        sortedPresent = [...present];
      } else {
        // 'best' — الأعلى نسبة تحقيق لتارجته الفردي أولاً، ثم الأعلى مبيعاً
        sortedPresent = [...present].sort((a, b) => (b.pct - a.pct) || (b.sales - a.sales));
      }
      return offDayReturns.length > 0 ? [...sortedPresent, ...offDayReturns] : sortedPresent;
    },

    // ⭐ v25.4.15: أعلى جودة بيع اليوم (يُمنح فقط عند توفر ATV وUPT لأكثر من موظف حاضر)
    summaryTopQualityStaffId() {
      const eligible = (this.staffRowsComputed || []).filter(
        s => s.present && Number(s.sales) > 0 && Number(s.atv) > 0 && Number(s.upt) > 0
      );
      if (eligible.length < 2) return null;
      const maxAtv = eligible.reduce((mx, s) => Math.max(mx, Number(s.atv) || 0), 0);
      const maxUpt = eligible.reduce((mx, s) => Math.max(mx, Number(s.upt) || 0), 0);
      if (maxAtv <= 0 || maxUpt <= 0) return null;
      let best = null;
      let bestScore = -1;
      for (const s of eligible) {
        const score = 0.5 * (Number(s.atv) / maxAtv) + 0.5 * (Number(s.upt) / maxUpt);
        const isBetter = score > bestScore + 1e-9
          || (Math.abs(score - bestScore) <= 1e-9 && best && (
            Number(s.upt) > Number(best.upt)
            || (Number(s.upt) === Number(best.upt) && Number(s.atv) > Number(best.atv))
            || (Number(s.upt) === Number(best.upt) && Number(s.atv) === Number(best.atv) && Number(s.sales) > Number(best.sales))
          ));
        if (!best || isBetter) {
          best = s;
          bestScore = score;
        }
      }
      return best ? best.id : null;
    },

    // ⭐ v25.4.16: بطل اليوم (صاحب أعلى مبيعات فعلية موجبة بين الحاضرين)
    summaryTopSalesStaffId() {
      const eligible = (this.staffRowsComputed || []).filter(
        s => s.present && !s.isOffDayReturn && Number(s.sales) > 0
      );
      if (!eligible.length) return null;
      const sorted = [...eligible].sort((a, b) => (Number(b.sales) - Number(a.sales)) || (Number(b.pct) - Number(a.pct)));
      return sorted[0].id;
    },

    dailyDerivedTotals() {
      const d = this.dayData || {};
      const res = computeDailyBranchTotals(
        this.staffRowsComputed,
        Number(d.invoices) || 0,
        Number(d.pieces) || 0,
        Number(d.manualExtra) || 0
      );
      const grossForKpi = this.staffSalesTotal + (Number(d.manualExtra) || 0);
      return {
        ...res,
        totalSales: this.branchSales,
        branchATV: res.invoices > 0 ? grossForKpi / res.invoices : 0,
      };
    },

    branchInvoices() { return this.dailyDerivedTotals.invoices; },
    branchPieces() { return this.dailyDerivedTotals.pieces; },
    branchUPT() { return this.dailyDerivedTotals.branchUPT; },
    branchATV() { return this.dailyDerivedTotals.branchATV; },

    kpiMonthlySummary() {
      const targetBranchId = this.selectedBranchId || this.monthlyBranchId;
      if (!targetBranchId) return { upt: 0, atv: 0, invoices: 0, pieces: 0, sales: 0, daysCount: 0 };
      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                          (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                          localMonthStr();
      const [y, m] = targetMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();

      let totalSales = 0, totalSalesForAtv = 0, totalInvoices = 0, totalPieces = 0, daysCount = 0;
      const seenDays = new Set();
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      // 1. فحص يوم بيوم عبر getDayRecord
      for (let day = 1; day <= daysInMonth; day++) {
        const dayNum = String(day).padStart(2, '0');
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${dayNum}`;
        let d = null;
        if (typeof this.getDayRecord === 'function') {
          d = this.getDayRecord(dateStr, targetBranchId, false);
        } else if (this.daily) {
          d = this.daily[`${dateStr}|${targetBranchId}`];
        }

        let dayStaffSales = 0;
        let dayInv = 0;
        let dayPcs = 0;

        if (d) {
          seenDays.add(dateStr);
          if (d.staffData && typeof d.staffData === 'object') {
            Object.values(d.staffData).forEach(item => {
              dayStaffSales += (Number(item?.sales) || 0);
            });
          }
          dayInv = Number(d.invoices) || 0;
          dayPcs = Number(d.pieces) || 0;
        }

        let daySales = dayStaffSales + (Number(d?.manualExtra) || 0);
        if (daySales === 0 && Number(d?.sales) > 0) daySales = Number(d.sales);
        let daySalesForAtv = daySales;
        const dayExtRet = Number(d?.externalReturn) || 0;
        if (dayExtRet < 0) daySales += dayExtRet;

        // ربط مباشر مع بيانات اليوم الحي إذا كان اليوم المختار ولم يسجل بعد في daily
        if (dateStr === normSelectedDate && typeof this.branchSales === 'number' && this.branchSales > 0 && daySales === 0) {
          daySales = Math.round(this.branchSales);
          daySalesForAtv = daySales - normalizeExternalReturn(this.dayData && this.dayData.externalReturn);
          if (dayInv === 0 && this.branchInvoices > 0) dayInv = this.branchInvoices;
          if (dayPcs === 0 && this.branchPieces > 0) dayPcs = this.branchPieces;
          seenDays.add(dateStr);
        }

        if (daySales > 0 || dayInv > 0 || dayPcs > 0) {
          seenDays.add(dateStr);
          daysCount++;
        }
        totalSales += daySales;
        totalSalesForAtv += daySalesForAtv;
        totalInvoices += dayInv;
        totalPieces += dayPcs;
      }

      // 2. فحص شامل لكافة السجلات في this.daily التابعة لنفس الشهر والفرع عبر parseDailyKey الموحّد
      if (this.daily) {
        for (const [k, d] of Object.entries(this.daily)) {
          if (!d) continue;
          const parsed = parseDailyKey(k);
          if (!parsed) continue;
          const kMonth = extractYearMonth(parsed.normDate);
          if (parsed.branchId === String(targetBranchId).trim() && kMonth === targetMonth) {
            if (!seenDays.has(parsed.normDate)) {
              seenDays.add(parsed.normDate);
              const daySales = this.calcDayRecordSales(d);
              const daySalesForAtv = daySales - normalizeExternalReturn(d && d.externalReturn);
              const dayInv = Number(d.invoices) || 0;
              const dayPcs = Number(d.pieces) || 0;
              if (daySales > 0 || dayInv > 0 || dayPcs > 0) daysCount++;
              totalSales += daySales;
              totalSalesForAtv += daySalesForAtv;
              totalInvoices += dayInv;
              totalPieces += dayPcs;
            }
          }
        }
      }

      return {
        sales: Math.round(totalSales),
        invoices: Math.round(totalInvoices),
        pieces: Math.round(totalPieces),
        upt: totalInvoices > 0 ? totalPieces / totalInvoices : 0,
        atv: totalInvoices > 0 ? totalSalesForAtv / totalInvoices : 0,
        daysCount,
      };
    },

    // ⭐ v25.3.4: تنسيق التاريخ الميلادي الكامل للبطاقة اليومية (اليوم | DD الشهر YYYY)
    summaryFullDateLabel() {
      const norm = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate || '';
      const parts = norm.split('-').map(Number);
      if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) {
        return `${this.dayNameOfSelectedDate || ''} | ${this.selectedDate || ''}`;
      }
      const [y, m, d] = parts;
      const monthName = this.t(`months.${m}`, String(m));
      const dayName = this.dayNameOfSelectedDate || '';
      if (this.currentLang === 'en') {
        return `${dayName} | ${monthName} ${d}, ${y}`;
      }
      return `${dayName} | ${d} ${monthName} ${y}`;
    },

    // ⭐ v25.3.5: كثافة قائمة أبطال اليوم لتستوعب 1-5 موظفين بسلاسة وتُنسّق 6+ داخل المقاس الثابت 1080×1620
    summaryStaffDensityClass() {
      const count = (this.summaryStaffSorted || []).length;
      if (count >= 6) return 'staff-density-grid';
      if (count === 5) return 'staff-density-compact';
      if (count <= 3) return 'staff-density-relaxed';
      return 'staff-density-normal';
    },

    // ⭐ v25.3.4: بيانات مستويات التارجت الثلاثة المستقلة مع التمييز الدقيق بين الصفر الحقيقي وعدم التوفر (null -> '—')
    summaryTargetsData() {
      const d = this.dayData || {};
      const sales = Number(this.branchSales) || 0;
      const buildTier = (key, code, labelKey, rawTarget, isHeroAccent) => {
        const target = Math.round(Number(rawTarget) || 0);
        const hasTarget = target > 0;
        const pct = hasTarget ? (sales / target) * 100 : null;
        return {
          key,
          code,
          label: this.t(labelKey),
          target,
          hasTarget,
          pct,
          pctText: pct === null ? '—' : `${pct.toFixed(1)}%`,
          isHeroAccent,
          tone: pct === null ? 'unavailable' : pct >= 100 ? 'success' : pct >= 70 ? 'warning' : 'danger',
        };
      };
      return {
        basic: buildTier('basic', 'BASIC', 'summary.label.baseTarget', d.baseTarget, false),
        challenge: buildTier('challenge', 'CHALLENGE', 'summary.label.heroesTarget', d.heroesTarget, false),
        champions: buildTier('champions', 'CHAMPIONS', 'summary.label.championsTarget', d.championsTarget, true),
      };
    },

    // ⭐ v25.3.11: مؤشرات جودة المبيعات (اليوم + التراكمي الشهري حتى اليوم المختار) مع منع تكرار المفاتيح وتطابق معادلة ATV
    summaryMonthlyQuality() {
      const bId = this.selectedBranchId || this.monthlyBranchId;
      const dailyInv = Math.max(0, Number(this.branchInvoices) || 0);
      const dailyPcs = Math.max(0, Number(this.branchPieces) || 0);
      const dailySales = Number(this.branchSales) || 0;
      const dailyExtRet = normalizeExternalReturn(this.dayData && this.dayData.externalReturn);
      const dailySalesForAtv = dailySales - dailyExtRet;

      const dailyATV = dailyInv > 0 ? dailySalesForAtv / dailyInv : null;
      const dailyUPT = dailyInv > 0 ? dailyPcs / dailyInv : null;

      if (!bId || !this.selectedDate) {
        return {
          dailyInvoices: dailyInv,
          dailyPieces: dailyPcs,
          dailyATV,
          dailyUPT,
          monthlyInvoices: dailyInv,
          monthlyPieces: dailyPcs,
          monthlyATV: dailyATV,
          monthlyUPT: dailyUPT,
        };
      }

      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(normSelectedDate) : extractYearMonth(normSelectedDate)) || localMonthStr();

      const byDate = {};
      if (this.daily && typeof this.daily === 'object') {
        for (const [k, rec] of Object.entries(this.daily)) {
          if (!rec) continue;
          const parsed = parseDailyKey(k);
          if (!parsed) continue;
          const kMonth = extractYearMonth(parsed.normDate);
          if (parsed.branchId === String(bId).trim() && kMonth === targetMonth && parsed.normDate <= normSelectedDate) {
            const prev = byDate[parsed.normDate];
            byDate[parsed.normDate] = prev ? _mergeTwoDailyRecords(prev, rec) : rec;
          }
        }
      }

      let mtdSales = 0;
      let mtdInvoices = 0;
      let mtdPieces = 0;
      let invoicedDaysSales = 0;
      const seenDates = new Set();

      for (const [dateStr, rec] of Object.entries(byDate)) {
        if (seenDates.has(dateStr)) continue;
        seenDates.add(dateStr);
        let daySales = 0;
        let daySalesForAtv = 0;
        let dayInv = 0;
        let dayPcs = 0;
        if (dateStr === normSelectedDate) {
          daySales = dailySales;
          daySalesForAtv = dailySalesForAtv;
          dayInv = dailyInv;
          dayPcs = dailyPcs;
        } else {
          daySales = this.calcDayRecordSales(rec);
          daySalesForAtv = daySales - normalizeExternalReturn(rec && rec.externalReturn);
          dayInv = Math.max(0, Number(rec.invoices) || 0);
          dayPcs = Math.max(0, Number(rec.pieces) || 0);
        }
        mtdSales += daySales;
        mtdInvoices += dayInv;
        mtdPieces += dayPcs;
        if (dayInv > 0) {
          invoicedDaysSales += daySalesForAtv;
        }
      }

      if (!seenDates.has(normSelectedDate) && (dailySales !== 0 || dailyInv > 0 || dailyPcs > 0)) {
        seenDates.add(normSelectedDate);
        mtdSales += dailySales;
        mtdInvoices += dailyInv;
        mtdPieces += dailyPcs;
        if (dailyInv > 0) {
          invoicedDaysSales += dailySalesForAtv;
        }
      }

      const effectiveMtdSales = (this.dayData && Number(this.dayData.mtdSales) > 0)
        ? Number(this.dayData.mtdSales)
        : mtdSales;

      let monthlyATV = null;
      if (mtdInvoices > 0) {
        const atvSales = invoicedDaysSales > 0 ? invoicedDaysSales : effectiveMtdSales;
        monthlyATV = atvSales / mtdInvoices;
      }

      return {
        dailyInvoices: dailyInv,
        dailyPieces: dailyPcs,
        dailyATV,
        dailyUPT,
        monthlyInvoices: mtdInvoices,
        monthlyPieces: mtdPieces,
        monthlyATV,
        monthlyUPT: mtdInvoices > 0 ? mtdPieces / mtdInvoices : null,
      };
    },

    // ⭐ v25.3.5: وتيرة تحقيق التارجت الشهري — قراءة نقية دون تعديل الحالة + فرق بالنقاط المئوية بدون علامة %
    summaryMonthlyPace() {
      const bId = this.selectedBranchId || this.monthlyBranchId;
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate || localDateStr();
      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(normSelectedDate) : extractYearMonth(normSelectedDate)) || localMonthStr();
      const [yNum, mNum, dNum] = normSelectedDate.split('-').map(Number);
      const y = Number.isFinite(yNum) ? yNum : new Date().getFullYear();
      const m = Number.isFinite(mNum) ? mNum : (new Date().getMonth() + 1);
      const currentDay = Math.max(1, Number.isFinite(dNum) ? dNum : 1);
      const daysInMonth = Math.max(1, new Date(y, m, 0).getDate());

      const monthlyTarget = Math.max(0, Number(this.branchMonthlyTargetTotal) || 0);
      const mtdSales = Number(this.branchMtdSalesTotal) || 0;
      const rawActualPct = monthlyTarget > 0 ? (mtdSales / monthlyTarget) * 100 : null;

      // فحص صريح لوجود تارجت شهري معتمد (بدل الاعتماد على مجموع أيام جزئي فقط)
      let hasExplicitMonthlyTarget = false;
      if (bId && this.monthlyTargets && Number(this.monthlyTargets[`${targetMonth}|${bId}`]) > 0) {
        hasExplicitMonthlyTarget = true;
      } else if (this.dayData && Number(this.dayData.monthlyTarget) > 0) {
        hasExplicitMonthlyTarget = true;
      }

      // قراءة سجلات الأيام بدون تعديل this.daily داخل computed
      const dailyByDate = {};
      if (bId && this.daily && typeof this.daily === 'object') {
        for (const [k, rec] of Object.entries(this.daily)) {
          if (!rec) continue;
          const parsed = parseDailyKey(k);
          if (!parsed || parsed.branchId !== String(bId).trim()) continue;
          const kMonth = extractYearMonth(parsed.normDate);
          if (kMonth === targetMonth) {
            const prev = dailyByDate[parsed.normDate];
            dailyByDate[parsed.normDate] = prev ? _mergeTwoDailyRecords(prev, rec) : rec;
          }
        }
      }

      let distributedToDate = 0;
      let recordedDaysUpToCurrent = 0;
      let distributedDaysWithTarget = 0;
      for (let day = 1; day <= currentDay; day++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const rec = dailyByDate[dateStr] || null;
        if (rec) recordedDaysUpToCurrent++;
        const dayBase = Number(rec?.baseTarget) || 0;
        if (dayBase > 0) {
          distributedToDate += dayBase;
          distributedDaysWithTarget++;
        }
      }

      let rawExpectedPct = null;
      let expectedSource = 'calendar';
      if (monthlyTarget > 0) {
        const useDistributed = hasExplicitMonthlyTarget && recordedDaysUpToCurrent === currentDay && distributedToDate > 0 && distributedDaysWithTarget > 0;
        if (useDistributed) {
          rawExpectedPct = Math.min(100, Math.max(0, (distributedToDate / monthlyTarget) * 100));
          expectedSource = 'distributed';
        } else {
          rawExpectedPct = Math.min(100, Math.max(0, (currentDay / daysInMonth) * 100));
          expectedSource = 'calendar';
        }
      }

      const round1 = (val) => (val === null || !Number.isFinite(val)) ? null : (Math.abs(val) < 0.05 ? 0 : Math.round(val * 10) / 10);
      const formatPctVal = (val) => {
        if (val === null) return '—';
        return `${Number.isInteger(val) ? val : val.toFixed(1)}%`;
      };

      const actualPct = round1(rawActualPct);
      const expectedPct = round1(rawExpectedPct);
      const actualPctText = formatPctVal(actualPct);
      const expectedPctText = formatPctVal(expectedPct);

      const rawTol = Number(this.settings?.paceTolerance);
      const tolerance = Number.isFinite(rawTol) ? Math.max(0, Math.min(20, rawTol)) : 3;

      const diffPct = (actualPct !== null && expectedPct !== null)
        ? round1(actualPct - expectedPct)
        : null;

      let status = 'unavailable';
      if (diffPct !== null) {
        if (diffPct > tolerance) status = 'ahead';
        else if (diffPct < -tolerance) status = 'behind';
        else status = 'on_plan';
      }

      const clampedDiff = diffPct === null ? 0 : Math.max(-25, Math.min(25, diffPct));
      const needleDeg = (clampedDiff / 25) * 72; // 0 deg = top center (vertical)
      const rad = (needleDeg * Math.PI) / 180;
      const cx = 66;
      const cy = 58;
      const needleLen = 38;
      const needleX = Number((cx + needleLen * Math.sin(rad)).toFixed(2));
      const needleY = Number((cy - needleLen * Math.cos(rad)).toFixed(2));

      let diffFormatted = '—';
      let diffUnit = this.t('summary.pace.pointsUnit');
      if (diffPct !== null) {
        const absDiff = Math.abs(diffPct);
        const str = Number.isInteger(diffPct) ? String(diffPct) : diffPct.toFixed(1);
        diffFormatted = diffPct > 0 ? `+${str}` : str;
        if (this.currentLang === 'ar') {
          diffUnit = (absDiff >= 3 && absDiff <= 10 && Number.isInteger(absDiff))
            ? this.t('summary.pace.pointsUnit')
            : this.t('summary.pace.pointUnit');
        } else {
          diffUnit = absDiff === 1
            ? this.t('summary.pace.pointUnit')
            : this.t('summary.pace.pointsUnit');
        }
      }

      const ringR = 33;
      const ringCircumference = Number((2 * Math.PI * ringR).toFixed(2));
      const ringFillPct = actualPct === null ? 0 : Math.min(100, Math.max(0, actualPct));
      const ringDashOffset = Number((ringCircumference * (1 - ringFillPct / 100)).toFixed(2));
      const ringColor = actualPct === null
        ? '#475569'
        : actualPct >= 100
          ? '#10b981'
          : actualPct >= 50
            ? '#d4a84b'
            : '#fb7185';

      return {
        monthlyTarget,
        mtdSales,
        actualPct,
        expectedPct,
        actualPctText,
        expectedPctText,
        expectedSource,
        diffPct,
        diffFormatted,
        diffUnit,
        tolerance,
        status,
        needleX,
        needleY,
        cx,
        cy,
        ringCircumference,
        ringDashOffset,
        ringColor,
      };
    },

    // ⭐ v25.3.5: تنسيق شريط الإنجاز المختصر أسفل بطاقة أبطال اليوم (نظيف بدون رموز تعبيرية مزدحمة)
    summaryBannerData() {
      const d = this.dayData || {};
      const sales = Number(this.branchSales) || 0;
      const baseTarget = Math.round(Number(d.baseTarget) || 0);
      const currLabel = (this.settings && this.settings.currencyFormat === 'text')
        ? (this.currentLang === 'ar' ? 'ريال' : 'SAR')
        : (this.currentLang === 'ar' ? 'ريال' : (this.currencySymbol || 'SAR'));

      if (baseTarget <= 0) {
        return {
          tone: 'neutral',
          icon: '',
          title: '',
          body: this.t('summary.msg.noTarget'),
        };
      }
      if (sales === 0) {
        return {
          tone: 'warning',
          icon: '',
          title: '',
          body: this.t('summary.msg.noSales'),
        };
      }
      const pct = (sales / baseTarget) * 100;
      if (pct >= 100) {
        return {
          tone: 'gold',
          icon: '',
          title: this.t('summary.msg.exceededTitle'),
          body: this.t('summary.msg.exceededBody', '', {
            extra: this.formatNum(sales - baseTarget),
            currency: currLabel,
          }),
        };
      }
      if (pct >= 70) {
        return {
          tone: 'warning',
          icon: '',
          title: this.t('summary.msg.closeTitle'),
          body: this.t('summary.msg.closeBody', '', {
            remaining: this.formatNum(baseTarget - sales),
            currency: currLabel,
          }),
        };
      }
      return {
        tone: 'danger',
        icon: '',
        title: this.t('summary.msg.lowTitle'),
        body: this.t('summary.msg.lowBody', '', {
          remaining: this.formatNum(baseTarget - sales),
          currency: currLabel,
        }),
      };
    },

    kpiMonthlyByStaff() {
      const targetBranchId = this.selectedBranchId || this.monthlyBranchId;
      if (!targetBranchId) return [];
      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                          (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                          localMonthStr();
      const [y, m] = targetMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const staffList = this.staff.filter(s => String(s.branchId).trim() === String(targetBranchId).trim());
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      return staffList.map(s => {
        let sales = 0, target = 0, daysWorked = 0;
        const seenDays = new Set();

        for (let day = 1; day <= daysInMonth; day++) {
          const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          let d = null;
          if (typeof this.getDayRecord === 'function') {
            d = this.getDayRecord(dateStr, targetBranchId, false);
          } else if (this.daily) {
            d = this.daily[`${dateStr}|${targetBranchId}`];
          }

          let sSales = 0;
          let sTarget = 0;
          if (d && d.staffData && d.staffData[s.id]) {
            seenDays.add(dateStr);
            sSales = Number(d.staffData[s.id].sales) || 0;
            sTarget = Number(d.staffData[s.id].target) || 0;
          }

          // إذا كان اليوم هو اليوم المختار ومسجل في staffRowsComputed مباشرة
          if (dateStr === normSelectedDate && sSales === 0) {
            const activeRow = (this.staffRowsComputed || []).find(r => r.id === s.id);
            if (activeRow && activeRow.sales > 0) {
              sSales = activeRow.sales;
              if (sTarget === 0) sTarget = activeRow.target;
              seenDays.add(dateStr);
            }
          }

          sales += sSales;
          target += sTarget;
          if (sSales > 0) daysWorked++;
        }

        if (this.daily) {
          for (const [k, d] of Object.entries(this.daily)) {
            if (!d) continue;
            const parsed = parseDailyKey(k);
            if (!parsed) continue;
            const kMonth = extractYearMonth(parsed.normDate);
            if (parsed.branchId === String(targetBranchId).trim() && kMonth === targetMonth) {
              if (!seenDays.has(parsed.normDate)) {
                seenDays.add(parsed.normDate);
                const sd = d.staffData?.[s.id];
                if (sd) {
                  const sSales = Number(sd.sales) || 0;
                  sales += sSales;
                  target += Number(sd.target) || 0;
                  if (sSales > 0) daysWorked++;
                }
              }
            }
          }
        }

        return {
          id: s.id, name: s.name, code: s.code, jobTitle: s.jobTitle,
          sales: Math.round(sales),
          target: Math.round(target),
          daysWorked,
          pct: target > 0 ? (sales / target) * 100 : 0,
        };
      }).sort((a, b) => b.sales - a.sales);
    },

    kpiDailyTrend() {
      const targetBranchId = this.selectedBranchId || this.monthlyBranchId;
      if (!targetBranchId) return [];
      const arr = [];
      const baseDate = this.selectedDate ? new Date(this.selectedDate) : new Date();
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      for (let i = 6; i >= 0; i--) {
        const d = new Date(baseDate);
        d.setDate(d.getDate() - i);
        const dateStr = localDateStr(d);
        const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(dateStr) : normalizeDateStr(dateStr)) || dateStr;
        let rec = null;
        if (typeof this.getDayRecord === 'function') {
          rec = this.getDayRecord(normDate, targetBranchId, false);
        }
        if (!rec && this.daily) {
          rec = this.daily[`${normDate}|${targetBranchId}`] || this.daily[`${dateStr}|${targetBranchId}`] || {};
        }
        rec = rec || {};
        let staffSales = 0;
        if (rec.staffData && typeof rec.staffData === 'object') {
          Object.values(rec.staffData).forEach(item => {
            staffSales += (Number(item?.sales) || 0);
          });
        }
        let sales = staffSales + (Number(rec.manualExtra) || 0);
        if (sales === 0 && Number(rec.sales) > 0) sales = Number(rec.sales);
        const extRet = Number(rec.externalReturn) || 0;
        if (extRet < 0) sales += extRet;

        let inv = Number(rec.invoices) || 0;
        let pcs = Number(rec.pieces) || 0;

        // إذا كان هذا اليوم هو اليوم المختار واليوم الحالي وله مبيعات معروضة مباشرة
        if (normDate === normSelectedDate || dateStr === this.selectedDate) {
          if (typeof this.branchSales === 'number' && this.branchSales > 0 && sales === 0) {
            sales = this.branchSales;
          }
          if (inv === 0 && this.branchInvoices > 0) inv = this.branchInvoices;
          if (pcs === 0 && this.branchPieces > 0) pcs = this.branchPieces;
        }

        const dayKeys = ['days.sun','days.mon','days.tue','days.wed','days.thu','days.fri','days.sat'];
        arr.push({
          date: normDate,
          dayName: this.t(dayKeys[d.getDay()]),
          sales: Math.round(sales),
          invoices: Math.round(inv),
          pieces: Math.round(pcs),
          upt: inv > 0 ? pcs / inv : 0,
          atv: inv > 0 ? sales / inv : 0,
        });
      }
      return arr;
    },

    staffKPIRanking() {
      if (!this.selectedBranch) return [];
      return this.staffRowsComputed.filter(r => r.present).sort((a, b) => b.pct - a.pct);
    },

    branchLeaderboard() {
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      return this.branches.map(b => {
        let d = null;
        if (typeof this.getDayRecord === 'function') {
          d = this.getDayRecord(normDate, b.id, false);
        } else if (this.daily) {
          d = this.daily[`${normDate}|${b.id}`] || this.daily[`${this.selectedDate}|${b.id}`];
        }
        if (!d) d = { baseTarget: 0, heroesTarget: 0, championsTarget: 0, staffData: {}, manualExtra: 0 };

        const staffIds = this.staff.filter(s => s.branchId === b.id).map(s => s.id);
        let staffSales = 0;
        if (d.staffData && typeof d.staffData === 'object') {
          Object.values(d.staffData).forEach(item => {
            staffSales += (Number(item?.sales) || 0);
          });
        }
        let sales = staffSales + (Number(d.manualExtra) || 0) + Math.min(0, Number(d.externalReturn) || 0);
        if (this.selectedBranchId === b.id && typeof this.branchSales === 'number' && this.branchSales > 0) {
          sales = Math.max(sales, this.branchSales);
        }

        let baseTarget = Number(d.baseTarget) || 0;
        let heroesTarget = Number(d.heroesTarget) || 0;
        let championsTarget = Number(d.championsTarget) || 0;
        if (this.selectedBranchId === b.id && this.dayData) {
          if (Number(this.dayData.baseTarget) > 0) baseTarget = Number(this.dayData.baseTarget);
          if (Number(this.dayData.heroesTarget) > 0) heroesTarget = Number(this.dayData.heroesTarget);
          if (Number(this.dayData.championsTarget) > 0) championsTarget = Number(this.dayData.championsTarget);
        }

        return {
          id: b.id, name: b.name, sales, baseTarget, heroesTarget, championsTarget,
          basePct: baseTarget > 0 ? (sales / baseTarget) * 100 : 0,
          heroesPct: heroesTarget > 0 ? (sales / heroesTarget) * 100 : 0,
          championsPct: championsTarget > 0 ? (sales / championsTarget) * 100 : 0,
        };
      }).sort((a, b) => b.sales - a.sales);
    },

    adminBranchStatus() {
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      return this.branches.map(b => {
        let d = null;
        if (typeof this.getDayRecord === 'function') {
          d = this.getDayRecord(normDate, b.id, false);
        } else if (this.daily) {
          d = this.daily[`${normDate}|${b.id}`] || this.daily[`${this.selectedDate}|${b.id}`];
        }
        if (!d) d = { baseTarget: 0, heroesTarget: 0, championsTarget: 0, staffData: {}, manualExtra: 0 };

        const staffIds = this.staff.filter(s => s.branchId === b.id).map(s => s.id);
        
        let staffSales = 0;
        if (d.staffData && typeof d.staffData === 'object') {
          Object.values(d.staffData).forEach(item => {
            staffSales += (Number(item?.sales) || 0);
          });
        }
        let sales = staffSales + (Number(d.manualExtra) || 0) + Math.min(0, Number(d.externalReturn) || 0);
        if (this.selectedBranchId === b.id && typeof this.branchSales === 'number' && this.branchSales > 0) {
          sales = Math.max(sales, this.branchSales);
        }

        let baseTarget = Number(d.baseTarget) || 0;
        let heroesTarget = Number(d.heroesTarget) || 0;
        let championsTarget = Number(d.championsTarget) || 0;
        if (this.selectedBranchId === b.id && this.dayData) {
          if (Number(this.dayData.baseTarget) > 0) baseTarget = Number(this.dayData.baseTarget);
          if (Number(this.dayData.heroesTarget) > 0) heroesTarget = Number(this.dayData.heroesTarget);
          if (Number(this.dayData.championsTarget) > 0) championsTarget = Number(this.dayData.championsTarget);
        }

        const basePct = baseTarget > 0 ? (sales / baseTarget) * 100 : 0;
        const heroesPct = heroesTarget > 0 ? (sales / heroesTarget) * 100 : 0;
        const championsPct = championsTarget > 0 ? (sales / championsTarget) * 100 : 0;
        const presentCount = staffIds.filter(id => this.attendance[`${normDate}|${id}`] !== false && this.attendance[`${this.selectedDate}|${id}`] !== false).length;

        // التصنيف الدقيق وفق بروتوكول حالة الفروع:
        // 1. متأخر (sales === 0): لم يُسجل أي مبيعات في ذلك اليوم
        // 2. محقق (sales > 0 && basePct >= 100): تجاوز أو حقق التارجت الأساسي بالكامل
        // 3. تم الرصد (sales > 0 && basePct < 100): تم إدخال مبيعات للفرع وهو قيد التحقيق
        const isRecorded = sales > 0;
        const isLate = sales === 0;

        let statusLabel, statusColor, statusBg, borderColor;
        if (isLate) {
          statusLabel = this.t('exec.status.late');
          statusColor = '#fb7185';
          statusBg = 'rgba(244,63,94,.18)';
          borderColor = 'rgba(244,63,94,.5)';
        } else if (baseTarget > 0 && basePct >= 100) {
          statusLabel = this.t('exec.status.achieved');
          statusColor = '#34d399';
          statusBg = 'rgba(16,185,129,.18)';
          borderColor = 'rgba(16,185,129,.5)';
        } else {
          statusLabel = this.t('exec.status.recorded');
          statusColor = '#fcd34d';
          statusBg = 'rgba(245,158,11,.18)';
          borderColor = 'rgba(245,158,11,.5)';
        }

        // ⭐ v24.5.0: الخريطة الحرارية للفروع (Branch Heatmap Indicators)
        // 🟢 ممتاز (>= 90%) | 🟡 جيد (70% - 89%) | 🔴 يحتاج تدخل سريع (< 70%)
        let heatmapStatus, heatmapLabel, heatmapIcon, heatmapColor, heatmapBg, heatmapBorder;
        if (basePct >= 90) {
          heatmapStatus = 'excellent';
          heatmapLabel = this.t('heatmap.excellent');
          heatmapIcon = '🟢';
          heatmapColor = '#10b981';
          heatmapBg = 'rgba(16,185,129,.16)';
          heatmapBorder = 'rgba(16,185,129,.4)';
        } else if (basePct >= 70) {
          heatmapStatus = 'good';
          heatmapLabel = this.t('heatmap.good');
          heatmapIcon = '🟡';
          heatmapColor = '#f59e0b';
          heatmapBg = 'rgba(245,158,11,.16)';
          heatmapBorder = 'rgba(245,158,11,.4)';
        } else {
          heatmapStatus = 'critical';
          heatmapLabel = this.t('heatmap.critical');
          heatmapIcon = '🔴';
          heatmapColor = '#ef4444';
          heatmapBg = 'rgba(239,68,68,.16)';
          heatmapBorder = 'rgba(239,68,68,.4)';
        }

        return {
          id: b.id,
          name: b.name,
          code: b.code,
          sales,
          baseTarget,
          heroesTarget,
          championsTarget,
          basePct,
          heroesPct,
          championsPct,
          staffCount: staffIds.length,
          presentCount,
          isRecorded,
          isLate,
          statusLabel,
          statusColor,
          statusBg,
          borderColor,
          heatmapStatus,
          heatmapLabel,
          heatmapIcon,
          heatmapColor,
          heatmapBg,
          heatmapBorder,
        };
      });
    },
    adminTotalSales() { return this.adminBranchStatus.reduce((s, b) => s + b.sales, 0); },
    branchesRecorded() { return this.adminBranchStatus.filter(b => b.isRecorded).length; },
    branchesLate() { return this.adminBranchStatus.filter(b => b.isLate).length; },
    branchesWithTarget() { return this.adminBranchStatus.filter(b => b.baseTarget > 0).length; },
    branchesAchieved() { return this.adminBranchStatus.filter(b => b.baseTarget > 0 && b.basePct >= 100).length; },
    branchesLagging() { return this.branchesLate; },

    // ================================================================
    //  ⭐ v24.5.0: لوحة التحكم التنفيذية (Executive Dashboard Summary)
    // ================================================================
    executiveKpis() {
      const branches = this.adminBranchStatus || [];
      const totalSales = branches.reduce((sum, b) => sum + (Number(b.sales) || 0), 0);
      const totalBaseTarget = branches.reduce((sum, b) => sum + (Number(b.baseTarget) || 0), 0);
      const totalHeroesTarget = branches.reduce((sum, b) => sum + (Number(b.heroesTarget) || 0), 0);
      const totalChampionsTarget = branches.reduce((sum, b) => sum + (Number(b.championsTarget) || 0), 0);
      const overallPct = totalBaseTarget > 0 ? (totalSales / totalBaseTarget) * 100 : 0;
      const overallHeroesPct = totalHeroesTarget > 0 ? (totalSales / totalHeroesTarget) * 100 : 0;
      const overallChampionsPct = totalChampionsTarget > 0 ? (totalSales / totalChampionsTarget) * 100 : 0;

      // ترتيب الفروع النشطة
      const activeBranches = branches.filter(b => (b.baseTarget > 0 || b.sales > 0 || b.staffCount > 0));

      let topBranch = null;
      let lowestBranch = null;

      if (activeBranches.length > 0) {
        const sorted = [...activeBranches].sort((a, b) => {
          if (b.basePct !== a.basePct) return b.basePct - a.basePct;
          return b.sales - a.sales;
        });
        topBranch = sorted[0];
        if (sorted.length > 1) {
          lowestBranch = sorted[sorted.length - 1];
        }
      }

      const excellentCount = branches.filter(b => (b.basePct || 0) >= 90).length;
      const goodCount = branches.filter(b => (b.basePct || 0) >= 70 && (b.basePct || 0) < 90).length;
      const criticalCount = branches.filter(b => (b.basePct || 0) < 70).length;

      return {
        totalSales,
        totalBaseTarget,
        totalHeroesTarget,
        totalChampionsTarget,
        overallPct,
        overallHeroesPct,
        overallChampionsPct,
        topBranch,
        lowestBranch,
        branchesCount: branches.length,
        recordedBranchesCount: branches.filter(b => b.isRecorded).length,
        excellentCount,
        goodCount,
        criticalCount,
      };
    },

    // ================================================================
    //  ⭐ v24.5.0: خريطة حرارية محسوبة لجميع الفروع (Branch Heatmap Map)
    // ================================================================
    branchHeatmapMap() {
      const map = {};
      (this.adminBranchStatus || []).forEach(b => {
        const pct = Number(b.basePct) || 0;
        const sales = Number(b.sales) || 0;
        const target = Number(b.baseTarget) || 0;
        if (pct >= 90) {
          map[b.id] = {
            status: 'excellent',
            badgeText: this.t('heatmap.excellent'),
            icon: '🟢',
            dotColor: '#10b981',
            textColor: '#34d399',
            bg: 'rgba(16,185,129,0.16)',
            border: 'rgba(16,185,129,0.4)',
            pct,
            sales,
            target
          };
        } else if (pct >= 70) {
          map[b.id] = {
            status: 'good',
            badgeText: this.t('heatmap.good'),
            icon: '🟡',
            dotColor: '#f59e0b',
            textColor: '#fbbf24',
            bg: 'rgba(245,158,11,0.16)',
            border: 'rgba(245,158,11,0.4)',
            pct,
            sales,
            target
          };
        } else {
          map[b.id] = {
            status: 'critical',
            badgeText: this.t('heatmap.critical'),
            icon: '🔴',
            dotColor: '#ef4444',
            textColor: '#f87171',
            bg: 'rgba(239,68,68,0.16)',
            border: 'rgba(239,68,68,0.4)',
            pct,
            sales,
            target
          };
        }
      });
      return map;
    },

    // ================================================================
    //  ⭐ v24.5.0: مركز الإشعارات والتنبيهات الذكية (Notification Center)
    // ================================================================
    smartExecutiveAlerts() {
      const alerts = [];
      const branches = this.allowedBranches || [];
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      const dObj = new Date(normDate + 'T12:00:00');
      dObj.setDate(dObj.getDate() - 1);
      const prevDate = localDateStr(dObj);

      branches.forEach(b => {
        let curData = null;
        if (typeof this.getDayRecord === 'function') {
          curData = this.getDayRecord(normDate, b.id, false);
        } else if (this.daily) {
          curData = this.daily[`${normDate}|${b.id}`];
        }
        if (!curData) curData = { baseTarget: 0, heroesTarget: 0, championsTarget: 0, staffData: {}, manualExtra: 0 };

        const staffIds = (this.staff || []).filter(s => s.branchId === b.id).map(s => s.id);
        let curSales = this.calcDayRecordSales(curData);
        if (this.selectedBranchId === b.id && typeof this.branchSales === 'number' && this.branchSales > 0) {
          curSales = Math.max(curSales, this.branchSales);
        }
        const curTarget = Number(curData.baseTarget) || 0;
        const curPct = curTarget > 0 ? (curSales / curTarget) * 100 : 0;

        let prevData = null;
        if (typeof this.getDayRecord === 'function') {
          prevData = this.getDayRecord(prevDate, b.id, false);
        } else if (this.daily) {
          prevData = this.daily[`${prevDate}|${b.id}`];
        }
        if (!prevData) prevData = { staffData: {}, manualExtra: 0 };
        const prevSales = this.calcDayRecordSales(prevData);

        // 1. انخفاض مبيعات فرع معين بشكل ملحوظ مقارنة باليوم السابق
        if (prevSales > 500 && curSales < (prevSales * 0.7)) {
          const dropPct = Math.round(((prevSales - curSales) / prevSales) * 100);
          alerts.push({
            id: `drop_${b.id}_${normDate}`,
            branchId: b.id,
            branchName: b.name,
            type: 'warning',
            category: 'sales_drop',
            icon: '📉',
            title: this.t('execAlerts.salesDrop.title', { branch: b.name }),
            text: this.t('execAlerts.salesDrop.text', {
              percent: dropPct,
              current: this.formatSAR(curSales),
              previous: this.formatSAR(prevSales),
            }),
            actionLabel: this.t('execAlerts.salesDrop.action'),
          });
        }

        // 2. فروع لم تقم بتسجيل الحضور
        const presentCount = staffIds.filter(id => this.attendance[`${normDate}|${id}`] !== false).length;
        if (staffIds.length > 0 && presentCount === 0 && (normDate === this.todayStr || normDate < this.todayStr)) {
          alerts.push({
            id: `att_${b.id}_${normDate}`,
            branchId: b.id,
            branchName: b.name,
            type: 'danger',
            category: 'missing_attendance',
            icon: '👥',
            title: this.t('execAlerts.missingAtt.title', { branch: b.name }),
            text: this.t('execAlerts.missingAtt.text', { count: staffIds.length }),
            actionLabel: this.t('execAlerts.missingAtt.action'),
          });
        }

        // 3. عدم إغلاق اليومية للأيام السابقة
        const isClosed = this.isDateBranchClosed(normDate, b.id);
        if (normDate < this.todayStr && !isClosed && (curSales > 0 || curTarget > 0)) {
          alerts.push({
            id: `close_${b.id}_${normDate}`,
            branchId: b.id,
            branchName: b.name,
            type: 'info',
            category: 'unclosed_day',
            icon: '🔒',
            title: this.t('execAlerts.unclosedDay.title', { branch: b.name }),
            text: this.t('execAlerts.unclosedDay.text', { date: normDate, branch: b.name }),
            actionLabel: this.t('execAlerts.unclosedDay.action'),
          });
        }

        // 4. تعثر تحقيق التارجت المخطط
        if (curTarget > 0 && curPct < 50 && (curSales > 0 || (new Date().getHours() >= 16 && normDate === this.todayStr) || normDate < this.todayStr)) {
          alerts.push({
            id: `lag_${b.id}_${normDate}`,
            branchId: b.id,
            branchName: b.name,
            type: 'critical',
            category: 'target_lag',
            icon: '🎯',
            title: this.t('execAlerts.targetLag.title', { branch: b.name }),
            text: this.t('execAlerts.targetLag.text', {
              percent: curPct.toFixed(1),
              current: this.formatSAR(curSales),
              target: this.formatSAR(curTarget),
            }),
            actionLabel: this.t('execAlerts.targetLag.action'),
          });
        }
      });

      return alerts;
    },

    smartAlerts() {
      const alerts = [];
      if (this.selectedBranch && this.isTodaySelected) {
        const d = this.dayData || { baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0, staffData: {}, invoices: 0, pieces: 0 };
        const totalSales = this.branchSales;
        if (totalSales === 0 && ((Number(d.baseTarget) || 0) > 0 || this.branchStaff.length > 0)) {
          alerts.push({
            icon: '⏰',
            text: this.t('dashboard.alert.noSalesToday'),
            bg: 'rgba(245,158,11,.1)',
            border: 'rgba(245,158,11,.4)',
            color: '#fcd34d',
          });
        }
        if (this.basePct >= 100 && this.heroesPct < 100 && this.championsPct < 100) {
          alerts.push({
            icon: '🎯',
            text: this.t('dashboard.alert.baseAchieved', '', { pct: this.basePct.toFixed(0) }),
            bg: 'rgba(16,185,129,.1)',
            border: 'rgba(16,185,129,.4)',
            color: '#6ee7b7',
          });
        }
        if (this.heroesPct >= 100 && this.championsPct < 100) {
          alerts.push({
            icon: '🔥',
            text: this.t('dashboard.alert.heroesAchieved', '', { pct: this.heroesPct.toFixed(0) }),
            bg: 'rgba(212,168,75,.1)',
            border: 'rgba(212,168,75,.4)',
            color: '#e6c074',
          });
        }
        if (this.championsPct >= 100) {
          alerts.push({
            icon: '🏆',
            text: this.t('dashboard.alert.championsAchieved', '', { pct: this.championsPct.toFixed(0) }),
            bg: 'rgba(139,92,246,.12)',
            border: 'rgba(139,92,246,.45)',
            color: '#c4b5fd',
          });
        }
      }
      return alerts;
    },

    // ================================================================
    //  ⭐ v25.3.15: تصنيف وتوحيد التنبيهات النشطة لشريط ودرج مركز التنبيهات
    // ================================================================
    unifiedDashboardAlerts() {
      const list = [];
      const execAlerts = Array.isArray(this.smartExecutiveAlerts) ? this.smartExecutiveAlerts : [];
      execAlerts.forEach((alt, idx) => {
        if (!alt) return;
        const rawType = String(alt.type || '').toLowerCase();
        const severity = (rawType === 'critical' || rawType === 'danger')
          ? 'critical'
          : (rawType === 'warning' ? 'warning' : 'info');
        list.push({
          ...alt,
          uid: alt.id || `exec_${idx}`,
          severity,
          source: 'executive',
        });
      });

      const branchAlerts = Array.isArray(this.smartAlerts) ? this.smartAlerts : [];
      branchAlerts.forEach((a, idx) => {
        if (!a) return;
        const isWarn = a.icon === '⏰' || String(a.color || '').toLowerCase() === '#fcd34d';
        const severity = isWarn ? 'warning' : 'info';
        list.push({
          ...a,
          uid: `smart_${idx}_${a.icon || ''}`,
          severity,
          source: 'branch',
          title: '',
          branchId: null,
          actionLabel: '',
        });
      });

      const rank = { critical: 0, warning: 1, info: 2 };
      return list
        .map((item, order) => ({ item, order }))
        .sort((a, b) => {
          const diff = (rank[a.item.severity] ?? 2) - (rank[b.item.severity] ?? 2);
          return diff !== 0 ? diff : a.order - b.order;
        })
        .map(entry => entry.item);
    },

    dashboardAlertsSummary() {
      const all = this.unifiedDashboardAlerts || [];
      let criticalCount = 0;
      let warningCount = 0;
      let infoCount = 0;
      for (let i = 0; i < all.length; i++) {
        const sev = all[i].severity;
        if (sev === 'critical') criticalCount++;
        else if (sev === 'warning') warningCount++;
        else infoCount++;
      }
      return {
        criticalCount,
        warningCount,
        infoCount,
        totalCount: all.length,
        topAlert: all.length > 0 ? all[0] : null,
      };
    },

    filteredDrawerAlerts() {
      const all = this.unifiedDashboardAlerts || [];
      const filter = this.alertsDrawerFilter || 'all';
      if (filter === 'all') return all;
      return all.filter(a => a.severity === filter);
    },

    // ================================================================
    //  ⭐ v25.0.0: محرك توقع المبيعات الذكي (Sales Forecasting Engine)
    // ================================================================
    smartSalesForecast() {
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const parts = normDate.split('-');
      const y = Number(parts[0]) || new Date().getFullYear();
      const m = Number(parts[1]) || (new Date().getMonth() + 1);
      const currentDay = Number(parts[2]) || new Date().getDate();
      const monthStr = `${y}-${String(m).padStart(2, '0')}`;
      const daysInMonth = new Date(y, m, 0).getDate();

      const branch = this.selectedBranch;
      const isSingleBranch = !!this.selectedBranchId;
      const branchesToEvaluate = isSingleBranch && branch ? [branch] : (this.allowedBranches || []);

      let monthTarget = 0;
      let monthActual = 0;

      branchesToEvaluate.forEach(b => {
        const key = `${monthStr}|${b.id}`;
        let tVal = Number(this.monthlyTargets?.[key]) || 0;
        if (tVal <= 0) {
          for (let d = 1; d <= daysInMonth; d++) {
            const dateKey = `${monthStr}-${String(d).padStart(2, '0')}|${b.id}`;
            const rec = this.daily?.[dateKey];
            if (rec?.baseTarget) tVal += Number(rec.baseTarget);
          }
        }
        monthTarget += tVal;

        for (let d = 1; d <= currentDay; d++) {
          const dateStr = `${monthStr}-${String(d).padStart(2, '0')}`;
          let rec = null;
          if (typeof this.getDayRecord === 'function') {
            rec = this.getDayRecord(dateStr, b.id, false);
          } else if (this.daily) {
            rec = this.daily[`${dateStr}|${b.id}`];
          }
          if (rec) {
            let daySales = this.calcDayRecordSales(rec);
            if (d === currentDay && this.selectedBranchId === b.id && typeof this.branchSales === 'number' && this.branchSales > 0) {
              daySales = Math.max(daySales, this.branchSales);
            }
            monthActual += daySales;
          }
        }
      });

      // أوزان التجزئة السعودية: الخميس 1.35x، الجمعة 1.45x، السبت 1.30x، بقية الأيام 0.85x
      const getSaudiDayWeight = (dateObj) => {
        const dayOfWeek = dateObj.getDay(); // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
        if (dayOfWeek === 4) return 1.35;
        if (dayOfWeek === 5) return 1.45;
        if (dayOfWeek === 6) return 1.30;
        return 0.85;
      };

      let elapsedWeightSum = 0;
      for (let d = 1; d <= currentDay; d++) {
        const dObj = new Date(y, m - 1, d, 12, 0, 0);
        elapsedWeightSum += getSaudiDayWeight(dObj);
      }

      let remainingWeightSum = 0;
      for (let d = currentDay + 1; d <= daysInMonth; d++) {
        const dObj = new Date(y, m - 1, d, 12, 0, 0);
        remainingWeightSum += getSaudiDayWeight(dObj);
      }

      const remainingDays = Math.max(0, daysInMonth - currentDay);
      let baseRatePerWeight = 0;
      if (elapsedWeightSum > 0 && monthActual > 0) {
        baseRatePerWeight = monthActual / elapsedWeightSum;
      } else if (monthTarget > 0) {
        const totalMonthWeight = elapsedWeightSum + remainingWeightSum;
        baseRatePerWeight = totalMonthWeight > 0 ? (monthTarget / totalMonthWeight) : 0;
      }

      let projectedRemainingSales = baseRatePerWeight * remainingWeightSum;
      let projectedMonthEnd = monthActual + projectedRemainingSales;
      if (currentDay >= daysInMonth) {
        projectedMonthEnd = monthActual;
      }

      const projectedPct = monthTarget > 0 ? (projectedMonthEnd / monthTarget) * 100 : (monthActual > 0 ? 100 : 0);

      let status = 'ontrack';
      let statusText = this.t('insights.forecast.status.ontrack');
      let statusIcon = '✅';
      let probability = 85;
      let statusClass = 'status-ontrack';

      if (projectedPct >= 105) {
        status = 'exceeding';
        statusText = this.t('insights.forecast.status.exceeding');
        statusIcon = '🚀';
        probability = 95;
        statusClass = 'status-exceeding';
      } else if (projectedPct >= 95) {
        status = 'ontrack';
        statusText = this.t('insights.forecast.status.ontrack');
        statusIcon = '✅';
        probability = 85;
        statusClass = 'status-ontrack';
      } else if (projectedPct >= 80) {
        status = 'needspush';
        statusText = this.t('insights.forecast.status.needspush');
        statusIcon = '⚡';
        probability = 62;
        statusClass = 'status-needspush';
      } else {
        status = 'atrisk';
        statusText = this.t('insights.forecast.status.atrisk');
        statusIcon = '⚠️';
        probability = 35;
        statusClass = 'status-atrisk';
      }

      const remainingDeficit = Math.max(0, monthTarget - monthActual);
      const requiredDailyRate = remainingDays > 0 ? (remainingDeficit / remainingDays) : 0;
      const currentDailyAvg = currentDay > 0 ? (monthActual / currentDay) : 0;
      const runRateGap = requiredDailyRate - currentDailyAvg;

      return {
        scopeName: isSingleBranch && branch ? branch.name : this.t('insights.forecast.allBranches'),
        monthName: monthStr,
        currentDay,
        daysInMonth,
        remainingDays,
        target: monthTarget,
        actual: monthActual,
        projectedMonthEnd: Math.round(projectedMonthEnd),
        projectedPct: Number(projectedPct.toFixed(1)),
        status,
        statusText,
        statusIcon,
        statusClass,
        probability,
        currentDailyAvg: Math.round(currentDailyAvg),
        requiredDailyRate: Math.round(requiredDailyRate),
        runRateGap: Math.round(runRateGap),
        remainingDeficit: Math.round(remainingDeficit),
        elapsedWeightSum: Number(elapsedWeightSum.toFixed(2)),
        remainingWeightSum: Number(remainingWeightSum.toFixed(2))
      };
    },

    // ================================================================
    //  ⭐ v25.0.0: المساعد التشخيصي الذكي (Instant AI Diagnostics Assistant)
    // ================================================================
    smartAIDiagnostics() {
      const branch = this.selectedBranch;
      const branchName = branch ? branch.name : this.t('insights.diag.entireCompany');
      const forecast = this.smartSalesForecast;

      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const curData = this.dayData || {};
      const staffRows = this.staffRowsComputed || [];
      const presentStaff = staffRows.filter(s => s.present);
      const absentStaff = staffRows.filter(s => !s.present);
      const totalStaff = staffRows.length;

      const todaySales = this.branchSales || 0;
      const todayTarget = Number(curData.baseTarget) || 0;
      const todayPct = todayTarget > 0 ? (todaySales / todayTarget) * 100 : 0;

      const invoices = Number(curData.invoices) || this.branchInvoices || 0;
      const pieces = Number(curData.pieces) || this.branchPieces || 0;
      const atv = invoices > 0 ? Math.round(todaySales / invoices) : 0;
      const upt = invoices > 0 ? Number((pieces / invoices).toFixed(2)) : 0;

      const observations = [];
      const recommendations = [];

      // 1. تحليل الحضور والقوى العاملة
      if (totalStaff > 0 && absentStaff.length > 0) {
        const absPct = Math.round((absentStaff.length / totalStaff) * 100);
        observations.push({
          icon: '👥',
          type: 'warning',
          title: this.t('insights.diag.obs.absenceTitle'),
          text: this.t('insights.diag.obs.absenceText', { absent: absentStaff.length, total: totalStaff, percent: absPct })
        });
        recommendations.push(this.t('insights.diag.rec.absence'));
      } else if (totalStaff > 0 && presentStaff.length === totalStaff) {
        observations.push({
          icon: '✅',
          type: 'success',
          title: this.t('insights.diag.obs.fullAttTitle'),
          text: this.t('insights.diag.obs.fullAttText', { count: presentStaff.length })
        });
      }

      // 2. تحليل ديناميكية السلة (Invoices, ATV, UPT)
      if (invoices > 0) {
        if (upt < 1.35) {
          observations.push({
            icon: '🛍️',
            type: 'warning',
            title: this.t('insights.diag.obs.lowUptTitle'),
            text: this.t('insights.diag.obs.lowUptText', { upt })
          });
          recommendations.push(this.t('insights.diag.rec.lowUpt'));
        } else if (upt >= 1.7) {
          observations.push({
            icon: '🌟',
            type: 'success',
            title: this.t('insights.diag.obs.strongUptTitle'),
            text: this.t('insights.diag.obs.strongUptText', { upt })
          });
        }

        if (atv > 0) {
          observations.push({
            icon: '💳',
            type: 'info',
            title: this.t('insights.diag.obs.atvTitle'),
            text: this.t('insights.diag.obs.atvText', { atv: this.formatSAR(atv), invoices })
          });
        }
      } else if (todaySales === 0 && todayTarget > 0) {
        observations.push({
          icon: '⏳',
          type: 'warning',
          title: this.t('insights.diag.obs.noTxTitle'),
          text: this.t('insights.diag.obs.noTxText', { date: normDate })
        });
      }

      // 3. تحليل تفاوت الفريق (Staff Disparity)
      if (presentStaff.length > 1) {
        const sorted = [...presentStaff].sort((a, b) => b.sales - a.sales);
        const top = sorted[0];
        const topSales = top.sales;
        const totalStaffSales = sorted.reduce((sum, s) => sum + s.sales, 0);

        if (totalStaffSales > 0 && (topSales / totalStaffSales) >= 0.5) {
          const sharePct = Math.round((topSales / totalStaffSales) * 100);
          observations.push({
            icon: '⚖️',
            type: 'warning',
            title: this.t('insights.diag.obs.concentrationTitle'),
            text: this.t('insights.diag.obs.concentrationText', { name: top.name, percent: sharePct })
          });
          recommendations.push(this.t('insights.diag.rec.concentration'));
        } else if (totalStaffSales > 0) {
          observations.push({
            icon: '🤝',
            type: 'success',
            title: this.t('insights.diag.obs.balanceTitle'),
            text: this.t('insights.diag.obs.balanceText')
          });
        }
      }

      // 4. توصية تكميلية للرن ريت (Run Rate)
      if (forecast && forecast.remainingDays > 0 && forecast.requiredDailyRate > 0) {
        if (forecast.runRateGap > 0) {
          recommendations.push(this.t('insights.diag.rec.runRateBehind', {
            required: this.formatSAR(forecast.requiredDailyRate),
            average: this.formatSAR(forecast.currentDailyAvg),
          }));
        } else {
          recommendations.push(this.t('insights.diag.rec.runRateAhead'));
        }
      }

      let summaryHeadline = '';
      if (todayPct >= 100) {
        summaryHeadline = this.t('insights.diag.headline.exceeded', { branch: branchName, percent: todayPct.toFixed(1) });
      } else if (todayPct >= 75) {
        summaryHeadline = this.t('insights.diag.headline.good', { branch: branchName, percent: todayPct.toFixed(1) });
      } else {
        summaryHeadline = this.t('insights.diag.headline.lag', { branch: branchName, percent: todayPct.toFixed(1) });
      }

      return {
        branchName,
        headline: summaryHeadline,
        observations,
        recommendations,
        todayPct: Number(todayPct.toFixed(1)),
        atv,
        upt
      };
    },

    // ================================================================
    //  ⭐ v25.0.0: مصفوفة أداء البائعين العادلة (Staff Performance Matrix)
    // ================================================================
    staffPerformanceMatrix() {
      const staffList = this.branchStaff && this.branchStaff.length > 0 ? this.branchStaff : (this.staff || []);
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      const topList = [];
      const improvedList = [];
      const coachingList = [];

      staffList.forEach(s => {
        const dayRec = this.dayData?.staffData?.[s.id] || {};
        const daySales = Number(dayRec.sales) || 0;
        const dayTarget = Number(dayRec.target) || 0;
        const dayPct = dayTarget > 0 ? (daySales / dayTarget) * 100 : (daySales > 0 ? 100 : 0);
        const isPresent = this.attendance[`${normDate}|${s.id}`] !== false;

        const [y, m] = normDate.split('-');
        const monthKey = `${y}-${m}`;
        const daysInMonth = new Date(Number(y), Number(m), 0).getDate();
        let monthSales = 0;
        let monthTarget = 0;
        let activeDays = 0;

        for (let d = 1; d <= daysInMonth; d++) {
          const dStr = `${monthKey}-${String(d).padStart(2, '0')}`;
          const r = this.daily?.[`${dStr}|${s.branchId}`]?.staffData?.[s.id];
          if (r) {
            const sVal = Number(r.sales) || 0;
            const tVal = Number(r.target) || 0;
            if (sVal > 0) activeDays++;
            monthSales += sVal;
            monthTarget += tVal;
          }
        }
        const monthPct = monthTarget > 0 ? (monthSales / monthTarget) * 100 : (monthSales > 0 ? 100 : 0);
        const effectivePct = monthTarget > 0 ? monthPct : dayPct;

        const member = {
          id: s.id,
          name: s.name,
          code: s.code || '',
          branchId: s.branchId,
          jobTitle: s.jobTitle || this.t('jobTitle.seller'),
          isPresent,
          daySales,
          dayTarget,
          dayPct: Number(dayPct.toFixed(1)),
          monthSales,
          monthTarget,
          monthPct: Number(monthPct.toFixed(1)),
          effectivePct: Number(effectivePct.toFixed(1)),
        };

        if (effectivePct >= 90) {
          member.bucket = 'top';
          member.badge = this.t('insights.matrix.badgeTop');
          member.badgeClass = 'matrix-badge-top';
          topList.push(member);
        } else if (effectivePct >= 70) {
          member.bucket = 'improved';
          member.badge = this.t('insights.matrix.badgeImproved');
          member.badgeClass = 'matrix-badge-improved';
          improvedList.push(member);
        } else {
          member.bucket = 'coaching';
          member.badge = this.t('insights.matrix.badgeCoaching');
          member.badgeClass = 'matrix-badge-coaching';
          coachingList.push(member);
        }
      });

      topList.sort((a, b) => b.effectivePct - a.effectivePct || b.monthSales - a.monthSales);
      improvedList.sort((a, b) => b.effectivePct - a.effectivePct || b.monthSales - a.monthSales);
      coachingList.sort((a, b) => a.effectivePct - b.effectivePct || a.monthSales - b.monthSales);

      let filteredItems = [];
      if (this.staffMatrixCategory === 'top') filteredItems = topList;
      else if (this.staffMatrixCategory === 'improved') filteredItems = improvedList;
      else if (this.staffMatrixCategory === 'coaching') filteredItems = coachingList;
      else filteredItems = [...topList, ...improvedList, ...coachingList];

      return {
        topList,
        improvedList,
        coachingList,
        filteredItems,
        counts: {
          all: staffList.length,
          top: topList.length,
          improved: improvedList.length,
          coaching: coachingList.length
        }
      };
    },

    // ================================================================
    //  ⭐ v25.3.18: مركز الذكاء الإحصائي (Statistical Intelligence Center)
    //  يستهلك المحرك الإحصائي المحلي الموحّد window.SAMXStatsEngine
    // ================================================================
    insightsDateRange() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const anchor = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.todayStr;
      const fallback = engine
        ? engine.getPresetRange('mtd', anchor)
        : { startDate: anchor, endDate: anchor };

      if (this.insightsPeriodPreset === 'custom') {
        const s = this.insightsCustomStart || fallback.startDate;
        const e = this.insightsCustomEnd || fallback.endDate;
        return s <= e ? { startDate: s, endDate: e } : { startDate: e, endDate: s };
      }

      return engine
        ? engine.getPresetRange(this.insightsPeriodPreset || 'mtd', anchor)
        : fallback;
    },

    statisticalIntelligence() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const range = this.insightsDateRange;
      // Track reactive inputs cleanly for Vue 3 dependency collection
      const _branchId = this.selectedBranchId;
      const _daily = this.daily;
      const _staff = this.staff;
      const _attendance = this.attendance;
      const _mBase = this.monthlyTargets;
      const _mHero = this.monthlyHeroesTargets;
      const _mChamp = this.monthlyChampionsTargets;
      const _branches = this.allowedBranches || [];
      const _today = this.selectedDate || this.todayStr;

      if (!engine || typeof engine.analyzePeriod !== 'function') {
        return null;
      }

      return engine.analyzePeriod({
        startDate: range.startDate,
        endDate: range.endDate,
        branchId: _branchId,
        branches: _branches,
        staff: _staff,
        daily: _daily,
        monthlyTargets: _mBase,
        monthlyHeroesTargets: _mHero,
        monthlyChampionsTargets: _mChamp,
        attendance: _attendance,
        preset: this.insightsPeriodPreset,
        todayStr: _today,
      });
    },

    whatIfSimulation() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const intel = this.statisticalIntelligence;
      if (!engine || !intel || typeof engine.simulateWhatIf !== 'function') return null;
      return engine.simulateWhatIf(
        {
          sales: intel.summary.sales,
          invoices: intel.summary.invoices,
          pieces: intel.summary.pieces,
          atv: intel.summary.atv,
          upt: intel.summary.upt,
          aur: intel.summary.aur,
          targets: intel.targets,
        },
        this.whatIfAdjustments
      );
    },

    // ⭐ v25.4.11: الوحدات التحليلية الأربع في مركز الذكاء الإحصائي (100% محلي)
    sicOperationalHealth() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const intel = this.statisticalIntelligence;
      if (!engine || !intel || typeof engine.computeOperationalHealthScore !== 'function') return null;
      return engine.computeOperationalHealthScore(intel);
    },

    sicPatternRadar() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const intel = this.statisticalIntelligence;
      if (!engine || !intel || typeof engine.computePatternRadar !== 'function') return null;
      return engine.computePatternRadar(intel);
    },

    sicExecutiveBrief() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const intel = this.statisticalIntelligence;
      if (!engine || !intel || typeof engine.computeExecutiveBrief !== 'function') return null;
      return engine.computeExecutiveBrief(intel, this.sicPatternRadar);
    },

    sicMonthEndWhatIf() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const intel = this.statisticalIntelligence;
      if (!engine || !intel || typeof engine.computeMonthEndWhatIf !== 'function') return null;
      return engine.computeMonthEndWhatIf(intel, this.monthEndSim);
    },

    // ================================================================
    //  ⭐ v25.3.19: تقرير أداء المعرض الشامل (Single Source: SAMXStatsEngine)
    // ================================================================
    periodReportResolvedBranchId() {
      const allowed = this.allowedBranches || [];
      if (allowed.length === 1) {
        return allowed[0].id;
      }
      if (this.reportBranchId && allowed.some(b => b.id === this.reportBranchId)) {
        return this.reportBranchId;
      }
      if (this.reportBranchId === '__all__' && allowed.length > 1) {
        return '';
      }
      if (this.selectedBranchId && allowed.some(b => b.id === this.selectedBranchId)) {
        return this.selectedBranchId;
      }
      return allowed.length > 0 ? allowed[0].id : '';
    },

    periodReportBranchObj() {
      const bId = this.periodReportResolvedBranchId;
      if (!bId) return null;
      return (this.allowedBranches || []).find(b => b.id === bId) || null;
    },

    periodReportDateRange() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const anchor = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.todayStr;
      const def = engine ? engine.getPresetRange('mtd', anchor) : { startDate: anchor, endDate: anchor };

      let s = this.reportStartDate || def.startDate;
      let e = this.reportEndDate || def.endDate;
      if (s && e && s > e) {
        return { startDate: e, endDate: s };
      }
      return { startDate: s || anchor, endDate: e || anchor };
    },

    periodReportAnalysis() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      if (!engine || typeof engine.analyzePeriod !== 'function') return null;

      const range = this.periodReportDateRange;
      const _branchId = this.periodReportResolvedBranchId;
      const _branches = this.allowedBranches || [];
      const _staff = this.staff;
      const _rawDaily = this.daily || {};
      // ⭐ v25.4.18: خصم مرتجع الفروع الأخرى عبر نسخة سطحية دون تعديل libs/stats-engine.js
      let _daily = _rawDaily;
      let hasExtReturn = false;
      for (const dk of Object.keys(_rawDaily)) {
        const rec = _rawDaily[dk];
        if (rec && (Number(rec.externalReturn) || 0) < 0) {
          if (!hasExtReturn) {
            _daily = { ..._rawDaily };
            hasExtReturn = true;
          }
          _daily[dk] = {
            ...rec,
            manualExtra: (Number(rec.manualExtra) || 0) + Math.min(0, Number(rec.externalReturn) || 0),
          };
        }
      }
      const _mBase = this.monthlyTargets;
      const _mHero = this.monthlyHeroesTargets;
      const _mChamp = this.monthlyChampionsTargets;
      const _attendance = this.attendance;
      const _today = this.selectedDate || this.todayStr;

      return engine.analyzePeriod({
        startDate: range.startDate,
        endDate: range.endDate,
        branchId: _branchId,
        branches: _branches,
        staff: _staff,
        daily: _daily,
        monthlyTargets: _mBase,
        monthlyHeroesTargets: _mHero,
        monthlyChampionsTargets: _mChamp,
        attendance: _attendance,
        preset: this.reportPreset,
        todayStr: _today,
      });
    },

    periodReportExternalReturnTotal() {
      const range = this.periodReportDateRange;
      if (!range || !range.startDate || !range.endDate || !this.daily) return 0;
      const resolvedBranch = this.periodReportResolvedBranchId;
      const allowedIds = new Set((this.allowedBranches || []).map(b => String(b.id || '').trim()));
      let sum = 0;
      for (const [k, rec] of Object.entries(this.daily)) {
        if (!rec || typeof rec !== 'object') continue;
        const ext = Number(rec.externalReturn) || 0;
        if (ext >= 0) continue;
        const parsed = typeof parseDailyKey === 'function' ? parseDailyKey(k) : null;
        if (!parsed || !parsed.normDate || !parsed.branchId) continue;
        if (parsed.normDate < range.startDate || parsed.normDate > range.endDate) continue;
        if (resolvedBranch && resolvedBranch !== 'ALL') {
          if (parsed.branchId !== String(resolvedBranch).trim()) continue;
        } else if (allowedIds.size > 0 && !allowedIds.has(parsed.branchId)) {
          continue;
        }
        sum += ext;
      }
      return Math.round(sum * 100) / 100;
    },

    posOcrOffDayStaffOptions() {
      return (this.branchStaff || []).filter(s => s && !this.isPresent(s.id));
    },

    posOcrDiffInfo() {
      if (!this.posOcrResult) return { status: 'unknown', branchNetSales: null, performersSum: 0, diff: null };
      return reconcilePosOcrDiff(this.posOcrResult.branchNetSales, this.posOcrRows);
    },

    posOcrDateMismatch() {
      const ocrDate = this.posOcrResult?.reportDate || '';
      const selDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      return Boolean(ocrDate && selDate && ocrDate !== selDate);
    },

    periodReportSingleMonthRef() {
      const analysis = this.periodReportAnalysis;
      if (!analysis || !analysis.period) return null;
      const start = analysis.period.startDate || '';
      const end = analysis.period.endDate || '';
      if (!start || !end || start.slice(0, 7) !== end.slice(0, 7)) return null;

      const monthKey = start.slice(0, 7);
      const allowed = this.allowedBranches || [];
      const branchId = this.periodReportResolvedBranchId;
      const branchIds = branchId ? [branchId] : allowed.map(b => b.id).filter(Boolean);
      const mt = this.monthlyTargets || {};
      let fullMonthBasicTarget = 0;

      for (const bId of branchIds) {
        let v = Number(mt[`${monthKey}|${bId}`]) || 0;
        if (v <= 0) v = Number(mt[`${bId}|${monthKey}`]) || 0;
        if (v <= 0) {
          for (const k of Object.keys(mt)) {
            if (k.includes(monthKey) && k.includes(bId)) {
              const cand = Number(mt[k]) || 0;
              if (cand > 0) { v = cand; break; }
            }
          }
        }
        fullMonthBasicTarget += v;
      }

      if (fullMonthBasicTarget <= 0) return null;
      const pct = Math.round((analysis.summary.sales / fullMonthBasicTarget) * 1000) / 10;
      return {
        monthKey,
        target: Math.round(fullMonthBasicTarget),
        pct,
      };
    },

    periodReportClosingPlan() {
      const analysis = this.periodReportAnalysis;
      if (!analysis || !analysis.period) return null;
      const start = String(analysis.period.startDate || '');
      const end = String(analysis.period.endDate || '');
      if (!end || end.length < 10) return null;
      const endMonthKey = end.slice(0, 7);
      const isSingleMonth = !!(start && start.slice(0, 7) === endMonthKey);

      const allowed = this.allowedBranches || [];
      const branchId = this.periodReportResolvedBranchId;
      const branchIds = branchId ? [branchId] : allowed.map(b => b.id).filter(Boolean);
      const mt = this.monthlyTargets || {};
      let monthBasicTarget = 0;
      for (const bId of branchIds) {
        let v = Number(mt[`${endMonthKey}|${bId}`]) || 0;
        if (v <= 0) v = Number(mt[`${bId}|${endMonthKey}`]) || 0;
        if (v <= 0) {
          for (const k of Object.keys(mt)) {
            if (k.includes(endMonthKey) && k.includes(bId)) {
              const cand = Number(mt[k]) || 0;
              if (cand > 0) { v = cand; break; }
            }
          }
        }
        monthBasicTarget += v;
      }

      if (monthBasicTarget <= 0) return null;

      let monthSales = 0;
      let recordedDaysInMonth = 0;
      if (isSingleMonth) {
        monthSales = Number(analysis.summary?.sales) || 0;
        recordedDaysInMonth = Number(analysis.period?.recordedDays) || 0;
      } else {
        const series = Array.isArray(analysis.dailySeries) ? analysis.dailySeries : [];
        for (const d of series) {
          if (d && String(d.date || '').startsWith(endMonthKey)) {
            monthSales += Number(d.sales) || 0;
            if (d.recorded && (Number(d.sales) > 0 || Number(d.invoices) > 0)) {
              recordedDaysInMonth++;
            }
          }
        }
      }

      const plan = computeMonthlyClosingPlan({
        monthKey: endMonthKey,
        monthBasicTarget,
        monthSales,
        endDay: Number(end.slice(8, 10)),
        recordedDaysInMonth,
      });
      if (!plan) return null;
      return {
        ...plan,
        monthLabel: this.formatPeriodMonthName(endMonthKey),
        isMultiMonth: !isSingleMonth,
      };
    },

    periodReportTargetRows() {
      const analysis = this.periodReportAnalysis;
      if (!analysis || !analysis.targets) return [];
      const tiers = [
        { key: 'basic', labelKey: 'pr.targets.basic', toneClass: 'tier-basic', data: analysis.targets.basic },
        { key: 'challenge', labelKey: 'pr.targets.challenge', toneClass: 'tier-challenge', data: analysis.targets.challenge },
        { key: 'champions', labelKey: 'pr.targets.champions', toneClass: 'tier-champions', data: analysis.targets.champions },
      ];
      return tiers.map((item) => {
        const d = item.data || { target: 0, actual: 0, diff: 0, deficit: 0, surplus: 0, achievementPct: 0, reached: false };
        const hasTarget = d.target > 0;
        const pct = hasTarget ? Number(d.achievementPct || 0) : 0;
        const statusTone = !hasTarget ? 'muted' : (d.diff >= 0 ? 'surplus' : (pct >= 75 ? 'warn' : 'deficit'));
        return {
          key: item.key,
          label: this.t(item.labelKey),
          toneClass: item.toneClass,
          hasTarget,
          target: d.target,
          actual: d.actual,
          diff: d.diff,
          surplus: d.surplus,
          deficit: d.deficit,
          pct,
          barWidth: hasTarget ? Math.min(100, Math.max(0, pct)) : 0,
          statusTone,
        };
      });
    },

    periodReportStaffRows() {
      const analysis = this.periodReportAnalysis;
      if (!analysis || !analysis.staff) return [];
      const members = Array.isArray(analysis.staff.members) ? analysis.staff.members : [];
      const totalDays = analysis.period?.totalDays || 0;
      const branchSales = Math.max(0, Number(analysis.summary?.sales) || 0);
      const staffSalesTotal = Math.max(0, Number(analysis.staff?.totalStaffSales) || 0);
      const shareBase = branchSales > 0 ? branchSales : staffSalesTotal;
      const dailySeries = Array.isArray(analysis.dailySeries) ? analysis.dailySeries : [];
      const activeDates = dailySeries.filter(d => d.recorded).map(d => d.date);
      const att = this.attendance || {};

      // Compute triple-badge winners across all members fairly (one person may earn multiple badges)
      const enriched = members.map((m) => {
        let absentDays = 0;
        for (let i = 0; i < activeDates.length; i++) {
          if (att[`${activeDates[i]}|${m.id}`] === false) {
            absentDays++;
          }
        }
        const worked = Number(m.workingDays) || 0;
        const sales = Number(m.sales) || 0;
        const offDays = Math.max(absentDays, Math.max(0, totalDays - worked));
        const pct = Number(m.achievementPct || 0);
        const dailyProd = worked > 0 ? Math.round(sales / worked) : 0;
        const sharePct = shareBase > 0 ? Math.round((sales / shareBase) * 1000) / 10 : 0;
        const statusTone = worked === 0 && sales === 0
          ? 'inactive'
          : (m.target > 0 ? (m.diff >= 0 ? 'surplus' : (pct >= 80 ? 'warn' : 'deficit')) : 'neutral');
        return {
          ...m,
          workingDays: worked,
          totalPeriodDays: totalDays,
          absentDays,
          offDays,
          dailyProd,
          sharePct,
          statusTone,
        };
      });

      const hasAnyQualityInPeriod = Boolean(analysis.staff.hasQualityData)
        && enriched.some(m => m.weightedATV !== null || m.weightedUPT !== null);
      const hasTopQualityWinner = hasAnyQualityInPeriod && enriched.some(m => m.isTopQuality);

      const maxSales = enriched.reduce((mx, m) => Math.max(mx, Number(m.sales) || 0), 0);
      const maxAch = enriched.reduce((mx, m) => (m.sales > 0 && m.target > 0 ? Math.max(mx, Number(m.achievementPct) || 0) : mx), 0);
      const maxProd = enriched.reduce((mx, m) => (m.sales > 0 && m.workingDays > 0 ? Math.max(mx, m.dailyProd) : mx), 0);

      const badged = enriched.map((m) => {
        const isTopSales = maxSales > 0 && (Number(m.sales) || 0) === maxSales;
        const isTopAchiever = maxAch > 0 && m.sales > 0 && m.target > 0 && (Number(m.achievementPct) || 0) === maxAch;
        const isTopProductivity = !hasTopQualityWinner && maxProd > 0 && m.sales > 0 && m.workingDays > 0 && m.dailyProd === maxProd;
        const isTopQuality = hasTopQualityWinner && Boolean(m.isTopQuality);
        const badges = [];
        if (isTopSales) badges.push({ key: 'sales', icon: '★', label: this.t('pr.staff.badge.sales'), cls: 'badge-sales' });
        if (isTopAchiever) badges.push({ key: 'ach', icon: '🎯', label: this.t('pr.staff.badge.ach'), cls: 'badge-ach' });
        if (isTopQuality) {
          badges.push({ key: 'quality', icon: '💎', label: this.t('pr.staff.badge.quality'), cls: 'badge-quality' });
        } else if (isTopProductivity) {
          badges.push({ key: 'prod', icon: '💎', label: this.t('pr.staff.badge.prod'), cls: 'badge-prod' });
        }
        return {
          ...m,
          isTopSeller: isTopSales,
          isTopAchiever,
          isTopProductivity,
          isTopQuality,
          badges,
        };
      });

      const sortKey = this.reportStaffSortKey || 'sales';
      const dirMul = this.reportStaffSortDir === 'asc' ? 1 : -1;
      badged.sort((a, b) => {
        if (sortKey === 'atv' || sortKey === 'upt') {
          const prop = sortKey === 'atv' ? 'weightedATV' : 'weightedUPT';
          const na = a[prop] !== null && a[prop] !== undefined && Number.isFinite(Number(a[prop])) ? Number(a[prop]) : null;
          const nb = b[prop] !== null && b[prop] !== undefined && Number.isFinite(Number(b[prop])) ? Number(b[prop]) : null;
          if (na === null && nb === null) return (Number(b.sales) || 0) - (Number(a.sales) || 0);
          if (na === null) return 1;
          if (nb === null) return -1;
          return (na - nb) * dirMul || (Number(b.sales) || 0) - (Number(a.sales) || 0);
        }
        let va = 0;
        let vb = 0;
        if (sortKey === 'achievement') {
          va = a.target > 0 ? Number(a.achievementPct) || 0 : -1;
          vb = b.target > 0 ? Number(b.achievementPct) || 0 : -1;
        } else if (sortKey === 'dailyProd') {
          va = a.dailyProd || 0;
          vb = b.dailyProd || 0;
        } else if (sortKey === 'attendance') {
          va = a.workingDays || 0;
          vb = b.workingDays || 0;
        } else {
          va = Number(a.sales) || 0;
          vb = Number(b.sales) || 0;
        }
        return (va - vb) * dirMul || (Number(b.sales) || 0) - (Number(a.sales) || 0);
      });

      return badged.map((m, idx) => ({ ...m, rank: idx + 1 }));
    },

    periodReportHasQualityData() {
      const analysis = this.periodReportAnalysis;
      return Boolean(analysis && analysis.staff && analysis.staff.hasQualityData);
    },

    periodReportTeamTotals() {
      const analysis = this.periodReportAnalysis;
      if (!analysis) {
        return { sales: 0, avgDailySales: 0, target: 0, diff: 0, pct: 0, unassignedExtra: 0 };
      }
      const branchSales = analysis.summary.sales || 0;
      const avgDailySales = Math.round(Number(analysis.summary.avgDailySales) || 0);
      const staffSales = analysis.staff?.totalStaffSales || 0;
      const unassignedExtra = Math.max(0, branchSales - staffSales);
      const basicTarget = analysis.targets?.basic?.target || 0;
      const sumStaffTarget = (analysis.staff?.members || []).reduce((s, m) => s + (Number(m.target) || 0), 0);
      const effectiveTarget = basicTarget > 0 ? basicTarget : sumStaffTarget;
      const diff = branchSales - effectiveTarget;
      const pct = effectiveTarget > 0 ? Math.round((branchSales / effectiveTarget) * 1000) / 10 : 0;
      return {
        sales: branchSales,
        avgDailySales,
        target: Math.round(effectiveTarget),
        diff: Math.round(diff),
        pct,
        unassignedExtra: Math.round(unassignedExtra),
      };
    },

    periodReportOpHealth() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const analysis = this.periodReportAnalysis;
      if (!analysis || !engine || typeof engine.computeOperationalHealthScore !== 'function') return null;
      return engine.computeOperationalHealthScore(analysis);
    },

    periodReportPatternRadar() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const analysis = this.periodReportAnalysis;
      if (!analysis || !engine || typeof engine.computePatternRadar !== 'function') return null;
      return engine.computePatternRadar(analysis);
    },

    periodReportExecBrief() {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const analysis = this.periodReportAnalysis;
      if (!analysis || !engine || typeof engine.computeExecutiveBrief !== 'function') return null;
      return engine.computeExecutiveBrief(analysis, this.periodReportPatternRadar);
    },

    periodReportRadarAlert() {
      const analysis = this.periodReportAnalysis;
      const rad = this.periodReportPatternRadar;
      if (!analysis || !rad) return { isAlert: false, text: this.t('pr.stats.radarClear') };
      if (rad.qualityBleed && rad.qualityBleed.status === 'alert') {
        return { isAlert: true, text: this.radarQualityBleedText(rad) };
      }
      if (rad.staffQualityBleed && rad.staffQualityBleed.status === 'alert') {
        return { isAlert: true, text: this.radarStaffBleedText(rad) };
      }
      if (analysis.momentum && analysis.momentum.earlySlowdownWarning) {
        return {
          isAlert: true,
          text: this.t('pr.stats.slowdownBadge', '', { dropPct: analysis.momentum.slowdownDropPct }),
        };
      }
      if (rad.concentration && rad.concentration.status === 'alert') {
        return { isAlert: true, text: this.radarConcentrationText(rad) };
      }
      if (rad.weakestDay && rad.weakestDay.status === 'alert') {
        return { isAlert: true, text: this.radarWeakDayText(rad) };
      }
      return { isAlert: false, text: this.t('pr.stats.radarClear') };
    },

    periodReportTopRecs() {
      const analysis = this.periodReportAnalysis;
      if (!analysis || !Array.isArray(analysis.recommendations)) return [];
      return analysis.recommendations.slice(0, 4);
    },

    periodReportRecPairs() {
      const recs = this.periodReportTopRecs || [];
      const pairs = [];
      for (let i = 0; i < recs.length; i += 2) {
        pairs.push([recs[i], recs[i + 1] || null]);
      }
      return pairs;
    },

    periodReportHasPrevious() {
      const dr = this.periodReportAnalysis?.drivers;
      return !!(dr && dr.hasPrevious && dr.salesGrowthPct !== null);
    },

    periodReportHasDriversComparison() {
      const dr = this.periodReportAnalysis?.drivers;
      return !!(dr && dr.hasPrevious);
    },

    // ================================================================
    //  ⭐ v25.1.0: مركز المساعدة والدليل الحي التفاعلي (Computed Properties)
    // ================================================================
    hasUnreadHelpUpdate() {
      return !this.lastReadHelpVersion || this.lastReadHelpVersion !== APP_VERSION;
    },

    isHelpRestrictedUser() {
      if (!this.currentUser) return true;
      if (this.currentUser.role === 'admin') return false;
      if (this.currentUser.role === 'viewer') return true;
      const u = Array.isArray(this.users) ? this.users.find(x => x.id === this.currentUser.id) : null;
      if (u && u.permissions && u.permissions.enterDailySales === false) return true;
      return false;
    },

    helpUserRoleLabel() {
      if (!this.currentUser) return '';
      return this.roleLabel(this.currentUser.role);
    },

    helpQuickKeywords() {
      return this.currentLang === 'ar'
        ? SAMX_HELP_CENTER.quickKeywords.ar
        : SAMX_HELP_CENTER.quickKeywords.en;
    },

    helpCenterCategories() {
      const isAr = this.currentLang === 'ar';
      const restricted = this.isHelpRestrictedUser;
      return SAMX_HELP_CENTER.categories.map(cat => {
        const visibleTopics = (cat.topics || []).filter(t => !(t.requiresEntry && restricted));
        return {
          id: cat.id,
          icon: cat.icon,
          title: isAr ? cat.title.ar : cat.title.en,
          subtitle: cat.subtitle ? (isAr ? cat.subtitle.ar : cat.subtitle.en) : '',
          desc: isAr ? cat.desc.ar : cat.desc.en,
          topicsCount: visibleTopics.length,
          hasVisualCropCard: cat.id === 'routine',
          hasAtvFairnessCallout: Boolean(cat.hasAtvFairnessCallout),
          hasSystemHealthCard: Boolean(cat.hasSystemHealthCard),
        };
      });
    },

    activeHelpCategory() {
      return SAMX_HELP_CENTER.categories.find(c => c.id === this.helpCenterTab) || SAMX_HELP_CENTER.categories[0];
    },

    filteredHelpTopics() {
      const isAr = this.currentLang === 'ar';
      const q = (this.helpCenterSearch || '').trim().toLowerCase();
      const restricted = this.isHelpRestrictedUser;
      const mapTopic = (cat, t) => ({
        ...t,
        categoryId: cat.id,
        categoryTitle: isAr ? cat.title.ar : cat.title.en,
        categoryIcon: cat.icon,
        displayTitle: isAr ? t.title.ar : t.title.en,
        displayContent: isAr ? t.content.ar : t.content.en,
        displayFormula: t.formula || t.formulaAr ? (isAr ? (t.formulaAr || t.formula) : (t.formula || t.formulaAr)) : '',
        displayExample: t.example ? (isAr ? t.example.ar : t.example.en) : '',
        displayTip: t.tips ? (isAr ? t.tips.ar : t.tips.en) : '',
        displayComparison: t.comparison ? {
          rightTitle: isAr ? t.comparison.rightTitle.ar : t.comparison.rightTitle.en,
          rightPoints: isAr ? t.comparison.rightPoints.ar : t.comparison.rightPoints.en,
          altTitle: isAr ? t.comparison.altTitle.ar : t.comparison.altTitle.en,
          altPoints: isAr ? t.comparison.altPoints.ar : t.comparison.altPoints.en,
        } : null,
      });

      if (!q) {
        const cat = this.activeHelpCategory;
        if (!cat) return [];
        return (cat.topics || [])
          .filter(t => !(t.requiresEntry && restricted))
          .map(t => mapTopic(cat, t));
      }

      const results = [];
      SAMX_HELP_CENTER.categories.forEach(cat => {
        (cat.topics || []).forEach(t => {
          if (t.requiresEntry && restricted) return;
          const mapped = mapTopic(cat, t);
          const compText = mapped.displayComparison
            ? `${mapped.displayComparison.rightTitle} ${mapped.displayComparison.rightPoints.join(' ')} ${mapped.displayComparison.altTitle} ${mapped.displayComparison.altPoints.join(' ')}`
            : '';
          const tags = Array.isArray(t.tags) ? t.tags.join(' ') : '';
          const fullSearchText = `${mapped.displayTitle} ${mapped.displayContent} ${mapped.displayExample} ${mapped.displayTip} ${mapped.displayFormula} ${compText} ${tags} ${t.badge || ''} ${mapped.categoryTitle}`.toLowerCase();
          if (fullSearchText.includes(q)) {
            results.push(mapped);
          }
        });
      });
      return results;
    },

    helpHealthStatusLabel() {
      const map = {
        idle: this.t('helpUi.health.statusIdle'),
        checking: this.t('helpUi.health.statusChecking'),
        online: this.t('helpUi.health.statusOnline'),
        offline: this.t('helpUi.health.statusOffline'),
        error: this.t('helpUi.health.statusError'),
      };
      return map[this.helpHealthStatus] || map.idle;
    },

    monthlyTargetKeyBase() {
      const bId = this.selectedBranchId || this.monthlyBranchId;
      const m = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                localMonthStr();
      return bId && m ? `${m}|${bId}` : null;
    },
    monthlyBaseTarget: {
      get() {
        const bId = this.selectedBranchId || this.monthlyBranchId;
        const m = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                  (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                  localMonthStr();
        if (!bId || !m) return 0;
        const key = `${m}|${bId}`;
        if (this.monthlyTargets && Number(this.monthlyTargets[key]) > 0) {
          return Math.round(Number(this.monthlyTargets[key]));
        }
        if (this.monthlyTargets) {
          for (const [k, v] of Object.entries(this.monthlyTargets)) {
            const parts = k.split('|');
            if (parts[0] === m && String(parts[1]).trim() === String(bId).trim() && Number(v) > 0) {
              return Math.round(Number(v));
            }
          }
        }
        return Math.round(Number(this.branchMonthlyTargetTotal) || 0);
      },
      set(val) {
        if (!this.monthlyTargetKeyBase) return;
        if (!this.monthlyTargets) this.monthlyTargets = {};
        this.monthlyTargets[this.monthlyTargetKeyBase] = Math.round(Number(val) || 0);
      },
    },
    monthlyHeroesTarget: {
      get() {
        const bId = this.selectedBranchId || this.monthlyBranchId;
        const m = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                  (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                  localMonthStr();
        if (!bId || !m) return 0;
        const key = `${m}|${bId}`;
        if (this.monthlyHeroesTargets && Number(this.monthlyHeroesTargets[key]) > 0) {
          return Math.round(Number(this.monthlyHeroesTargets[key]));
        }
        if (this.monthlyHeroesTargets) {
          for (const [k, v] of Object.entries(this.monthlyHeroesTargets)) {
            const parts = k.split('|');
            if (parts[0] === m && String(parts[1]).trim() === String(bId).trim() && Number(v) > 0) {
              return Math.round(Number(v));
            }
          }
        }
        return 0;
      },
      set(val) {
        if (!this.monthlyTargetKeyBase) return;
        if (!this.monthlyHeroesTargets) this.monthlyHeroesTargets = {};
        this.monthlyHeroesTargets[this.monthlyTargetKeyBase] = Math.round(Number(val) || 0);
      },
    },
    monthlyChampionsTarget: {
      get() {
        const bId = this.selectedBranchId || this.monthlyBranchId;
        const m = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                  (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                  localMonthStr();
        if (!bId || !m) return 0;
        const key = `${m}|${bId}`;
        if (this.monthlyChampionsTargets && Number(this.monthlyChampionsTargets[key]) > 0) {
          return Math.round(Number(this.monthlyChampionsTargets[key]));
        }
        if (this.monthlyChampionsTargets) {
          for (const [k, v] of Object.entries(this.monthlyChampionsTargets)) {
            const parts = k.split('|');
            if (parts[0] === m && String(parts[1]).trim() === String(bId).trim() && Number(v) > 0) {
              return Math.round(Number(v));
            }
          }
        }
        return 0;
      },
      set(val) {
        if (!this.monthlyTargetKeyBase) return;
        if (!this.monthlyChampionsTargets) this.monthlyChampionsTargets = {};
        this.monthlyChampionsTargets[this.monthlyTargetKeyBase] = Math.round(Number(val) || 0);
      },
    },
    monthlyDays() {
      const targetBranchId = this.selectedBranchId || this.monthlyBranchId;
      if (!targetBranchId) return [];
      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                          (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                          localMonthStr();
      const [y, m] = targetMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const dayKeys = ['days.sun','days.mon','days.tue','days.wed','days.thu','days.fri','days.sat'];
      const todayKey = this.todayStr;
      const arr = [];
      let cumulative = 0;
      const normSelectedDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;

      for (let day = 1; day <= daysInMonth; day++) {
        const dayNum = String(day).padStart(2, '0');
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${dayNum}`;
        let d = null;
        if (typeof this.getDayRecord === 'function') {
          d = this.getDayRecord(dateStr, targetBranchId, false);
        } else if (this.daily) {
          d = this.daily[`${dateStr}|${targetBranchId}`];
        }
        if (!d) d = { baseTarget: 0, heroesTarget: 0, championsTarget: 0, staffData: {}, manualExtra: 0, invoices: 0, pieces: 0 };

        let staffSales = 0;
        if (d.staffData && typeof d.staffData === 'object') {
          Object.values(d.staffData).forEach(item => {
            staffSales += (Number(item?.sales) || 0);
          });
        }
        let sales = Math.round(staffSales + (Number(d.manualExtra) || 0) + Math.min(0, Number(d.externalReturn) || 0));
        if (sales === 0 && Number(d.sales) > 0) sales = Math.round(Number(d.sales));

        // إذا كان هذا اليوم هو اليوم المختار واليوم الحالي وله مبيعات معروضة مباشرة
        if (dateStr === normSelectedDate && typeof this.branchSales === 'number' && this.branchSales > 0 && sales === 0) {
          sales = Math.round(this.branchSales);
        }

        const baseT = Math.round(Number(d.baseTarget) || 0);
        const heroesT = Math.round(Number(d.heroesTarget) || 0);
        const championsT = Math.round(Number(d.championsTarget) || 0);
        let invoices = Math.round(Number(d.invoices) || 0);
        let pieces = Math.round(Number(d.pieces) || 0);

        if (dateStr === normSelectedDate) {
          if (invoices === 0 && this.branchInvoices > 0) invoices = this.branchInvoices;
          if (pieces === 0 && this.branchPieces > 0) pieces = this.branchPieces;
        }

        const atv = invoices > 0 ? Math.round(sales / invoices) : 0;
        const upt = invoices > 0 ? Number((pieces / invoices).toFixed(2)) : 0;

        cumulative += sales;
        const dt = new Date(y, m - 1, day);
        const dayName = this.t(dayKeys[dt.getDay()]);

        arr.push({
          date: dateStr,
          dayNum,
          dayName,
          sales,
          baseTarget: baseT,
          heroesTarget: heroesT,
          championsTarget: championsT,
          invoices,
          pieces,
          atv,
          upt,
          basePct: baseT > 0 ? (sales / baseT) * 100 : 0,
          heroesPct: heroesT > 0 ? (sales / heroesT) * 100 : 0,
          championsPct: championsT > 0 ? (sales / championsT) * 100 : 0,
          cumulative,
          isToday: dateStr === todayKey,
        });
      }
      return arr;
    },
    monthlyDaysWithSales() { return this.monthlyDays.filter(d => d.sales > 0).length; },
    monthlySummary() {
      const days = this.monthlyDays;
      let totalSales = Math.round(days.reduce((s, d) => s + (Number(d.sales) || 0), 0));
      if (totalSales === 0 && this.kpiMonthlySummary && this.kpiMonthlySummary.sales > 0) {
        totalSales = this.kpiMonthlySummary.sales;
      }
      if (totalSales === 0 && this.branchMtdSalesTotal > 0) {
        totalSales = this.branchMtdSalesTotal;
      }
      const baseT = Math.round(this.monthlyBaseTarget);
      const heroesT = Math.round(this.monthlyHeroesTarget);
      const championsT = Math.round(this.monthlyChampionsTarget);
      return {
        totalSales,
        basePct: baseT > 0 ? (totalSales / baseT) * 100 : 0,
        heroesPct: heroesT > 0 ? (totalSales / heroesT) * 100 : 0,
        championsPct: championsT > 0 ? (totalSales / championsT) * 100 : 0,
      };
    },
    monthlyForecast() {
      const targetBranchId = this.selectedBranchId || this.monthlyBranchId;
      if (!targetBranchId) {
        return {
          available: false, totalSales: 0, daysPassed: 0, daysRemaining: 0,
          avgDaily: 0, forecastSales: 0, target: 0, forecastPct: 0,
          willAchieve: false, gap: 0, requiredDaily: 0,
          status: 'unavailable', statusColor: '#94a3b8',
          statusBg: 'rgba(148,163,184,.15)', statusBorder: 'rgba(148,163,184,.3)',
          statusLabel: this.t('monthly.forecast.status.unavailable'), statusIcon: '❓', confidence: 'low',
        };
      }
      const days = this.monthlyDays;
      if (!days.length) return { available: false };

      const targetMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.monthlyMonth) : extractYearMonth(this.monthlyMonth)) ||
                          (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(this.selectedDate) : extractYearMonth(this.selectedDate)) ||
                          localMonthStr();
      const [y, m] = targetMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const todayStr = this.todayStr;
      const isCurrentMonth = todayStr.slice(0, 7) === targetMonth;
      const totalSales = days.reduce((s, d) => s + d.sales, 0);
      const activeDays = days.filter(d => d.sales > 0).length;
      let daysPassed;
      if (isCurrentMonth) daysPassed = parseInt(todayStr.slice(8, 10));
      else daysPassed = daysInMonth;
      const daysRemaining = Math.max(0, daysInMonth - daysPassed);
      const avgDaily = activeDays > 0 ? totalSales / activeDays : 0;
      const forecastSales = totalSales + (avgDaily * daysRemaining);
      const target = Number(this.monthlyBaseTarget) || 0;
      const forecastPct = target > 0 ? (forecastSales / target) * 100 : 0;
      const gap = Math.max(0, target - totalSales);
      const requiredDaily = daysRemaining > 0 ? gap / daysRemaining : 0;

      let status, statusColor, statusBg, statusBorder, statusLabel, statusIcon;
      if (totalSales === 0 && activeDays === 0) {
        status = 'no-data'; statusColor = '#94a3b8'; statusBg = 'rgba(148,163,184,.15)'; statusBorder = 'rgba(148,163,184,.3)'; statusLabel = this.t('monthly.forecast.status.noData'); statusIcon = '📝';
      } else if (forecastPct >= 110) {
        status = 'excellent'; statusColor = '#6ee7b7'; statusBg = 'rgba(16,185,129,.15)'; statusBorder = 'rgba(16,185,129,.4)'; statusLabel = this.t('monthly.forecast.status.excellent'); statusIcon = '🌟';
      } else if (forecastPct >= 100) {
        status = 'achieving'; statusColor = '#34d399'; statusBg = 'rgba(16,185,129,.15)'; statusBorder = 'rgba(16,185,129,.4)'; statusLabel = this.t('monthly.forecast.status.achieving'); statusIcon = '✅';
      } else if (forecastPct >= 85) {
        status = 'close'; statusColor = '#fcd34d'; statusBg = 'rgba(245,158,11,.15)'; statusBorder = 'rgba(245,158,11,.4)'; statusLabel = this.t('monthly.forecast.status.close'); statusIcon = '⚠️';
      } else if (forecastPct >= 60) {
        status = 'risky'; statusColor = '#fb923c'; statusBg = 'rgba(249,115,22,.15)'; statusBorder = 'rgba(249,115,22,.4)'; statusLabel = this.t('monthly.forecast.status.risky'); statusIcon = '🚨';
      } else {
        status = 'critical'; statusColor = '#fda4af'; statusBg = 'rgba(244,63,94,.15)'; statusBorder = 'rgba(244,63,94,.4)'; statusLabel = this.t('monthly.forecast.status.critical'); statusIcon = '🔴';
      }
      let confidence = 'low';
      if (activeDays >= 15) confidence = 'high';
      else if (activeDays >= 7) confidence = 'medium';

      return {
        available: true, totalSales, daysPassed, daysRemaining, daysInMonth,
        activeDays, avgDaily, forecastSales, target, forecastPct,
        willAchieve: forecastPct >= 100, gap, requiredDaily,
        status, statusColor, statusBg, statusBorder, statusLabel, statusIcon,
        confidence, isCurrentMonth,
      };
    },

    distBaseSum() { return this.distDays.reduce((s, d) => s + (Number(d.base) || 0), 0); },
    distHeroesSum() { return this.distDays.reduce((s, d) => s + (Number(d.heroes) || 0), 0); },
    distChampionsSum() { return this.distDays.reduce((s, d) => s + (Number(d.champions) || 0), 0); },
    distBaseMatches() {
      const t = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'base');
      return Math.abs(this.distBaseSum - t) < 1;
    },
    distHeroesMatches() {
      const t = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'heroes');
      return Math.abs(this.distHeroesSum - t) < 1;
    },
    distChampionsMatches() {
      const t = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'champions');
      return Math.abs(this.distChampionsSum - t) < 1;
    },

    availableYears() {
      return buildYoYAvailableYears(new Date().getFullYear(), this.daily, this.yoyManualTotals);
    },
    canUseYoYAllBranches() {
      return Array.isArray(this.allowedBranches) && this.allowedBranches.length > 1;
    },
    isYoYAllBranches() {
      return this.yoyBranchId === YOY_ALL_BRANCHES_ID && this.canUseYoYAllBranches;
    },
    yoyTargetBranchIds() {
      const allowed = this.allowedBranches || [];
      if (!this.yoyBranchId) return [];
      if (this.isYoYAllBranches) return allowed.map(b => String(b.id || '').trim()).filter(Boolean);
      const single = String(this.yoyBranchId).trim();
      return allowed.some(b => String(b.id || '').trim() === single) ? [single] : [];
    },
    yoyBranchDisplayName() {
      if (this.isYoYAllBranches) return this.t('yoy.filter.allBranches');
      const b = (this.branches || []).find(x => x.id === this.yoyBranchId);
      return b ? b.name : this.yoyBranchId;
    },
    yoyNormalizedYears() {
      return normalizeYoYSelectedYears(this.yoySelectedYears, this.yoyYear);
    },
    yoyPrimaryYear() {
      return this.yoyNormalizedYears[0];
    },
    yoyEffectiveBaseYear() {
      return resolveYoYBaseYear(this.yoyNormalizedYears, this.yoyBaseYear);
    },
    yoyBaseYearOptions() {
      const primary = this.yoyPrimaryYear;
      return this.yoyNormalizedYears.filter(y => y !== primary);
    },
    yoyShowSparkline() {
      return this.yoyNormalizedYears.length >= 3;
    },
    yoyDailyStatsIndex() {
      const branchSet = new Set(this.yoyTargetBranchIds);
      const result = {
        byBranchMonth: Object.create(null), // key: `${y}|${m}|${branchId}` -> { total, days: Set }
        byMonthAll: Object.create(null),    // key: `${y}|${m}` -> { total, days: Set }
        ytdDailyByBranch: Object.create(null), // key: `${y}|${branchId}` -> { total, currentMonthDaily }
      };
      if (!branchSet.size || !this.daily || typeof this.daily !== 'object') return result;

      const ref = new Date();
      const cutoffMonth = ref.getMonth() + 1;
      const cutoffDay = ref.getDate();

      // قراءة صافية بدون آثار جانبية مع دمج المفاتيح المكررة لنفس اليوم والفرع
      const deduped = Object.create(null);
      for (const [k, rec] of Object.entries(this.daily)) {
        if (!rec || typeof rec !== 'object') continue;
        const parsed = parseDailyKey(k);
        if (!parsed || !branchSet.has(parsed.branchId)) continue;
        const dKey = `${parsed.normDate}|${parsed.branchId}`;
        deduped[dKey] = deduped[dKey] ? _mergeTwoDailyRecords(deduped[dKey], rec) : rec;
      }

      for (const [dKey, rec] of Object.entries(deduped)) {
        const sepIdx = dKey.indexOf('|');
        const normDate = dKey.slice(0, sepIdx);
        const branchId = dKey.slice(sepIdx + 1);
        const parts = normDate.split('-');
        if (parts.length !== 3) continue;
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        const d = parseInt(parts[2], 10);
        if (!y || !m || !d) continue;

        const sales = this.calcDayRecordSales(rec);
        const bmKey = `${y}|${m}|${branchId}`;
        if (!result.byBranchMonth[bmKey]) {
          result.byBranchMonth[bmKey] = { total: 0, days: new Set() };
        }
        result.byBranchMonth[bmKey].total += sales;
        result.byBranchMonth[bmKey].days.add(normDate);

        const maKey = `${y}|${m}`;
        if (!result.byMonthAll[maKey]) {
          result.byMonthAll[maKey] = { total: 0, days: new Set() };
        }
        result.byMonthAll[maKey].total += sales;
        result.byMonthAll[maKey].days.add(normDate);

        if (m === cutoffMonth && d <= cutoffDay) {
          const ybKey = `${y}|${branchId}`;
          if (!result.ytdDailyByBranch[ybKey]) {
            result.ytdDailyByBranch[ybKey] = { currentMonthDaily: 0 };
          }
          result.ytdDailyByBranch[ybKey].currentMonthDaily += sales;
        }
      }
      return result;
    },
    yoyMonthlyComparison() {
      const branchIds = this.yoyTargetBranchIds;
      if (!branchIds.length) return [];
      const years = this.yoyNormalizedYears;
      const primaryYear = this.yoyPrimaryYear;
      const baseYear = this.yoyEffectiveBaseYear;
      const idx = this.yoyDailyStatsIndex;
      const refDate = new Date();
      const chronologicalYears = [...years].sort((a, b) => a - b);

      return [1,2,3,4,5,6,7,8,9,10,11,12].map((m) => {
        const daysInMonth = {};
        const valuesByYear = {};
        const calcByYear = {};
        const manualByYear = {};
        const recordedDaysByYear = {};
        const incompleteByYear = {};
        const cells = [];

        for (const y of years) {
          const totalDays = getYoYDaysInMonth(y, m);
          daysInMonth[y] = totalDays;
          let effTotal = 0;
          let calcTotal = 0;
          let anyManual = false;

          for (const bId of branchIds) {
            const bmKey = `${y}|${m}|${bId}`;
            const bCalc = idx.byBranchMonth[bmKey]?.total || 0;
            const bManual = this.getYoYManualValue(y, m, bId);
            const useManual = bManual !== null && (bManual > 0 || bCalc <= 0);
            const bEff = useManual ? bManual : bCalc;
            calcTotal += bCalc;
            effTotal += bEff;
            if (bManual !== null && bManual > 0) anyManual = true;
          }

          const maKey = `${y}|${m}`;
          const recDays = idx.byMonthAll[maKey] ? idx.byMonthAll[maKey].days.size : 0;
          const completed = isYoYMonthCompleted(y, m, refDate);
          const isIncomplete = completed && !anyManual && recDays > 0 && recDays < YOY_INCOMPLETE_DAYS_THRESHOLD;

          valuesByYear[y] = effTotal;
          calcByYear[y] = calcTotal;
          manualByYear[y] = anyManual;
          recordedDaysByYear[y] = recDays;
          incompleteByYear[y] = isIncomplete;

          cells.push({
            year: y,
            value: effTotal,
            calc: calcTotal,
            isManual: anyManual,
            recordedDays: recDays,
            totalDays,
            isIncomplete,
            isPrimary: y === primaryYear,
            isBase: y === baseYear,
          });
        }

        const curr = valuesByYear[primaryYear] || 0;
        const prev = valuesByYear[baseYear] || 0;
        const diff = curr - prev;
        const hasBase = prev > 0;
        const growth = hasBase ? (diff / prev) * 100 : 0;
        const heat = getYoYGrowthHeatMeta(growth, hasBase);
        const sparkValues = chronologicalYears.map(y => valuesByYear[y] || 0);
        const sparkline = buildYoYSparklineMeta(sparkValues);

        const isCurrentPrimary = Number(primaryYear) === refDate.getFullYear();
        const cutoffMonth = refDate.getMonth() + 1;
        const isFutureZeroMonth = isCurrentPrimary && m > cutoffMonth && curr <= 0;
        const isAnomaly = hasBase && !isFutureZeroMonth && !(isCurrentPrimary && m === cutoffMonth && curr <= 0) && Math.abs(growth) >= YOY_ANOMALY_THRESHOLD_PCT;

        const notesList = [];
        for (const y of years) {
          for (const bId of branchIds) {
            const nt = this.getYoYNote(y, m, bId);
            if (nt) {
              const bObj = this.isYoYAllBranches ? (this.branches || []).find(b => b.id === bId) : null;
              notesList.push({
                year: y,
                branchId: bId,
                branchName: bObj ? bObj.name : '',
                text: nt,
              });
            }
          }
        }
        const primaryNote = notesList.length > 0 ? notesList[0].text : '';

        return {
          key: `m-${m}`,
          monthNum: m,
          monthName: this.t('months.' + m),
          periodTitle: this.t('months.' + m),
          periodSub: '',
          cells,
          valuesByYear,
          calcByYear,
          manualByYear,
          recordedDaysByYear,
          incompleteByYear,
          current: curr,
          previous: prev,
          diff,
          growth,
          hasBase,
          isAnomaly,
          heat,
          sparkline,
          notesList,
          primaryNote,
          hasNote: notesList.length > 0,
          currentManual: !!manualByYear[primaryYear],
          previousManual: !!manualByYear[baseYear],
          currentCalc: calcByYear[primaryYear] || 0,
          previousCalc: calcByYear[baseYear] || 0,
        };
      });
    },
    yoyQuarterlyComparison() {
      const monthly = this.yoyMonthlyComparison;
      if (!monthly.length) return [];
      const years = this.yoyNormalizedYears;
      const primaryYear = this.yoyPrimaryYear;
      const baseYear = this.yoyEffectiveBaseYear;
      const chronologicalYears = [...years].sort((a, b) => a - b);

      return [
        { q: 1, months: [1, 2, 3] },
        { q: 2, months: [4, 5, 6] },
        { q: 3, months: [7, 8, 9] },
        { q: 4, months: [10, 11, 12] },
      ].map(({ q, months }) => {
        const subset = monthly.filter(r => months.includes(r.monthNum));
        const valuesByYear = {};
        const manualByYear = {};
        const cells = [];

        for (const y of years) {
          const sumVal = subset.reduce((s, r) => s + (r.valuesByYear[y] || 0), 0);
          const sumCalc = subset.reduce((s, r) => s + (r.calcByYear[y] || 0), 0);
          const anyManual = subset.some(r => r.manualByYear[y]);
          const recDays = subset.reduce((s, r) => s + (r.recordedDaysByYear[y] || 0), 0);
          const incompleteCount = subset.filter(r => r.incompleteByYear[y]).length;
          valuesByYear[y] = sumVal;
          manualByYear[y] = anyManual;
          cells.push({
            year: y,
            value: sumVal,
            calc: sumCalc,
            isManual: anyManual,
            recordedDays: recDays,
            totalDays: 0,
            isIncomplete: false,
            incompleteMonthsCount: incompleteCount,
            isPrimary: y === primaryYear,
            isBase: y === baseYear,
          });
        }

        const curr = valuesByYear[primaryYear] || 0;
        const prev = valuesByYear[baseYear] || 0;
        const diff = curr - prev;
        const hasBase = prev > 0;
        const growth = hasBase ? (diff / prev) * 100 : 0;
        const heat = getYoYGrowthHeatMeta(growth, hasBase);
        const sparkValues = chronologicalYears.map(y => valuesByYear[y] || 0);
        const sparkline = buildYoYSparklineMeta(sparkValues);

        return {
          key: `q-${q}`,
          quarterNum: q,
          monthNum: q,
          monthName: this.t(`yoy.quarter.${q}.title`),
          periodTitle: this.t(`yoy.quarter.${q}.title`),
          periodSub: this.t(`yoy.quarter.${q}.sub`),
          cells,
          valuesByYear,
          manualByYear,
          current: curr,
          previous: prev,
          diff,
          growth,
          hasBase,
          heat,
          sparkline,
        };
      });
    },
    yoyActiveRows() {
      return this.yoyViewMode === 'quarterly' ? this.yoyQuarterlyComparison : this.yoyMonthlyComparison;
    },
    yoyYearTotals() {
      const totals = {};
      const rows = this.yoyMonthlyComparison;
      for (const y of this.yoyNormalizedYears) {
        totals[y] = rows.reduce((s, r) => s + (r.valuesByYear[y] || 0), 0);
      }
      return totals;
    },
    yoyTotalCurrent() {
      return this.yoyYearTotals[this.yoyPrimaryYear] || 0;
    },
    yoyTotalPrevious() {
      return this.yoyYearTotals[this.yoyEffectiveBaseYear] || 0;
    },
    yoyDiffTotal() {
      return this.yoyTotalCurrent - this.yoyTotalPrevious;
    },
    yoyGrowth() {
      const prev = this.yoyTotalPrevious;
      return prev > 0 ? ((this.yoyTotalCurrent - prev) / prev) * 100 : 0;
    },
    yoyHasCurrentCalendarYear() {
      return this.yoyNormalizedYears.includes(new Date().getFullYear());
    },
    yoyYtdComparison() {
      if (!this.yoyHasCurrentCalendarYear || !this.yoyTargetBranchIds.length) return null;
      const ref = new Date();
      const currentCalYear = ref.getFullYear();
      const cutoffMonth = ref.getMonth() + 1;
      const cutoffDay = ref.getDate();
      // إذا كانت السنة الجارية هي سنة الأساس (حالة نادرة)، لا معنى لـ YTD مقابل نفسها
      const baseYear = (this.yoyEffectiveBaseYear === currentCalYear)
        ? this.yoyNormalizedYears.find(y => y !== currentCalYear)
        : this.yoyEffectiveBaseYear;
      if (!baseYear) return null;

      const idx = this.yoyDailyStatsIndex;
      const branchIds = this.yoyTargetBranchIds;
      let currYtd = 0;
      let baseYtd = 0;
      let hasManualCompleted = false;

      for (const bId of branchIds) {
        for (let m = 1; m < cutoffMonth; m++) {
          const cCalc = idx.byBranchMonth[`${currentCalYear}|${m}|${bId}`]?.total || 0;
          const cMan = this.getYoYManualValue(currentCalYear, m, bId);
          const cUseMan = cMan !== null && (cMan > 0 || cCalc <= 0);
          currYtd += cUseMan ? cMan : cCalc;
          if (cMan !== null && cMan > 0) hasManualCompleted = true;

          const bCalc = idx.byBranchMonth[`${baseYear}|${m}|${bId}`]?.total || 0;
          const bMan = this.getYoYManualValue(baseYear, m, bId);
          const bUseMan = bMan !== null && (bMan > 0 || bCalc <= 0);
          baseYtd += bUseMan ? bMan : bCalc;
          if (bMan !== null && bMan > 0) hasManualCompleted = true;
        }
        // الشهر الحالي الجزئي: يجمع بدقة حتى نفس رقم اليوم (cutoffDay)
        currYtd += idx.ytdDailyByBranch[`${currentCalYear}|${bId}`]?.currentMonthDaily || 0;
        baseYtd += idx.ytdDailyByBranch[`${baseYear}|${bId}`]?.currentMonthDaily || 0;
      }

      const diff = currYtd - baseYtd;
      const hasBase = baseYtd > 0;
      const growth = hasBase ? (diff / baseYtd) * 100 : 0;
      const monthName = this.t('months.' + cutoffMonth);
      const dateLabel = `${cutoffDay} ${monthName}`;

      return {
        currentYear: currentCalYear,
        baseYear,
        cutoffMonth,
        cutoffDay,
        dateLabel,
        currentTotal: currYtd,
        baseTotal: baseYtd,
        diff,
        growth,
        hasBase,
        hasManualCompleted,
        heat: getYoYGrowthHeatMeta(growth, hasBase),
      };
    },
    yoyAdjustRows() {
      if (!this.yoyBranchId || this.isYoYAllBranches) return [];
      const y = Number(this.yoyAdjustYear) || this.yoyEffectiveBaseYear;
      const bId = String(this.yoyBranchId).trim();
      const refDate = new Date();
      return [1,2,3,4,5,6,7,8,9,10,11,12].map((m) => {
        const key = this.getYoYMonthKey(y, m, bId);
        const snap = this.getMonthDailySnapshot(y, m, bId);
        const manualVal = this.getYoYManualValue(y, m, bId);
        const hasManual = manualVal !== null && manualVal > 0;
        const totalDays = getYoYDaysInMonth(y, m);
        const isIncomplete = isYoYMonthCompleted(y, m, refDate) && !hasManual && snap.recordedDays > 0 && snap.recordedDays < YOY_INCOMPLETE_DAYS_THRESHOLD;
        return {
          monthNum: m,
          monthName: this.t('months.' + m),
          key,
          dailySales: snap.total,
          recordedDays: snap.recordedDays,
          totalDays,
          isIncomplete,
          manualVal,
          hasManual,
          effectiveVal: (manualVal !== null && (manualVal > 0 || snap.total <= 0)) ? manualVal : snap.total,
        };
      });
    },
    yoyNotesSummaryList() {
      const list = [];
      const rows = this.yoyMonthlyComparison || [];
      for (const r of rows) {
        if (!Array.isArray(r.notesList) || !r.notesList.length) continue;
        for (const n of r.notesList) {
          const bSuffix = n.branchName ? ` · ${n.branchName}` : '';
          list.push({
            key: `${n.year}-${r.monthNum}-${n.branchId}`,
            year: n.year,
            monthNum: r.monthNum,
            monthName: r.monthName,
            branchName: n.branchName,
            label: `${r.monthName} ${n.year}${bSuffix}`,
            text: n.text,
          });
        }
      }
      return list;
    },
    yoyAnalytics() {
      const rows = this.yoyMonthlyComparison || [];
      if (!rows.length || !this.yoyTargetBranchIds.length) {
        return {
          forecast: null,
          runRate: null,
          momentum: { status: 'insufficient', recentGrowth: 0, overallGrowth: 0, delta: 0, monthsCount: 0, recentMonths: [] },
          cagr: { available: false, reason: 'need3', value: 0, fromYear: null, toYear: null, span: 0, isFullYearsOnly: false },
          drivers: { topGrowth: [], topDrop: [], anomalies: [], anomalyMonthNums: [], goldenYear: this.yoyEffectiveBaseYear, goldenMonths: [], goldenSharePct: 0 },
          briefLines: [],
        };
      }
      const refDate = new Date();
      const currentCalYear = refDate.getFullYear();
      const cutoffMonth = refDate.getMonth() + 1;
      const cutoffDay = refDate.getDate();
      const primaryYear = this.yoyPrimaryYear;
      const baseYear = this.yoyEffectiveBaseYear;
      const ytd = this.yoyYtdComparison;

      const forecast = this.yoyHasCurrentCalendarYear
        ? computeYoYSeasonalityForecast(rows, {
            currentCalYear,
            baseYear: (baseYear === currentCalYear) ? (this.yoyNormalizedYears.find(y => y !== currentCalYear) || baseYear) : baseYear,
            selectedYears: this.yoyNormalizedYears,
            cutoffMonth,
            cutoffDay,
            ytdCurrent: ytd ? ytd.currentTotal : 0,
            ytdBase: ytd ? ytd.baseTotal : 0,
            whatIfPct: this.yoyWhatIfPct,
          })
        : null;

      let runRate = null;
      if (this.yoyHasCurrentCalendarYear && ytd) {
        const currMonthRow = rows.find(r => r.monthNum === cutoffMonth);
        const baseMonthTotal = currMonthRow ? (currMonthRow.valuesByYear[ytd.baseYear] || 0) : 0;
        const currMonthSoFar = currMonthRow ? (currMonthRow.valuesByYear[currentCalYear] || 0) : 0;
        const baseYearTotal = this.yoyYearTotals[ytd.baseYear] || 0;
        runRate = computeYoYRunRateToBeat({
          refDate,
          baseMonthTotal,
          currMonthSoFar,
          baseYearTotal,
          ytdCurrent: ytd.currentTotal,
        });
      }

      const momentum = computeYoYMomentum(rows, currentCalYear, primaryYear, baseYear, refDate);
      const cagr = computeYoYCAGR(this.yoyYearTotals, this.yoyNormalizedYears, currentCalYear);
      const drivers = computeYoYDriversAndAnomalies(rows, primaryYear, baseYear, currentCalYear, refDate, YOY_ANOMALY_THRESHOLD_PCT);
      const notesCount = (this.yoyNotesSummaryList || []).length;

      const briefLines = buildYoYExecutiveBrief({
        lang: this.settings?.language === 'en' ? 'en' : 'ar',
        primaryYear,
        baseYear,
        ytd,
        totalPrimary: this.yoyTotalCurrent,
        totalBase: this.yoyTotalPrevious,
        overallGrowth: this.yoyGrowth,
        forecast,
        momentum,
        cagr,
        drivers,
        notesCount,
        fmt: (n) => this.formatNum(n),
      });

      return {
        forecast,
        runRate,
        momentum,
        cagr,
        drivers,
        briefLines,
        generatedDate: localDateStr(refDate),
      };
    },
    yoyWhatsAppText() {
      const lang = this.settings?.language === 'en' ? 'en' : 'ar';
      const currencyLabel = lang === 'en' ? 'SAR' : 'ر.س';
      return buildYoYWhatsAppSummary({
        lang,
        companyName: this.activeCompanyName || APP_NAME,
        appVersion: APP_VERSION,
        branchName: this.yoyBranchDisplayName || '—',
        years: this.yoyNormalizedYears,
        primaryYear: this.yoyPrimaryYear,
        baseYear: this.yoyEffectiveBaseYear,
        ytd: this.yoyYtdComparison,
        totalPrimary: this.yoyTotalCurrent,
        totalBase: this.yoyTotalPrevious,
        overallGrowth: this.yoyGrowth,
        briefLines: this.yoyAnalytics?.briefLines || [],
        notesList: this.yoyNotesSummaryList || [],
        whatIfPct: this.yoyHasCurrentCalendarYear ? this.yoyWhatIfPct : 0,
        fmt: (n) => this.formatNum(n),
        currencyLabel,
      });
    },

    analyticsSeries() {
      const arr = [];
      for (let i = this.analyticsRange - 1; i >= 0; i--) {
                const d = new Date();
        d.setDate(d.getDate() - i);
        const key = localDateStr(d);
        const dayRec = (typeof this.getDayRecord === 'function' ? this.getDayRecord(key, this.analyticsBranchId, false) : null) ||
                       this.daily?.[`${key}|${this.analyticsBranchId}`] ||
                       { baseTarget: 0, staffData: {}, manualExtra: 0 };
        const sales = this.calcDayRecordSales(dayRec);
        arr.push({ date: key, sales, target: Number(dayRec.baseTarget) || 0 });
      }
      return arr;
    },
    analyticsTotalTarget() {
      return (this.analyticsSeries || []).reduce((sum, x) => sum + (Number(x.target) || 0), 0);
    },
    analyticsSummary() {
      const allSeries = this.analyticsSeries || [];
      const series = allSeries.filter(x => x.sales > 0);
      const totalSales = series.reduce((s, x) => s + x.sales, 0);
      const totalTarget = allSeries.reduce((s, x) => s + (Number(x.target) || 0), 0);
      const daysCount = series.length;
      const avgSales = daysCount ? totalSales / daysCount : 0;
      let bestSales = 0, bestDate = '';
      series.forEach(x => { if (x.sales > bestSales) { bestSales = x.sales; bestDate = x.date; } });
      return { totalSales, totalTarget, avgSales, bestSales, bestDate, daysCount };
    },

    allowedBranches() {
      if (!this.currentUser) return [];
      if (this.currentUser.role === 'admin' || this.currentUser.role === 'manager') return this.branches;
      if (this.currentUser.role === 'viewer') {
        return this.currentUser.branchId ? this.branches.filter(b => b.id === this.currentUser.branchId) : this.branches;
      }
      if (this.currentUser.role === 'branch_manager' || this.currentUser.role === 'cashier') {
        return this.branches.filter(b => b.id === this.currentUser.branchId);
      }
      return [];
    },
    isManagement() {
      return this.currentUser && (this.currentUser.role === 'admin' || this.currentUser.role === 'manager');
    },

    // ⭐ v23.20: فحص قفل اليوميات وتعديل الأيام السابقة
    canEditPastDays() {
      if (!this.currentUser) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.editPastDays === true;
    },
    isPastDateLocked() {
      if (!this.selectedDate || !this.todayStr) return false;
      // إذا كان التاريخ المختار قبل اليوم الحالي ولم يكن لدى المستخدم صلاحية تعديل الأيام السابقة
      return (this.selectedDate < this.todayStr) && !this.canEditPastDays;
    },

    // ⭐ v23.21: حوكمة إغلاق اليوميات وسجل التدقيق
    isDayClosed() {
      return this.isDateBranchClosed(this.selectedDate, this.selectedBranchId);
    },
    dayCloseInfo() {
      if (!this.selectedDate || !this.selectedBranchId) return null;
      const date = this.selectedDate;
      const branchId = String(this.selectedBranchId).trim();
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(date) : (typeof normalizeDateStr === 'function' ? normalizeDateStr(date) : date)) || date;
      const canonical = `${normDate}|${branchId}`;

      let rec = (this.daily && (this.daily[canonical] || this.daily[`${date}|${branchId}`] || this.daily[`${branchId}|${normDate}`])) || null;
      if (!rec && this.daily) {
        for (const k of Object.keys(this.daily)) {
          const parsed = parseDailyKey(k);
          if (parsed && parsed.normDate === normDate && parsed.branchId === branchId) {
            rec = this.daily[k];
            break;
          }
        }
      }
      let closedMeta = (this.closedDays && (this.closedDays[canonical] || this.closedDays[`${date}|${branchId}`] || this.closedDays[`${branchId}_${normDate}`])) || null;
      if (!closedMeta && this.closedDays) {
        for (const k of Object.keys(this.closedDays)) {
          const parsed = parseDailyKey(k);
          if (parsed && parsed.normDate === normDate && parsed.branchId === branchId) {
            closedMeta = this.closedDays[k];
            break;
          }
        }
      }

      if (!rec?.isClosed && !closedMeta) return null;

      const closedAtVal = rec?.closedAt || closedMeta?.closedAt;
      return {
        closedAt: closedAtVal ? new Date(closedAtVal).toLocaleString(this.currentLang === 'ar' ? 'ar-SA' : 'en-US') : '—',
        closedBy: rec?.closedBy || closedMeta?.closedBy || '—',
        closedSales: Number(rec?.closedSales ?? closedMeta?.closedSales ?? 0),
        closedInvoices: Number(rec?.closedInvoices ?? closedMeta?.closedInvoices ?? 0),
        closeNote: rec?.closeNote || closedMeta?.closeNote || '',
      };
    },
    pendingSyncCount() {
      return Array.isArray(this.pendingSyncKeys) ? this.pendingSyncKeys.length : 0;
    },
    syncBadgeState() {
      if (this.cloudSyncStatus === 'syncing') return 'syncing';
      if (!this.onlineStatus || this.cloudSyncStatus === 'offline') return 'offline';
      if (this.cloudSyncStatus === 'unconfigured') return 'unconfigured';
      if (this.currentUser && !this.hasValidCloudToken()) return 'reauth';
      if (this.cloudSyncStatus === 'reauth') return 'reauth';
      if (this.cloudSyncStatus === 'error') return 'error';
      if (this.pendingSyncCount > 0) return 'pending';
      return 'online';
    },
    syncBadgeLabel() {
      const isEn = this.currentLang === 'en';
      switch (this.syncBadgeState) {
        case 'syncing':
          return isEn ? 'Syncing...' : 'جاري المزامنة...';
        case 'offline':
          return this.pendingSyncCount > 0
            ? (isEn ? `Offline (${this.pendingSyncCount})` : `غير متصل (${this.pendingSyncCount})`)
            : this.t('shell.sidebar.offline');
        case 'reauth':
          return isEn
            ? 'Local session — sign in to sync'
            : 'جلسة محلية — أعد الدخول للمزامنة';
        case 'error':
          return this.pendingSyncCount > 0
            ? (isEn ? `Sync error (${this.pendingSyncCount})` : `فشل المزامنة (${this.pendingSyncCount})`)
            : (isEn ? 'Sync error' : 'خطأ مزامنة');
        case 'unconfigured':
          return isEn ? 'Local only' : 'محلي فقط';
        case 'pending':
          return isEn ? `Pending (${this.pendingSyncCount})` : `بانتظار الرفع (${this.pendingSyncCount})`;
        default:
          return this.t('shell.sidebar.online');
      }
    },
    syncBadgeTitle() {
      const isEn = this.currentLang === 'en';
      if (this.syncBadgeState === 'reauth') {
        return isEn
          ? 'Local session only — click to renew cloud sign-in without losing local data'
          : 'جلسة محلية فقط — اضغط لتجديد الدخول السحابي ومزامنة البيانات دون فقدانها';
      }
      if (this.cloudSyncError) {
        return `${this.cloudSyncError} — ${isEn ? 'Click to sync now' : 'اضغط لإعادة المزامنة الآن'}`;
      }
      if (this.pendingSyncCount > 0) {
        return isEn
          ? `${this.pendingSyncCount} local change(s) pending cloud push — Click to sync now`
          : `يوجد ${this.pendingSyncCount} تعديل محلي غير مرفوع — اضغط للمزامنة الفورية الآن`;
      }
      if (this.lastCloudSyncTime) {
        return isEn
          ? `Last sync: ${this.lastCloudSyncTime} — Click to sync now`
          : `آخر مزامنة: ${this.lastCloudSyncTime} — اضغط للمزامنة الفورية الآن`;
      }
      return isEn ? 'Click to force sync with D1 now' : 'اضغط للمزامنة الفورية مع السحابة (D1)';
    },
    canCloseDay() {
      if (!this.currentUser) return false;
      return ['admin', 'manager', 'branch_manager'].includes(this.currentUser.role);
    },
    canReopenDay() {
      if (!this.currentUser) return false;
      return this.currentUser.role === 'admin';
    },
    // ⭐ v23.22: صلاحيات وسجل التدقيق والعمليات (Audit Trail)
    canViewActivityLog() {
      if (!this.currentUser) return false;
      return ['admin', 'manager', 'viewer'].includes(this.currentUser.role);
    },
    activityLogStats() {
      const logs = this.activityLog || [];
      const total = logs.length;
      const now = new Date();
      const todayCount = logs.filter(l => {
        if (!l.timestamp) return false;
        const d = new Date(l.timestamp);
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      }).length;
      const salesCount = logs.filter(l => l.category === 'sales' || l.category === 'target' || (l.action && (l.action.includes('💰') || l.action.includes('🎯') || l.action.includes('مبيعات') || l.action.includes('تارجت')))).length;
      const securityCount = logs.filter(l => l.category === 'security' || l.category === 'system' || (l.action && (l.action.includes('غير مصرح') || l.action.includes('مسح') || l.action.includes('⚠️') || l.action.includes('نسخ') || l.action.includes('سحاب')))).length;
      return { total, todayCount, salesCount, securityCount };
    },
    filteredActivityLog() {
      if (!this.activityLog || !Array.isArray(this.activityLog)) return [];
      let list = this.activityLog;

      if (this.activityLogFilter === 'financial') {
        list = list.filter(l => l.category === 'sales' || (l.action && (l.action.includes('💰') || l.action.includes('مبيعات'))));
      } else if (this.activityLogFilter === 'targets') {
        list = list.filter(l => l.category === 'target' || (l.action && (l.action.includes('🎯') || l.action.includes('تارجت') || l.action.includes('أبطال'))));
      } else if (this.activityLogFilter === 'security') {
        list = list.filter(l => l.category === 'security' || l.category === 'system' || (l.action && (l.action.includes('دخول') || l.action.includes('خروج') || l.action.includes('غير مصرح') || l.action.includes('مسح') || l.action.includes('🛡️') || l.action.includes('⚠️'))));
      } else if (this.activityLogFilter === 'today') {
        const now = new Date();
        list = list.filter(l => {
          if (!l.timestamp) return false;
          const d = new Date(l.timestamp);
          return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
        });
      } else if (this.activityLogFilter === 'closes') {
        list = list.filter(l => l.category === 'closes' || (l.action && (l.action.includes('إغلاق') || l.action.includes('فتح يومية') || l.action.includes('🔒') || l.action.includes('🔓'))));
      } else if (this.activityLogFilter === 'users') {
        list = list.filter(l => l.category === 'users' || l.category === 'branches' || (l.action && (l.action.includes('مستخدم') || l.action.includes('فرع') || l.action.includes('موظف') || l.action.includes('👥') || l.action.includes('🏬'))));
      } else if (this.activityLogFilter === 'system') {
        list = list.filter(l => l.category === 'system' || (l.action && (l.action.includes('نسخ') || l.action.includes('استيراد') || l.action.includes('تصدير') || l.action.includes('سحاب') || l.action.includes('هوية'))));
      }

      if (this.activityLogSearch && this.activityLogSearch.trim()) {
        const q = this.activityLogSearch.trim().toLowerCase();
        list = list.filter(l => {
          const act = (l.action || '').toLowerCase();
          const det = (l.details || '').toLowerCase();
          const usr = (l.user || '').toLowerCase();
          const un = (l.username || '').toLowerCase();
          const br = (l.branchName || '').toLowerCase();
          const tm = (l.time || '').toLowerCase();
          return act.includes(q) || det.includes(q) || usr.includes(q) || un.includes(q) || br.includes(q) || tm.includes(q);
        });
      }

      return list;
    },

    canEnterDailySales() {
      if (!this.currentUser) return false;
      if (this.isDayClosed) return false; // 🔒 اليومية مغلقة ومرحلة
      if (this.isPastDateLocked) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.enterDailySales !== false;
    },
    // ⭐ v23.23: صلاحية إدارة الحضور والغياب للموظفين لتوزيع التارجت
    canManageAttendance() {
      if (!this.currentUser) return false;
      if (this.isDayClosed) return false; // 🔒 اليومية مغلقة ومرحلة
      if (this.isPastDateLocked) return false; // 🔒 مقفل إذا كان قبل اليوم وبدون صلاحية تعديل الأيام السابقة
      // المدير العام، المدير، ومدير الفرع/المعرض
      if (['admin', 'manager', 'branch_manager'].includes(this.currentUser.role)) return true;
      // أو أي موظف مسؤول لديه صلاحية إدخال المبيعات أو تعديل التارجت أو إدارة الموظفين
      const u = this.users.find(x => x.id === this.currentUser.id);
      if (u && u.permissions) {
        if (u.permissions.enterDailySales || u.permissions.editTarget || u.permissions.manageStaff) return true;
      }
      return false;
    },
    canEditTarget() {
      if (!this.currentUser) return false;
      if (this.isDayClosed) return false; // 🔒 اليومية مغلقة ومرحلة
      if (this.isPastDateLocked) return false;
      if (['admin', 'manager', 'branch_manager'].includes(this.currentUser.role)) return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.editTarget === true;
    },
    canManageBranches() {
      if (!this.currentUser) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.manageBranches === true;
    },
    canManageStaff() {
      if (!this.currentUser) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.manageStaff === true;
    },
    // ⭐ v23.48: العدادات الديناميكية لبطاقات الإدارة بالشاشة الرئيسية
    branchCountLabel() {
      const count = Array.isArray(this.branches) ? this.branches.length : 0;
      if (this.currentLang === 'ar') {
        return (count >= 3 && count <= 10)
          ? this.t('common.count.branches', { count })
          : this.t('common.count.branch', { count });
      }
      return count === 1
        ? this.t('common.count.branch', { count })
        : this.t('common.count.branches', { count });
    },
    staffCountLabel() {
      const count = Array.isArray(this.staff) ? this.staff.length : 0;
      return count === 1
        ? this.t('common.count.staffSingle', { count })
        : this.t('common.count.staffPlural', { count });
    },
    userCountLabel() {
      const count = Array.isArray(this.users) ? this.users.length : 0;
      return count === 1
        ? this.t('common.count.userSingle', { count })
        : this.t('common.count.userPlural', { count });
    },
    canExport() {
      if (!this.currentUser) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.exportReports !== false;
    },
    canViewFinancial() {
      if (!this.currentUser) return false;
      if (this.currentUser.role === 'admin') return true;
      const u = this.users.find(x => x.id === this.currentUser.id);
      return u && u.permissions && u.permissions.viewFinancialReports !== false;
    },
    canEditYoY() {
      if (!this.currentUser || !this.canAccessView('yoy')) return false;
      if (this.currentUser.role === 'admin') return true;
      if (this.currentUser.role === 'viewer') return false;
      const u = (this.users || []).find(x => x.id === this.currentUser.id);
      if (u && u.permissions && u.permissions.enterDailySales === false && u.permissions.manageMonthlyTargets !== true) {
        return false;
      }
      return true;
    },

    setupStep() { return this.setupWizard.step; },
    isLastSetupStep() { return this.setupWizard.step === 4; },
    canProceedSetup() {
      const step = this.setupWizard.step;
      if (step === 0) return true;
      if (step === 1) return this.setupWizardForm.companyName.trim().length > 0;
      if (step === 2) return !!this.setupWizardForm.sector;
      if (step === 3) return this.setupWizardForm.branchCode.trim() && this.setupWizardForm.branchName.trim();
      return true;
    },
    setupLogoPreview() {
      return this.setupWizardForm.logoDataURL || 'samx-logo.svg';
    },
    activeLogo() {
      return this.branding.logoDataURL || 'samx-logo.svg';
    },
    activeCompanyName() {
      return this.branding.companyName || 'SAMX';
    },
    activeCompanyDesc() {
      return this.branding.companyDesc || 'إدارة المبيعات';
    },
    activeCopyright() {
      return this.branding.copyrightText || '© 2026 SAMX';
    },
    hasCustomLogo() {
      return !!this.branding.logoDataURL;
    },
    sectorTemplates() {
      return SECTOR_TEMPLATES_CONST;
    },
    unreadNotificationsCount() { return this.notifications.filter(n => !n.read).length; },

    groupedSearchResults() {
      const branchesLabel = this.t('search.group.branches');
      const staffLabel = this.t('search.group.staff');
      const usersLabel = this.t('search.group.users');
      const groups = {};
      groups[branchesLabel] = [];
      groups[staffLabel] = [];
      groups[usersLabel] = [];
      let globalIdx = 0;
      this.searchResults.forEach(r => {
        r.globalIndex = globalIdx++;
        if (r.type === 'branch') groups[branchesLabel].push(r);
        else if (r.type === 'staff') groups[staffLabel].push(r);
        else if (r.type === 'user') groups[usersLabel].push(r);
      });
      return groups;
    },
    morningAlertCheck() {
      const today = this.todayStr;
            const yesterday = (() => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        return localDateStr(d);
      })();
      if (this.lastMorningAlertDate === today) return '';
      const unrecorded = [];
      const branchesToCheck = this.allowedBranches;
      branchesToCheck.forEach(b => {
        const key = `${yesterday}|${b.id}`;
        const d = (typeof this.getDayRecord === 'function' ? this.getDayRecord(yesterday, b.id, false) : null) || this.daily?.[key];
        const hasSales = d ? this.calcDayRecordSales(d) > 0 : false;
        if (!hasSales) unrecorded.push(b.name);
      });
      if (unrecorded.length === 0) return '';
      if (unrecorded.length === 1) return this.t('morning.oneBranch', '', { branch: unrecorded[0] });
      const list = unrecorded.slice(0, 3).join(this.t('morning.listSeparator'));
      const extra = unrecorded.length > 3 ? this.t('morning.manyMore', '', { count: unrecorded.length - 3 }) : '';
      return this.t('morning.manyBranches', '', { count: unrecorded.length, list: list + extra });
    },
    staffJobStats() {
      if (!this.bulkPreview.loaded || !this.bulkPreview.newStaff.length) return [];
      const stats = new Map();
      this.bulkPreview.newStaff.forEach(s => {
        const title = s.jobTitle || 'غير محدد';
        if (!stats.has(title)) stats.set(title, { title, count: 0, valid: this.isJobTitleValid(title) });
        stats.get(title).count++;
      });
      return Array.from(stats.values()).sort((a, b) => b.count - a.count);
    },
    // ⭐ v25.4.3: صلاحيات ومعاينة شاشة الإعدادات المستقلة (Concept 3)
    canEditOrgBranding() {
      if (!this.currentUser) return false;
      return Boolean(this.currentUser.role === 'admin' || this.isManagement);
    },
    livePreviewCompanyName() {
      const draft = this.brandingForm && typeof this.brandingForm.companyName === 'string'
        ? this.brandingForm.companyName.trim()
        : '';
      if (draft) return draft;
      const saved = this.branding && typeof this.branding.companyName === 'string'
        ? this.branding.companyName.trim()
        : '';
      return saved || 'SAMX';
    },
    livePreviewCompanyDesc() {
      const draft = this.brandingForm && typeof this.brandingForm.companyDesc === 'string'
        ? this.brandingForm.companyDesc.trim()
        : '';
      if (draft) return draft;
      const saved = this.branding && typeof this.branding.companyDesc === 'string'
        ? this.branding.companyDesc.trim()
        : '';
      return saved || this.t('login.showcase.subtitle');
    },
    livePreviewPrimaryColor() {
      if (this.settings && this.settings.primaryColor === 'custom') {
        const hex = String(this.settings.customPrimaryHex || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
      }
      const c = this.colorPalette.find(x => x.id === (this.settings && this.settings.primaryColor)) || this.colorPalette[0];
      return c ? c.primary : '#d4a84b';
    },
    livePreviewSecondaryColor() {
      if (this.settings && this.settings.primaryColor === 'custom') {
        return this._lightenHexColor(this.livePreviewPrimaryColor, 18);
      }
      const c = this.colorPalette.find(x => x.id === (this.settings && this.settings.primaryColor)) || this.colorPalette[0];
      return c ? c.secondary : '#e6c074';
    },
    rbacSummary() {
      const list = Array.isArray(this.users) ? this.users : [];
      const rolesSet = new Set(list.map(u => u && u.role).filter(Boolean));
      return {
        usersCount: list.length,
        activeRolesCount: Math.max(rolesSet.size, this.currentUser ? 1 : 0),
        branchScopeCount: Array.isArray(this.allowedBranches) ? this.allowedBranches.length : 0,
        currentRoleLabel: this.currentUser ? this.roleLabel(this.currentUser.role) : '—',
        isAdmin: Boolean(this.currentUser && this.currentUser.role === 'admin'),
      };
    },
    filteredBranches() {
      if (!this.searchBranch) return this.branches;
      const q = this.searchBranch.toLowerCase();
      return this.branches.filter(b => b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q));
    },
    filteredStaff() {
      let arr = this.staff;
      if (this.currentUser && this.currentUser.role === 'branch_manager') {
        arr = arr.filter(s => s.branchId === this.currentUser.branchId);
      } else if (this.staffBranchFilter) {
        arr = arr.filter(s => s.branchId === this.staffBranchFilter);
      }
      if (this.searchStaff) {
        const q = this.searchStaff.toLowerCase();
        arr = arr.filter(s =>
          (s.name || '').toLowerCase().includes(q) ||
          (s.code || '').toLowerCase().includes(q) ||
          (this.branchName(s.branchId) || '').toLowerCase().includes(q)
        );
      }
      return arr;
    },
    // ⭐ v24.0.0: عزل بيانات الاعتماد الحساسة (passwordHash) وإتاحة القائمة فقط للمشرف المصرح
    safeUsersList() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        return [];
      }
      return (this.users || []).map(u => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        branchId: u.branchId || '',
        permissions: { ...(u.permissions || {}) },
      }));
    },
    filteredUsersList() {
      let list = this.safeUsersList || [];
      if (this.usersRoleFilter) {
        list = list.filter(u => u.role === this.usersRoleFilter);
      }
      if (this.searchUsers) {
        const q = this.searchUsers.toLowerCase();
        list = list.filter(u =>
          (u.fullName || '').toLowerCase().includes(q) ||
          (u.username || '').toLowerCase().includes(q) ||
          (this.roleLabel(u.role) || '').toLowerCase().includes(q)
        );
      }
      return list;
    },
  },

  watch: {
    branches: { handler() { this.schedulePersist(); }, deep: true },
    staff: { handler() { this.schedulePersist(); }, deep: true },
    monthlyTargets: { handler() { this.schedulePersist(); }, deep: true },
    monthlyHeroesTargets: { handler() { this.schedulePersist(); }, deep: true },
    monthlyChampionsTargets: { handler() { this.schedulePersist(); }, deep: true },
    users: { handler() { this.persistUsers(); }, deep: true },
    selectedDate(val) {
      const norm = this.normalizeDateStr(val);
      if (norm && norm !== val) {
        this.selectedDate = norm;
        return;
      }
      const ym = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(val) : extractYearMonth(val));
      if (ym && this.monthlyMonth !== ym) {
        this.monthlyMonth = ym;
      }
      this.refreshCharts();
      this.staffPage = 1;
      this._invalidateShareCache();
      this.scheduleSharePrewarm();
      nextTick(() => this.autoDistributeCurrentDay(false, { onlyIfEmpty: true }));
    },
    selectedBranchId(val) {
      if (val && String(this.monthlyBranchId).trim() !== String(val).trim()) {
        this.monthlyBranchId = val;
      }
      this.refreshCharts();
      this.staffPage = 1;
      this._invalidateShareCache();
      this.scheduleSharePrewarm();
      nextTick(() => this.autoDistributeCurrentDay(false, { onlyIfEmpty: true }));
    },
    currentView(val) {
      if (this.alertsDrawerOpen) {
        this.alertsDrawerOpen = false;
      }
      this.setAlertsBodyScrollLock(false);
      if (val !== 'dashboard' && val !== 'kpi') this.safeDestroyChart('staffChartInstance');
      if (val !== 'monthly') this.safeDestroyChart('monthlyChartInstance');
      if (val !== 'analytics') this.safeDestroyChart('trendChartInstance');
      if (val !== 'yoy') this.safeDestroyChart('yoyChartInstance');
      nextTick(() => {
        setTimeout(() => {
          if (val === 'analytics') this.renderTrendChart();
          if (val === 'monthly')   this.renderMonthlyChart();
          if (val === 'yoy')       this.renderYoYChart();
          if ((val === 'dashboard' && this.dashboardTab === 'daily') || val === 'kpi') this.renderStaffChart();
        }, 150);
      });
    },
    dashboardTab(val) {
      if (val === 'daily' && this.currentView === 'dashboard') {
        nextTick(() => {
          if (!this.hasStaffChartData) {
            this.safeDestroyChart('staffChartInstance');
            return;
          }
          const canvas = this.$refs.staffChart;
          if (this.staffChartInstance && this.staffChartInstance.canvas === canvas && canvas && document.body.contains(canvas)) {
            try {
              this.staffChartInstance.resize();
              this.staffChartInstance.update('none');
            } catch (e) {
              this.renderStaffChart();
            }
          } else {
            this.renderStaffChart();
          }
          setTimeout(() => {
            if (this.currentView === 'dashboard' && this.dashboardTab === 'daily' && this.hasStaffChartData) {
              const c = this.$refs.staffChart;
              if (this.staffChartInstance && this.staffChartInstance.canvas === c && c && document.body.contains(c)) {
                try { this.staffChartInstance.resize(); } catch (e) {}
              } else {
                this.renderStaffChart();
              }
            }
          }, 90);
        });
      }
    },
    // ⭐ v25.3.16: مراقبة الفلتر البصري + الانتقال من الحالة الصفرية إلى وجود مبيعات للرسم البياني
    staffSalesFilter() {
      this.staffPage = 1;
    },
    hasStaffChartData(val) {
      if (!val) {
        this.safeDestroyChart('staffChartInstance');
        return;
      }
      if ((this.currentView === 'dashboard' && this.dashboardTab === 'daily') || this.currentView === 'kpi') {
        nextTick(() => {
          this.renderStaffChart();
          setTimeout(() => {
            if (!this.hasStaffChartData) return;
            const c = this.$refs.staffChart;
            if (this.staffChartInstance && this.staffChartInstance.canvas === c && c && document.body.contains(c)) {
              try {
                this.staffChartInstance.resize();
                this.staffChartInstance.update('none');
              } catch (e) {
                this.renderStaffChart();
              }
            } else {
              this.renderStaffChart();
            }
          }, 70);
        });
      }
    },
    alertsDrawerOpen(val) {
      this.setAlertsBodyScrollLock(!!val);
    },
    // ⭐ v25.4.3: توجيه أي استدعاء قديم لـ showSettings = true بسلاسة إلى شاشة الإعدادات الكاملة المستقلة
    showSettings(val) {
      if (val) {
        this.showSettings = false;
        this.openSettings();
      }
    },
    isAnyModalOrDrawerOpen(val) {
      this.setModalBodyScrollLock(!!val);
    },
    analyticsBranchId() { nextTick(() => this.renderTrendChart()); },
    analyticsRange() { nextTick(() => this.renderTrendChart()); },
    monthlyBranchId(val) {
      if (val && String(this.selectedBranchId).trim() !== String(val).trim()) {
        this.selectedBranchId = val;
      }
      nextTick(() => this.renderMonthlyChart());
    },
    monthlyMonth() { nextTick(() => this.renderMonthlyChart()); },
    monthlyDays: { handler() { nextTick(() => this.renderMonthlyChart()); }, deep: true },
    staffRowsComputed: { handler() { nextTick(() => this.renderStaffChart()); }, deep: true },
    yoyBranchId() { this.cancelYoYEdit(); this.showYoYAdjustModal = false; this.showYoYNoteModal = false; nextTick(() => this.renderYoYChart()); },
    yoyYear(val) {
      const y = Number(val) || new Date().getFullYear();
      this.yoySelectedYears = [y, y - 1];
      this.yoyBaseYear = y - 1;
      this.cancelYoYEdit();
      nextTick(() => this.renderYoYChart());
    },
    yoySelectedYears: { handler() { nextTick(() => this.renderYoYChart()); }, deep: true },
    yoyBaseYear() { nextTick(() => this.renderYoYChart()); },
    yoyViewMode() { nextTick(() => this.renderYoYChart()); },
    drawerOpen(val) { if (val) this.initDistDays(); },
    distMonth() { this.initDistDays(); },
    distBranchId() { this.initDistDays(); },
    settings: { handler() { this.saveSettingsToStorage(); }, deep: true },
    branding: { handler() { this.persistBranding(); this._invalidateShareCache(); }, deep: true },
    darkMode() { nextTick(() => this.refreshCharts()); this._invalidateShareCache(); this.scheduleSharePrewarm(); },
    shareOptions: {
      handler() {
        this._invalidateShareCache();
        this.scheduleSharePrewarm();
      },
      deep: true,
    },
    showShareModal(val) {
      if (!val && this._sharePrewarmDebounce) {
        clearTimeout(this._sharePrewarmDebounce);
        this._sharePrewarmDebounce = null;
      }
    },

    // ⭐ v23.3: i18n — مراقبة تغيير اللغة
    currentLang(val) {
      this.applyLanguageAttributes();
      this._invalidateShareCache();
      this.scheduleSharePrewarm();
      nextTick(() => this.refreshCharts());
    },
  },

  methods: {
    // ================================================================
    //  ⭐ v24.5.0: الخريطة الحرارية للفرع (Branch Heatmap Helper)
    // ================================================================
    getBranchHeatmap(branchId) {
      if (this.branchHeatmapMap && this.branchHeatmapMap[branchId]) {
        return this.branchHeatmapMap[branchId];
      }
      return {
        status: 'critical',
        badgeText: this.t('heatmap.critical'),
        icon: '🔴',
        dotColor: '#ef4444',
        textColor: '#f87171',
        bg: 'rgba(239,68,68,0.16)',
        border: 'rgba(239,68,68,0.4)',
        pct: 0,
        sales: 0,
        target: 0
      };
    },

    // ================================================================
    //  ⭐ v25.0.0: مولد وتوزيع الأهداف الذكية (Smart Target Generator)
    // ================================================================
    openSmartTargetModal() {
      if (!this.canEditTarget) {
        this.showToast(this.t('smartTarget.toast.permissionDenied'), 'error');
        return;
      }
      const curMonth = this.monthlyMonth || localMonthStr();
      const [y, m] = curMonth.split('-').map(Number);
      const prevDate = new Date(y, m - 2, 1);
      const prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

      this.smartTargetForm.targetMonth = curMonth;
      this.smartTargetForm.baselineMonth = prevMonthStr;
      this.smartTargetForm.growthRate = 10;
      this.calculateSmartTargetProposals();
      this.showSmartTargetModal = true;
    },

    calculateSmartTargetProposals() {
      const baseMonth = this.smartTargetForm.baselineMonth;
      const targetMonth = this.smartTargetForm.targetMonth;
      const growthMultiplier = 1 + (Number(this.smartTargetForm.growthRate) || 0) / 100;
      const branches = this.allowedBranches || [];

      const [by, bm] = baseMonth.split('-').map(Number);
      const bDays = new Date(by, bm, 0).getDate();

      let totalBaselineSales = 0;
      const branchBaseMap = {};

      branches.forEach(b => {
        let bSales = 0;
        for (let d = 1; d <= bDays; d++) {
          const dStr = `${baseMonth}-${String(d).padStart(2, '0')}`;
          const rec = (typeof this.getDayRecord === 'function' ? this.getDayRecord(dStr, b.id, false) : null) || this.daily?.[`${dStr}|${b.id}`];
          if (rec) {
            bSales += this.calcDayRecordSales(rec);
          }
        }
        if (bSales <= 0) {
          bSales = Number(this.monthlyTargets?.[`${baseMonth}|${b.id}`]) || 0;
        }
        branchBaseMap[b.id] = bSales;
        totalBaselineSales += bSales;
      });

      const proposedTotal = Math.round(totalBaselineSales * growthMultiplier);
      this.smartTargetForm.totalCompanyTargetInput = proposedTotal > 0 ? proposedTotal : (branches.length * 50000);

      const proposals = branches.map(b => {
        const histSales = branchBaseMap[b.id] || 0;
        const weightPct = totalBaselineSales > 0 ? (histSales / totalBaselineSales) * 100 : (100 / (branches.length || 1));
        const proposedBase = Math.round(histSales * growthMultiplier) || Math.round((Number(this.smartTargetForm.totalCompanyTargetInput) || 0) * (weightPct / 100));
        const currentTarget = Number(this.monthlyTargets?.[`${targetMonth}|${b.id}`]) || 0;

        return {
          branchId: b.id,
          branchName: b.name,
          historicalSales: Math.round(histSales),
          weightPct: Number(weightPct.toFixed(1)),
          proposedTarget: proposedBase,
          currentTarget
        };
      });

      this.smartTargetForm.branchProposals = proposals;
    },

    onSmartCompanyTargetInput() {
      const totalInput = Number(this.smartTargetForm.totalCompanyTargetInput) || 0;
      if (totalInput <= 0 || !this.smartTargetForm.branchProposals.length) return;
      this.smartTargetForm.branchProposals.forEach(p => {
        p.proposedTarget = Math.round(totalInput * (p.weightPct / 100));
      });
    },

    applySmartTargets() {
      if (!this.canEditTarget) {
        this.showToast(this.t('smartTarget.toast.permissionDenied'), 'error');
        return;
      }
      const targetMonth = this.smartTargetForm.targetMonth;
      let appliedCount = 0;

      if (!this.monthlyTargets) this.monthlyTargets = {};
      if (!this.monthlyHeroesTargets) this.monthlyHeroesTargets = {};
      if (!this.monthlyChampionsTargets) this.monthlyChampionsTargets = {};

      this.smartTargetForm.branchProposals.forEach(p => {
        const val = Math.round(Number(p.proposedTarget) || 0);
        if (val > 0) {
          const key = `${targetMonth}|${p.branchId}`;
          this.monthlyTargets[key] = val;
          this.monthlyHeroesTargets[key] = Math.round(val * 1.15);
          this.monthlyChampionsTargets[key] = Math.round(val * 1.25);
          appliedCount++;
        }
      });

      this.persist();
      this.logActivity(
        this.t('smartTarget.log.title'),
        this.t('smartTarget.log.details', {
          month: targetMonth,
          rate: this.smartTargetForm.growthRate,
          count: appliedCount,
        }),
        { category: 'target', level: 'success' }
      );

      this.showSmartTargetModal = false;
      this.showToast(
        this.t('smartTarget.toast.applied', { count: appliedCount }),
        'success'
      );
    },

    // ================================================================
    //  ⭐ v25.5.0: مركز المساعدة والدليل التشغيلي الحي (Methods)
    // ================================================================
    openHelpCenter(tab = null, targetId = null) {
      const validIds = SAMX_HELP_CENTER.categories.map(c => c.id);
      if (tab && typeof tab === 'string' && validIds.includes(tab)) {
        this.helpCenterTab = tab;
      } else if (!validIds.includes(this.helpCenterTab)) {
        this.helpCenterTab = 'routine';
      }
      this.showHelpCenter = true;
      this.helpCenterSearch = '';
      this.lastReadHelpVersion = APP_VERSION;
      try {
        localStorage.setItem('samx_last_read_help_version', APP_VERSION);
      } catch (e) {}

      if (targetId && typeof targetId === 'string') {
        if (!this.helpExpandedIds.includes(targetId)) {
          this.helpExpandedIds = [...this.helpExpandedIds, targetId];
        }
        this.helpHighlightId = targetId;
        nextTick(() => {
          setTimeout(() => {
            const el = document.getElementById(`help-topic-${targetId}`);
            if (el && typeof el.scrollIntoView === 'function') {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
          }, 90);
        });
        setTimeout(() => {
          if (this.helpHighlightId === targetId) this.helpHighlightId = '';
        }, 2600);
      } else {
        this.helpHighlightId = '';
      }

      if (this.helpCenterTab === 'system') {
        this.checkHelpSystemHealth(true);
      }
    },

    setHelpCenterTab(tabId) {
      const validIds = SAMX_HELP_CENTER.categories.map(c => c.id);
      if (!validIds.includes(tabId)) return;
      this.helpCenterTab = tabId;
      if (tabId === 'system' && this.helpHealthStatus === 'idle') {
        this.checkHelpSystemHealth(true);
      }
    },

    closeHelpCenter() {
      this.showHelpCenter = false;
      this.helpCenterSearch = '';
      this.helpHighlightId = '';
    },

    toggleHelpAccordion(topicId) {
      if (!topicId) return;
      if (this.helpExpandedIds.includes(topicId)) {
        this.helpExpandedIds = this.helpExpandedIds.filter(id => id !== topicId);
      } else {
        this.helpExpandedIds = [...this.helpExpandedIds, topicId];
      }
    },

    isHelpAccordionOpen(topicId) {
      if ((this.helpCenterSearch || '').trim().length > 0) return true;
      return this.helpExpandedIds.includes(topicId);
    },

    applyHelpQuickSearch(term) {
      this.helpCenterSearch = String(term || '');
    },

    splitHelpHighlight(text, query) {
      const source = String(text || '');
      const q = String(query || '').trim();
      if (!q) return [{ text: source, match: false }];
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(${escaped})`, 'gi');
      const parts = source.split(regex);
      return parts.filter(p => p.length > 0).map(p => ({
        text: p,
        match: p.toLowerCase() === q.toLowerCase(),
      }));
    },

    goToDailyOpsFromHelp() {
      this.closeHelpCenter();
      if (typeof this.openDashboardTab === 'function') {
        this.openDashboardTab('daily');
      } else {
        this.currentView = 'dashboard';
        this.dashboardTab = 'daily';
      }
    },

    async checkHelpSystemHealth(silent = false) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.helpHealthStatus = 'offline';
        this.helpHealthLatencyMs = null;
        this.helpHealthCheckedAt = new Date().toLocaleTimeString(this.currentLang === 'ar' ? 'ar-SA' : 'en-US', {
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        if (!silent) this.showToast(this.t('helpUi.health.toastOffline'), 'warning');
        return false;
      }

      this.helpHealthStatus = 'checking';
      const startedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      try {
        const res = await fetch(`/api/health?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
        });
        const elapsed = Math.max(1, Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - startedAt));
        this.helpHealthCheckedAt = new Date().toLocaleTimeString(this.currentLang === 'ar' ? 'ar-SA' : 'en-US', {
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.helpHealthStatus = 'online';
        this.helpHealthLatencyMs = elapsed;
        if (!silent) this.showToast(this.t('helpUi.health.toastOnline'), 'success');
        return true;
      } catch (e) {
        this.helpHealthStatus = 'error';
        this.helpHealthLatencyMs = null;
        this.helpHealthCheckedAt = new Date().toLocaleTimeString(this.currentLang === 'ar' ? 'ar-SA' : 'en-US', {
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
        if (!silent) this.showToast(this.t('helpUi.health.toastError'), 'warning');
        return false;
      }
    },

    async refreshVersionAndClearCache() {
      if (this.helpRefreshingCache) return;
      this.helpRefreshingCache = true;
      this.showToast(this.t('helpUi.health.toastRefreshing'), 'info');
      try {
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const reg of regs) {
            try { await reg.update(); } catch (e) {}
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              reg.waiting.postMessage({ type: 'CLEAR_ALL_CACHES' });
            }
            if (reg.active) {
              reg.active.postMessage({ type: 'CLEAR_ALL_CACHES' });
            }
          }
        }
      } catch (e) {
        console.warn('[PWA] help refresh cache error:', e);
      }
      if (typeof caches !== 'undefined' && caches && typeof caches.keys === 'function') {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        } catch (e) {}
      }
      setTimeout(() => {
        this._isReloading = true;
        const url = new URL(window.location.href);
        url.searchParams.set('reload', Date.now().toString());
        window.location.replace(url.toString());
      }, 450);
    },

    printHelpCenter() {
      const isAr = this.currentLang === 'ar';
      const restricted = this.isHelpRestrictedUser;
      const companyName = this.activeCompanyName || 'SAMX';
      const versionStr = APP_VERSION;
      const printDate = new Date().toLocaleString(isAr ? 'ar-SA' : 'en-US', {
        year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
      });
      const printedBy = this.currentUser ? (this.currentUser.fullName || this.currentUser.username) : companyName;

      // 1. تجميع كافة الأقسام والمواضيع المصرح بها لدور المستخدم الحالي
      const categoriesHtml = SAMX_HELP_CENTER.categories
        .map(cat => {
          const catTitle = isAr ? cat.title.ar : cat.title.en;
          const catDesc = isAr ? cat.desc.ar : cat.desc.en;
          const topicsHtml = (cat.topics || [])
            .filter(t => !(t.requiresEntry && restricted))
            .map(t => {
              const title = isAr ? t.title.ar : t.title.en;
              const content = isAr ? t.content.ar : t.content.en;
              const formula = t.formula || t.formulaAr ? (isAr ? (t.formulaAr || t.formula) : (t.formula || t.formulaAr)) : '';
              const example = t.example ? (isAr ? t.example.ar : t.example.en) : '';
              const tip = t.tips ? (isAr ? t.tips.ar : t.tips.en) : '';

              return `
                <div class="topic-card">
                  <div class="topic-header">
                    <span class="topic-badge">${t.badge || '•'}</span>
                    <h3 class="topic-title">${title}</h3>
                  </div>
                  <div class="topic-body">${content.replace(/\n/g, '<br>')}</div>
                  ${formula ? `
                    <div class="formula-box">
                      <span class="formula-icon">📐</span>
                      <div>
                        <strong class="formula-label">${this.t('helpUi.formulaLabelOfficial')}</strong>
                        <span class="formula-code">${formula}</span>
                      </div>
                    </div>
                  ` : ''}
                  ${example ? `<div class="tip-box"><strong>${this.t('helpUi.exampleLabel')}</strong> ${example}</div>` : ''}
                  ${tip ? `<div class="tip-box">${tip}</div>` : ''}
                </div>
              `;
            }).join('');

          return `
            <section class="guide-section">
              <div class="section-header">
                <div class="section-icon">${cat.icon}</div>
                <div>
                  <h2 class="section-title">${catTitle}</h2>
                  <p class="section-desc">${catDesc}</p>
                </div>
              </div>
              <div class="topics-grid">
                ${topicsHtml}
              </div>
            </section>
          `;
        }).join('');

      // 2. بناء وثيقة طباعة معزولة بمواصفات قياسية (A4 Portrait)
      const fullDocHtml = `<!DOCTYPE html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <title>${companyName} — ${this.t('helpUi.printDocTitle')} (v${versionStr})</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif;
      background: #ffffff !important;
      color: #0f172a !important;
      font-size: 10.5pt;
      line-height: 1.5;
    }
    .print-header {
      border-bottom: 2.5px solid #d4a84b;
      padding-bottom: 12px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .header-branding {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .header-logo-badge {
      background: #0b1220;
      color: #d4a84b;
      border: 1.5px solid #d4a84b;
      border-radius: 8px;
      width: 44px;
      height: 44px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      font-weight: 900;
    }
    .header-titles h1 {
      margin: 0;
      font-size: 15pt;
      color: #0b1220;
      font-weight: 900;
      letter-spacing: -0.3px;
    }
    .header-titles p {
      margin: 2px 0 0;
      font-size: 9pt;
      color: #64748b;
      font-weight: 600;
    }
    .header-meta {
      text-align: ${isAr ? 'left' : 'right'};
      font-size: 8pt;
      color: #64748b;
      line-height: 1.45;
    }
    .header-meta strong {
      color: #0f172a;
    }
    .guide-section {
      margin-bottom: 20px;
      page-break-inside: auto;
    }
    .section-header {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-${isAr ? 'right' : 'left'}: 4.5px solid #d4a84b;
      border-radius: 6px;
      padding: 8px 12px;
      margin-bottom: 10px;
      display: flex;
      align-items: center;
      gap: 10px;
      page-break-inside: avoid;
      page-break-after: avoid;
    }
    .section-icon {
      font-size: 16pt;
    }
    .section-title {
      margin: 0;
      font-size: 12pt;
      font-weight: 800;
      color: #0f172a;
    }
    .section-desc {
      margin: 1px 0 0;
      font-size: 8pt;
      color: #64748b;
    }
    .topics-grid {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .topic-card {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 10px 14px;
      page-break-inside: avoid;
    }
    .topic-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .topic-badge {
      background: #f1f5f9;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 8pt;
      font-weight: 800;
      min-width: 22px;
      text-align: center;
    }
    .topic-title {
      margin: 0;
      font-size: 10.5pt;
      font-weight: 800;
      color: #1e293b;
    }
    .topic-body {
      font-size: 9pt;
      color: #334155;
      line-height: 1.55;
    }
    .formula-box {
      background: #f0fdf4;
      border: 1px dashed #86efac;
      border-radius: 6px;
      padding: 6px 10px;
      margin-top: 8px;
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 9pt;
      color: #166534;
    }
    .formula-icon {
      font-size: 12pt;
    }
    .formula-label {
      font-size: 8pt;
      color: #15803d;
      display: block;
    }
    .formula-code {
      font-family: Consolas, monospace;
      font-weight: bold;
    }
    .tip-box {
      background: #fffbeb;
      border-${isAr ? 'right' : 'left'}: 3.5px solid #d4a84b;
      border-radius: 4px;
      padding: 6px 10px;
      margin-top: 8px;
      font-size: 8.5pt;
      color: #92400e;
      line-height: 1.45;
    }
    .tags-container {
      display: flex;
      gap: 4px;
      flex-wrap: wrap;
      margin-top: 6px;
    }
    .tag {
      font-size: 7.5pt;
      background: #f8fafc;
      color: #64748b;
      padding: 1px 6px;
      border-radius: 4px;
      border: 1px solid #e2e8f0;
    }
    .print-footer {
      border-top: 1px solid #cbd5e1;
      margin-top: 24px;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 8pt;
      color: #64748b;
      page-break-before: auto;
    }
  </style>
</head>
<body>
  <header class="print-header">
    <div class="header-branding">
      <div class="header-logo-badge">SX</div>
      <div class="header-titles">
        <h1>${companyName}</h1>
        <p>${this.t('helpUi.printDocTitle')}</p>
      </div>
    </div>
    <div class="header-meta">
      <div><strong>${this.t('helpUi.printSystemVersion')}</strong> v${versionStr}</div>
      <div><strong>${this.t('helpUi.printExportDate')}</strong> ${printDate}</div>
      <div><strong>${this.t('helpUi.printUser')}</strong> ${printedBy}</div>
    </div>
  </header>

  <main>
    ${categoriesHtml}
  </main>

  <footer class="print-footer">
    <span>${companyName} • v${versionStr}</span>
    <span>© ${new Date().getFullYear()} ${companyName} — ${this.t('helpUi.printOfficialRef')}</span>
  </footer>
</body>
</html>`;

      // 3. الحقن في iframe مخفي ومعزول بالكامل
      let iframe = document.getElementById('samx-print-frame');
      if (iframe) {
        try { iframe.remove(); } catch (e) {}
      }

      iframe = document.createElement('iframe');
      iframe.id = 'samx-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = 'none';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      const frameDoc = iframe.contentWindow || iframe.contentDocument;
      const targetDoc = frameDoc.document || frameDoc;

      targetDoc.open();
      targetDoc.write(fullDocHtml);
      targetDoc.close();

      this.showToast(
        this.t('helpUi.toast.preparingPrint'),
        'info'
      );

      // استدعاء print من داخل الـ iframe بعد اكتمال التحميل
      setTimeout(() => {
        try {
          if (iframe.contentWindow) {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
          }
        } catch (err) {
          console.warn('[Print] Iframe print exception, fallback to window.print():', err);
          window.print();
        }
      }, 400);
    },

    // ================================================================
    //  ⭐ v23.3: i18n — دوال الترجمة
    // ================================================================
    // ⭐ v23.10: اهتزاز خفيف (Haptic Feedback)
    vibrate(pattern = 10) {
      try {
        if (navigator.vibrate) navigator.vibrate(pattern);
      } catch (e) { /* لا شيء — بعض المتصفحات تحظر */ }
    },

    // ⭐ v25.4.14: تنقل سريع بزر Enter داخل صف الموظف (المبيعات → ATV → UPT → الموظف الحاضر التالي)
    onStaffInputEnter(staffId, field = 'sales') {
      const focusSelector = (selector) => {
        setTimeout(() => {
          const matches = Array.from(document.querySelectorAll(selector));
          const el = matches.find(node => node.offsetParent !== null && !node.disabled) || matches[0];
          if (el) {
            el.focus();
            el.select();
            return;
          }
          if (document.activeElement && document.activeElement.blur) {
            document.activeElement.blur();
          }
        }, 30);
      };

      const row = this.staffRowsComputed.find(s => s.id === staffId);
      if (field === 'sales') {
        if (row && row.present) {
          focusSelector(`input[data-staff-atv="${staffId}"]`);
          return;
        }
        // إذا كان موظف راحة في وضع المرتجع، أغلق أو انتقل للموظف التالي القابل للإدخال
        const editable = this.staffRowsComputed.filter(s => s.present || s.isOffDayReturn);
        const curIdx = editable.findIndex(s => s.id === staffId);
        if (curIdx >= 0 && curIdx < editable.length - 1) {
          focusSelector(`input[data-staff-sales="${editable[curIdx + 1].id}"]`);
        } else if (document.activeElement && document.activeElement.blur) {
          document.activeElement.blur();
        }
        return;
      }

      if (field === 'atv') {
        focusSelector(`input[data-staff-upt="${staffId}"]`);
        return;
      }

      // field === 'upt' → الموظف الحاضر التالي
      const present = this.staffRowsComputed.filter(s => s.present);
      const idx = present.findIndex(s => s.id === staffId);
      if (idx < 0 || idx >= present.length - 1) {
        if (document.activeElement && document.activeElement.blur) {
          document.activeElement.blur();
        }
        return;
      }
      focusSelector(`input[data-staff-sales="${present[idx + 1].id}"]`);
    },

    onSalesEnter(staffId) {
      this.onStaffInputEnter(staffId, 'sales');
    },

    // ⭐ v25.3.16: شارة مستوى الموظف للعرض التنفيذي الهادئ والبطاقات المدمجة
    getStaffTierMeta(row) {
      if (!row || !row.present) {
        return { key: 'absent', label: this.t('staffSection.tier.absent'), tone: 'muted' };
      }
      if (Number(row.championsTarget) > 0 && Number(row.championsPct) >= 100) {
        return { key: 'champions', label: this.t('staffSection.tier.champions'), tone: 'champions' };
      }
      if (Number(row.heroesTarget) > 0 && Number(row.heroesPct) >= 100) {
        return { key: 'challenge', label: this.t('staffSection.tier.challenge'), tone: 'gold' };
      }
      if (Number(row.target) > 0 && Number(row.pct) >= 100) {
        return { key: 'basic', label: this.t('staffSection.tier.basic'), tone: 'success' };
      }
      return {
        key: 'remaining',
        label: this.t('staffSection.tier.remaining'),
        tone: Number(row.pct) >= 70 ? 'warning' : (Number(row.sales) > 0 ? 'danger' : 'muted'),
      };
    },

    // ⭐ v25.3.16: نص الفارق المتبقي/الفائض لمستويات التارجت داخل بطاقة البطل الموحدة
    heroTargetDiffText(targetVal) {
      const target = Math.round(Number(targetVal) || 0);
      if (target <= 0) return this.t('heroKpi.target.notSet');
      const sales = Number(this.branchSales) || 0;
      const diff = Math.round(sales - target);
      if (diff >= 0) {
        return this.t('heroKpi.target.exceededShort', '', { amount: this.formatSAR(diff) });
      }
      return this.t('heroKpi.target.remainingShort', '', { amount: this.formatSAR(Math.abs(diff)) });
    },

    // ⭐ v25.3.18: دوال مساعدة لمركز الذكاء الإحصائي ومحاكي «ماذا لو؟»
    setInsightsPreset(preset) {
      this.insightsPeriodPreset = preset;
      if (preset === 'custom') {
        const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
        const anchor = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.todayStr;
        if (!this.insightsCustomStart || !this.insightsCustomEnd) {
          const def = engine ? engine.getPresetRange('mtd', anchor) : { startDate: anchor, endDate: anchor };
          this.insightsCustomStart = def.startDate;
          this.insightsCustomEnd = def.endDate;
        }
      }
    },

    resetWhatIf() {
      this.whatIfAdjustments = {
        invoicesDeltaPct: 0,
        uptDelta: 0,
        aurDelta: 0,
      };
    },

    // ⭐ v25.4.11: أدوات الوحدات التحليلية الأربع في مركز الذكاء الإحصائي
    resetMonthEndSim() {
      this.monthEndSim = {
        atvDelta: 0,
        uptDelta: 0,
        extraInvoicesPerDay: 0,
      };
    },

    formatSicBriefText(desc, plainMoney = false) {
      if (!desc || !desc.key) return '';
      const moneyKeys = new Set(['surplus', 'deficit', 'dailyDeficit', 'impact', 'sales', 'salesAmount', 'atv']);
      const formatted = {};
      if (desc.params && typeof desc.params === 'object') {
        for (const [k, v] of Object.entries(desc.params)) {
          if (moneyKeys.has(k)) {
            formatted[k] = plainMoney ? this._formatReportPlainMoney(v) : this.formatSAR(v);
          } else {
            formatted[k] = v;
          }
        }
      }
      return this.t(desc.key, '', formatted);
    },

    formatSicBriefDirective(brief, plainMoney = false) {
      if (!brief || !brief.directive) return '—';
      const base = this.formatSicBriefText(brief.directive, plainMoney);
      if (brief.qualityStar && brief.qualityStar.name && brief.qualityStar.upt && brief.qualityStar.atv > 0) {
        const atvStr = plainMoney
          ? `${this.formatNum(Math.round(brief.qualityStar.atv))} ${this.currencySymbol}`
          : this.formatSAR(brief.qualityStar.atv);
        const suffix = this.t('sic.brief.dir.qualityStarSuffix', '', {
          name: brief.qualityStar.name,
          upt: brief.qualityStar.upt,
          atv: atvStr,
        });
        return `${base} ${suffix}`;
      }
      return base;
    },

    // ⭐ v25.4.16: سطر KPI الكامل لكل موظف داخل بطاقة مشاركة اليوم 4:5 (محمي من القسمة على صفر وNaN)
    hasStaffSummaryKpi(s) {
      if (!s || s.isOffDayReturn || !s.present) return false;
      const sales = Number(s.sales);
      const atv = Number(s.atv);
      const upt = Number(s.upt);
      if (!Number.isFinite(sales) || sales <= 0 || !Number.isFinite(atv) || atv <= 0) return false;
      const derived = computeStaffDerivedCounts(sales, atv, Number.isFinite(upt) && upt > 0 ? upt : 0);
      return derived.hasDerived && derived.invoices > 0;
    },

    getStaffSummaryKpiParts(s) {
      if (!this.hasStaffSummaryKpi(s)) return null;
      const sales = Number(s.sales);
      const atv = Number(s.atv);
      const upt = Number(s.upt);
      const hasUpt = Number.isFinite(upt) && upt > 0;
      const derived = computeStaffDerivedCounts(sales, atv, hasUpt ? upt : 0);
      if (!derived.hasDerived || derived.invoices <= 0) return null;
      return {
        atv: this.formatNum(Math.round(atv)),
        upt: hasUpt ? upt.toFixed(2) : null,
        invoices: this.formatNum(derived.invoices),
        pieces: hasUpt ? this.formatNum(derived.pieces) : null,
        hasUpt,
      };
    },

    async copyExecutiveBriefForWhatsApp() {
      const intel = this.statisticalIntelligence;
      const brief = this.sicExecutiveBrief;
      if (!intel || !brief) return;
      const scopeBranchId = intel.scope && intel.scope.branchId ? intel.scope.branchId : '';
      const matchedBranch = scopeBranchId && Array.isArray(this.branches)
        ? this.branches.find(b => b && b.id === scopeBranchId && b.name)
        : null;
      const rawScopeName = intel.scope && intel.scope.branchName ? intel.scope.branchName : '';
      const branchLabel = (matchedBranch && matchedBranch.name)
        ? matchedBranch.name
        : (rawScopeName && rawScopeName !== scopeBranchId
          ? rawScopeName
          : this.t('sic.scope.allBranches'));
      const summary = intel.summary || {};
      const basicTarget = intel.targets && intel.targets.basic ? intel.targets.basic : {};
      const actualSalesVal = Math.round(Number(summary.sales) || 0);
      const targetSalesVal = Math.round(Number(basicTarget.target) || 0);
      const actualSales = this.formatNum(actualSalesVal);
      const targetSales = targetSalesVal > 0 ? this.formatNum(targetSalesVal) : '—';
      const achPct = targetSalesVal > 0 ? Number(basicTarget.achievementPct || 0).toFixed(1) : '0.0';
      const atv = this.formatNum(Math.round(Number(summary.atv) || 0));
      const upt = Number(summary.upt || 0).toFixed(2);
      const winText = this.formatSicBriefText(brief.win, true);
      const gapText = this.formatSicBriefText(brief.gap, true);
      const dirText = this.formatSicBriefDirective(brief, true);
      const message = [
        this.t('sic.brief.wa.header', '', { branch: branchLabel }),
        this.t('sic.brief.wa.period', '', {
          start: intel.period.startDate,
          end: intel.period.endDate,
        }),
        '',
        this.t('sic.brief.wa.sales', '', {
          actual: actualSales,
          target: targetSales,
          pct: achPct,
        }),
        this.t('sic.brief.wa.quality', '', { atv, upt }),
        '',
        this.t('sic.brief.wa.win', '', { text: winText }),
        this.t('sic.brief.wa.gap', '', { text: gapText }),
        this.t('sic.brief.wa.dir', '', { text: dirText }),
      ].join('\n');

      let copied = false;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(message);
          copied = true;
        }
      } catch (e) {}

      if (!copied) {
        try {
          const ta = document.createElement('textarea');
          ta.value = message;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          ta.style.pointerEvents = 'none';
          document.body.appendChild(ta);
          ta.select();
          ta.setSelectionRange(0, message.length);
          copied = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch (e) {}
      }

      if (copied) {
        this.execBriefCopied = true;
        if (this._execBriefCopyTimer) clearTimeout(this._execBriefCopyTimer);
        this._execBriefCopyTimer = setTimeout(() => {
          this.execBriefCopied = false;
          this._execBriefCopyTimer = null;
        }, 2000);
        this.showToast(this.t('sic.brief.copiedToast'), 'success');
      } else {
        this.showToast(this.t('sic.brief.copyFailed'), 'warning');
      }
    },

    radarWeakDayText(rad) {
      const wd = rad && rad.weakestDay;
      if (!wd || wd.status === 'insufficient') return this.t('sic.radar.weakDay.insufficient');
      const dayName = this.sicDayLabel(wd.dow);
      const pct = Math.abs(Number(wd.diffPct) || 0).toFixed(1);
      if (wd.status === 'alert') {
        return this.t('sic.radar.weakDay.alert', '', {
          day: dayName,
          pct,
          weakAvg: this.formatSAR(wd.weakAvg),
          restAvg: this.formatSAR(wd.restAvg),
        });
      }
      return this.t('sic.radar.weakDay.ok', '', { day: dayName, pct });
    },

    radarConcentrationText(rad) {
      const c = rad && rad.concentration;
      if (!c || c.status === 'insufficient') return this.t('sic.radar.concentration.insufficient');
      if (c.status === 'alert') {
        return this.t('sic.radar.concentration.alert', '', { name: c.sellerName, pct: c.sharePct });
      }
      return this.t('sic.radar.concentration.ok', '', { name: c.sellerName, pct: c.sharePct });
    },

    radarQualityBleedText(rad) {
      const q = rad && rad.qualityBleed;
      if (!q || q.status === 'insufficient') return this.t('sic.radar.qualityBleed.insufficient');
      if (q.status === 'alert') {
        const seq = (q.streak || []).map(p => Number(p.upt).toFixed(2)).join(' → ');
        return this.t('sic.radar.qualityBleed.alert', '', {
          seq,
          drop: Number(q.dropDelta || 0).toFixed(2),
        });
      }
      return this.t('sic.radar.qualityBleed.ok');
    },

    radarStaffBleedText(rad) {
      const s = rad && rad.staffQualityBleed;
      if (!s || s.status === 'insufficient') return this.t('sic.radar.staffBleed.insufficient');
      if (s.status === 'alert' && Array.isArray(s.alerts) && s.alerts.length > 0) {
        const top = s.alerts[0];
        const seq = (top.streak || []).map(p => Number(p.upt).toFixed(2)).join(' → ');
        const drop = Number(top.dropDelta || 0).toFixed(2);
        if (s.alerts.length > 1) {
          return this.t('sic.radar.staffBleed.alertMulti', '', {
            name: top.name,
            more: s.alerts.length - 1,
            seq,
            drop,
          });
        }
        return this.t('sic.radar.staffBleed.alert', '', {
          name: top.name,
          seq,
          drop,
        });
      }
      return this.t('sic.radar.staffBleed.ok');
    },

    formatSicRecText(key, params) {
      const moneyKeys = new Set([
        'deficit', 'surplus', 'gainSar', 'aurStep', 'currentAur',
        'branchAtv', 'networkAtv', 'opportunitySar', 'sales', 'expected',
        'weekendAvg', 'weekdayAvg', 'requiredDaily', 'currentDaily',
      ]);
      const formatted = {};
      if (params && typeof params === 'object') {
        for (const [k, v] of Object.entries(params)) {
          formatted[k] = moneyKeys.has(k) ? this.formatSAR(v) : v;
        }
      }
      return this.t(key, '', formatted);
    },

    formatPrintRecText(key, params) {
      const moneyKeys = new Set([
        'deficit', 'surplus', 'gainSar', 'aurStep', 'currentAur',
        'branchAtv', 'networkAtv', 'opportunitySar', 'sales', 'expected',
        'weekendAvg', 'weekdayAvg', 'requiredDaily', 'currentDaily',
      ]);
      const formatted = {};
      if (params && typeof params === 'object') {
        for (const [k, v] of Object.entries(params)) {
          formatted[k] = moneyKeys.has(k) ? this._formatReportPlainMoney(v) : v;
        }
      }
      return this.t(key, '', formatted);
    },

    sicDayLabel(dow) {
      const dayKeys = ['days.sun', 'days.mon', 'days.tue', 'days.wed', 'days.thu', 'days.fri', 'days.sat'];
      return this.t(dayKeys[Number(dow) || 0] || 'days.sun');
    },

    formatSignedPct(val) {
      if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
      const n = Number(val);
      return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
    },

    formatSignedNum(val) {
      const n = Math.round(Number(val) || 0);
      if (n === 0) return '0';
      return (n > 0 ? '+' : '-') + this.formatNum(Math.abs(n));
    },

    formatSignedSAR(val) {
      const n = Math.round(Number(val) || 0);
      if (n === 0) return this.formatSAR(0);
      return (n > 0 ? '+' : '-') + this.formatSAR(Math.abs(n));
    },

    healthGaugeDashOffset(score) {
      const circ = 2 * Math.PI * 44; // r = 44 => ~276.46
      const pct = Math.max(0, Math.min(100, Number(score) || 0)) / 100;
      return (circ * (1 - pct)).toFixed(2);
    },

    // ================================================================
    //  ⭐ v25.3.19: منظومة تقرير أداء المعرض الشامل + التصدير الثلاثي
    // ================================================================
    _computeReportPresetDates(preset) {
      const engine = typeof window !== 'undefined' ? window.SAMXStatsEngine : null;
      const anchor = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.todayStr;
      if (!engine) return { startDate: anchor, endDate: anchor };

      if (preset === 'thisWeek') {
        // Saudi / GCC business week starts Sunday (dow = 0)
        const dow = engine.getDayOfWeek(anchor);
        const startDate = engine.shiftDate(anchor, -dow) || anchor;
        return { startDate, endDate: anchor };
      }
      if (preset === 'last7' || preset === 'lastMonth' || preset === 'mtd') {
        return engine.getPresetRange(preset, anchor);
      }
      return engine.getPresetRange('mtd', anchor);
    },

    openPeriodReport(branchId = '') {
      const allowed = this.allowedBranches || [];
      if (allowed.length === 1) {
        this.reportBranchId = allowed[0].id;
      } else if (branchId && allowed.some(b => b.id === branchId)) {
        this.reportBranchId = branchId;
      } else if (this.selectedBranchId && allowed.some(b => b.id === this.selectedBranchId)) {
        this.reportBranchId = this.selectedBranchId;
      } else if (allowed.length > 0) {
        this.reportBranchId = allowed[0].id;
      } else {
        this.reportBranchId = '';
      }

      this.reportPreset = 'mtd';
      const range = this._computeReportPresetDates('mtd');
      this.reportStartDate = range.startDate;
      this.reportEndDate = range.endDate;
      this.openView('periodReport');
    },

    setReportPreset(preset) {
      this.reportPreset = preset;
      if (preset === 'custom') {
        if (!this.reportStartDate || !this.reportEndDate) {
          const def = this._computeReportPresetDates('mtd');
          this.reportStartDate = def.startDate;
          this.reportEndDate = def.endDate;
        }
        return;
      }
      const range = this._computeReportPresetDates(preset);
      this.reportStartDate = range.startDate;
      this.reportEndDate = range.endDate;
    },

    onReportDateChange() {
      this.reportPreset = 'custom';
      if (this.reportStartDate && this.reportEndDate && this.reportStartDate > this.reportEndDate) {
        const tmp = this.reportStartDate;
        this.reportStartDate = this.reportEndDate;
        this.reportEndDate = tmp;
        this.showToast(this.t('pr.controls.dateSwapped'), 'info');
      }
    },

    formatReportPlainMoney(amount) {
      return this._formatReportPlainMoney(amount);
    },

    togglePeriodStaffSort(colKey) {
      if (this.reportStaffSortKey === colKey) {
        this.reportStaffSortDir = this.reportStaffSortDir === 'desc' ? 'asc' : 'desc';
      } else {
        this.reportStaffSortKey = colKey;
        this.reportStaffSortDir = 'desc';
      }
    },

    periodStaffSortIndicator(colKey) {
      if (this.reportStaffSortKey !== colKey) return '↕';
      return this.reportStaffSortDir === 'asc' ? '↑' : '↓';
    },

    formatPeriodMonthName(monthKey) {
      if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
      try {
        const y = Number(monthKey.slice(0, 4));
        const m = Number(monthKey.slice(5, 7)) - 1;
        const dt = new Date(y, m, 15);
        return new Intl.DateTimeFormat(
          this.currentLang === 'en' ? 'en-US' : 'ar-SA-u-ca-gregory',
          { month: 'long', year: 'numeric' }
        ).format(dt);
      } catch (e) {
        return monthKey;
      }
    },

    _formatReportPlainMoney(amount) {
      const val = Math.round(Number(amount) || 0);
      const unit = this.currentLang === 'en' ? 'SAR' : 'ر.س';
      return `${this.formatNum(val)} ${unit}`;
    },

    _formatReportSignedPlainMoney(amount) {
      const val = Math.round(Number(amount) || 0);
      const sign = val > 0 ? '+' : (val < 0 ? '-' : '');
      return `${sign}${this._formatReportPlainMoney(Math.abs(val))}`;
    },

    buildPeriodReportText() {
      const analysis = this.periodReportAnalysis;
      if (!analysis) return '';

      const isEn = this.currentLang === 'en';
      const branchLabel = this.periodReportBranchObj
        ? this.periodReportBranchObj.name
        : this.t('pr.header.allBranchesName', '', { count: (this.allowedBranches || []).length });
      const p = analysis.period;
      const s = analysis.summary;
      const sep = '━━━━━━━━━━━━━━';
      const lines = [];

      lines.push(this.t('pr.text.title', '', { company: this.activeCompanyName }));
      lines.push(this.t('pr.text.branch', '', { branch: branchLabel }));
      lines.push(this.t('pr.text.period', '', {
        start: p.startDate,
        end: p.endDate,
        total: p.totalDays,
        recorded: p.recordedDays,
      }));
      lines.push(sep);

      // Performance & Quality
      lines.push(this.t('pr.text.sectionPerf'));
      lines.push(this.t('pr.text.totalSales', '', { sales: this._formatReportPlainMoney(s.sales) }));
      lines.push(this.t('pr.text.avgDaily', '', { avg: this._formatReportPlainMoney(s.avgDailySales) }));

      const singleMonth = this.periodReportSingleMonthRef;
      if (singleMonth) {
        lines.push(this.t('pr.text.monthRef', '', {
          pct: singleMonth.pct.toFixed(1),
          target: this._formatReportPlainMoney(singleMonth.target),
        }));
      }

      if (this.reportShowGrowth) {
        const dr = analysis.drivers;
        if (dr && dr.hasPrevious && dr.salesGrowthPct !== null) {
          const sign = dr.salesGrowthPct > 0 ? '+' : '';
          lines.push(this.t('pr.text.growth', '', {
            sign,
            pct: Number(dr.salesGrowthPct).toFixed(1),
            diff: this._formatReportSignedPlainMoney(dr.salesDeltaSar),
          }));
        }
      }

      lines.push(this.t('pr.text.quality', '', {
        invoices: this.formatNum(s.invoices),
        pieces: this.formatNum(s.pieces),
        atv: this.formatNum(Math.round(s.atv)),
        upt: Number(s.upt || 0).toFixed(2),
        aur: this.formatNum(Math.round(s.aur)),
      }));

      // Target Status (Selected Days Only)
      lines.push(sep);
      lines.push(this.t('pr.text.sectionTargets'));
      for (const tier of this.periodReportTargetRows) {
        const icon = !tier.hasTarget ? '⚪' : (tier.diff >= 0 ? '🟢' : (tier.pct >= 75 ? '🟡' : '🔴'));
        const statusStr = !tier.hasTarget
          ? this.t('pr.targets.noTarget')
          : (tier.diff >= 0
            ? this.t('pr.targets.surplus', '', { amount: '+' + this._formatReportPlainMoney(tier.surplus) })
            : this.t('pr.targets.deficit', '', { amount: '-' + this._formatReportPlainMoney(tier.deficit) }));
        lines.push(this.t('pr.text.targetLine', '', {
          icon,
          label: tier.label,
          pct: tier.hasTarget ? tier.pct.toFixed(1) : '0.0',
          target: tier.hasTarget ? this._formatReportPlainMoney(tier.target) : '—',
          status: statusStr,
        }));
      }

      // Staff Performance (if enabled)
      if (this.reportShowStaff && this.periodReportStaffRows.length > 0) {
        lines.push(sep);
        lines.push(this.t('pr.text.sectionStaff'));
        for (const row of this.periodReportStaffRows) {
          const crown = row.isTopSeller ? ' 👑' : '';
          const absent = row.offDays > 0
            ? ` (${this.t('pr.staff.absentTag', '', { days: row.offDays })})`
            : '';
          const baseLine = this.t('pr.text.staffLine', '', {
            rank: row.rank,
            name: row.name,
            crown,
            worked: row.workingDays,
            total: row.totalPeriodDays,
            absent,
            sales: this._formatReportPlainMoney(row.sales),
            pct: Number(row.achievementPct || 0).toFixed(0),
          });
          const kpiParts = [];
          if (row.weightedATV !== null && row.weightedATV > 0) kpiParts.push(`ATV: ${this.formatNum(Math.round(row.weightedATV))} ${this.currencySymbol}`);
          if (row.weightedUPT !== null && row.weightedUPT > 0) kpiParts.push(`UPT: ${Number(row.weightedUPT).toFixed(2)}`);
          lines.push(kpiParts.length > 0 ? `${baseLine} | ${kpiParts.join(' • ')}` : baseLine);
        }
        lines.push(this.t('pr.text.staffTotal', '', {
          sales: this._formatReportPlainMoney(this.periodReportTeamTotals.sales),
        }));
      }

      // Statistical Intelligence Summary (if enabled)
      if (this.reportShowStats) {
        lines.push(sep);
        lines.push(this.t('pr.text.sectionStats'));
        const gradeLabel = analysis.health?.hasData
          ? this.t('sic.health.grade.' + analysis.health.grade)
          : this.t('sic.health.noData');
        lines.push(this.t('pr.text.healthLine', '', {
          score: analysis.health?.score || 0,
          grade: gradeLabel,
        }));
        if (analysis.drivers && analysis.drivers.hasPrevious) {
          const diagKey = analysis.drivers.diagnosticKey || 'no_comparison';
          lines.push(this.t('pr.text.driverLine', '', {
            diag: this.t('sic.drivers.diag.' + diagKey),
          }));
        }

        const recs = (this.periodReportTopRecs || []).slice(0, 4);
        if (recs.length > 0) {
          lines.push(this.t('pr.text.recsHeader'));
          for (const rec of recs) {
            const title = this.formatPrintRecText(rec.titleKey, rec.params);
            const desc = this.formatPrintRecText(rec.descKey, rec.params);
            lines.push(this.t('pr.text.recItem', '', { title, desc }));
          }
        }
      }

      return lines.join('\n');
    },

    async copyPeriodReportText() {
      const text = this.buildPeriodReportText();
      if (!text) {
        this.showToast(this.t('pr.export.noData'), 'warning');
        return;
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          this.showToast(this.t('pr.export.textCopied'), 'success');
          this.vibrate(10);
          return;
        }
      } catch (e) {
        console.warn('[PeriodReport] clipboard API failed, using fallbackCopy:', e);
      }
      this.fallbackCopy(text);
      this.showToast(this.t('pr.export.textCopied'), 'success');
      this.vibrate(10);
    },

    _buildPeriodReportFilenames() {
      const range = this.periodReportDateRange;
      const safeStart = String(range.startDate || 'start').replace(/[^A-Za-z0-9-]/g, '');
      const safeEnd = String(range.endDate || 'end').replace(/[^A-Za-z0-9-]/g, '');
      const brCode = this.periodReportBranchObj?.code
        ? String(this.periodReportBranchObj.code).replace(/[^A-Za-z0-9_-]/g, '')
        : 'ALL';
      const stem = `SAMX-Branch-Report-${brCode}-${safeStart}-to-${safeEnd}`;
      return {
        png: `${stem}.png`,
        jpg: `${stem}.jpg`,
      };
    },

    async generatePeriodReportCanvas() {
      const targetEl =
        this.$refs.periodExportDesktopCard ||
        document.querySelector('.period-export-desktop-card') ||
        this.$refs.comprehensiveReportCard ||
        document.querySelector('.comprehensive-report-card');
      if (!targetEl) {
        console.error('[PeriodReport] period-export-desktop-card DOM element not found');
        return null;
      }

      try {
        if (typeof window.html2canvas !== 'function') {
          await this.loadHtml2Canvas();
        }
      } catch (e) {
        console.error('[PeriodReport] html2canvas load error:', e);
      }

      // ⭐ v25.3.20: قالب تنفيذي عريض معزول بعرض ثابت 1080px (@2x = 2160px) يتجاوز كلياً قواعد الجوال
      const exportWidth = 1080;
      const exportContainer = document.createElement('div');
      exportContainer.className = 'period-export-offscreen-host';
      exportContainer.style.position = 'fixed';
      exportContainer.style.top = '0';
      exportContainer.style.left = '-14000px';
      exportContainer.style.width = `${exportWidth}px`;
      exportContainer.style.minWidth = `${exportWidth}px`;
      exportContainer.style.maxWidth = `${exportWidth}px`;
      exportContainer.style.height = 'auto';
      exportContainer.style.zIndex = '-1';
      exportContainer.style.pointerEvents = 'none';
      exportContainer.style.overflow = 'visible';
      exportContainer.style.opacity = '1';
      exportContainer.style.background = '#f5f7fa';

      const clone = targetEl.cloneNode(true);
      clone.classList.add('period-export-desktop-card', 'is-export-live-clone');
      clone.removeAttribute('id');
      clone.style.display = 'flex';
      clone.style.flexDirection = 'column';
      clone.style.width = `${exportWidth}px`;
      clone.style.minWidth = `${exportWidth}px`;
      clone.style.maxWidth = `${exportWidth}px`;
      clone.style.height = 'auto';
      clone.style.minHeight = '0';
      clone.style.maxHeight = 'none';
      clone.style.overflow = 'visible';
      clone.style.margin = '0';
      clone.style.boxShadow = 'none';
      clone.style.transform = 'none';
      clone.style.transition = 'none';
      clone.style.boxSizing = 'border-box';
      clone.style.letterSpacing = '0px';
      clone.setAttribute('dir', this.currentLang === 'en' ? 'ltr' : 'rtl');

      const logoImg = clone.querySelector('.ped-logo img, .pr-logo img');
      if (logoImg) {
        try {
          const logoData = await getLogoDataURL(this.activeLogo);
          if (logoData) logoImg.src = logoData;
        } catch (e) {
          console.warn('[PeriodReport] Logo rasterization warning:', e);
        }
      }

      exportContainer.appendChild(clone);
      document.body.appendChild(exportContainer);

      const isMobile = this._isMobileShareDevice();
      const scaleAttempts = [2, 1.5, 1];
      const MAX_MOBILE_PIXELS = 16000000;
      let canvas = null;

      try {
        if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
          try {
            await Promise.race([
              document.fonts.ready,
              new Promise((resolve) => setTimeout(resolve, 1200)),
            ]);
          } catch (e) {}
        }
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        const measuredScroll = Math.ceil(clone.scrollHeight || 0);
        const measuredRect = Math.ceil(clone.getBoundingClientRect ? clone.getBoundingClientRect().height : 0);
        const exportHeight = Math.max(540, measuredScroll, measuredRect) + 4;
        clone.style.height = `${exportHeight}px`;
        exportContainer.style.height = `${exportHeight}px`;

        if (typeof window.html2canvas === 'function') {
          for (const scale of scaleAttempts) {
            try {
              const candidate = await window.html2canvas(clone, {
                scale,
                width: exportWidth,
                height: exportHeight,
                useCORS: true,
                allowTaint: false,
                backgroundColor: '#f5f7fa',
                logging: false,
                scrollX: 0,
                scrollY: 0,
                windowWidth: exportWidth,
                windowHeight: exportHeight,
              });
              if (candidate && candidate.width > 0 && candidate.height > 0) {
                const area = candidate.width * candidate.height;
                if (isMobile && area > MAX_MOBILE_PIXELS && scale > 1) {
                  continue;
                }
                canvas = candidate;
                break;
              }
            } catch (e) {
              console.warn(`[PeriodReport] html2canvas failed at scale ${scale}:`, e);
            }
          }
        }

        if (!canvas || !canvas.width || !canvas.height) {
          try {
            if (!window.htmlToImage || typeof window.htmlToImage.toPng !== 'function') {
              await this.loadHtmlToImage();
            }
            if (window.htmlToImage && typeof window.htmlToImage.toPng === 'function') {
              for (const pixelRatio of [2, 1.5, 1]) {
                try {
                  const dataUrl = await window.htmlToImage.toPng(clone, {
                    width: exportWidth,
                    height: exportHeight,
                    windowWidth: exportWidth,
                    windowHeight: exportHeight,
                    pixelRatio,
                    backgroundColor: '#f5f7fa',
                    cacheBust: false,
                  });
                  if (dataUrl) {
                    const loadedCanvas = await new Promise((resolve, reject) => {
                      const img = new Image();
                      img.onload = () => {
                        const cvs = document.createElement('canvas');
                        cvs.width = img.naturalWidth || img.width;
                        cvs.height = img.naturalHeight || img.height;
                        const ctx = cvs.getContext('2d');
                        ctx.drawImage(img, 0, 0);
                        resolve(cvs);
                      };
                      img.onerror = reject;
                      img.src = dataUrl;
                    });
                    if (loadedCanvas && loadedCanvas.width > 0 && loadedCanvas.height > 0) {
                      canvas = loadedCanvas;
                      break;
                    }
                  }
                } catch (eRatio) {
                  console.warn(`[PeriodReport] html-to-image failed at ratio ${pixelRatio}:`, eRatio);
                }
              }
            }
          } catch (e2) {
            console.error('[PeriodReport] html-to-image fallback failed:', e2);
          }
        }
      } finally {
        if (exportContainer && exportContainer.parentNode) {
          exportContainer.parentNode.removeChild(exportContainer);
        }
      }

      return canvas && canvas.width > 0 && canvas.height > 0 ? canvas : null;
    },

    async _getOrCreatePeriodReportImageAsset() {
      const canvas = await this.generatePeriodReportCanvas();
      if (!canvas) return null;

      const names = this._buildPeriodReportFilenames();
      let dataUrl = '';
      let jpegDataUrl = '';
      try { dataUrl = canvas.toDataURL('image/png'); } catch (e) {}
      try { jpegDataUrl = canvas.toDataURL('image/jpeg', 0.94); } catch (e) {}

      const blob = await this._canvasToPngBlob(canvas);
      if (!blob) return null;

      let jpegBlob = this._dataUrlToBlob(jpegDataUrl, 'image/jpeg');
      if (!jpegBlob && typeof canvas.toBlob === 'function') {
        try {
          jpegBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), 'image/jpeg', 0.94));
        } catch (e) {}
      }

      const previewDataUrl = (jpegDataUrl && jpegDataUrl.startsWith('data:image/jpeg;base64,'))
        ? jpegDataUrl
        : dataUrl;

      let file = null;
      let jpegFile = null;
      if (typeof File !== 'undefined') {
        try { file = new File([blob], names.png, { type: 'image/png', lastModified: Date.now() }); } catch (e) {}
        if (jpegBlob) {
          try { jpegFile = new File([jpegBlob], names.jpg, { type: 'image/jpeg', lastModified: Date.now() }); } catch (e) {}
        }
      }

      return { blob, file, dataUrl, jpegBlob, jpegFile, jpegDataUrl, previewDataUrl, canvas, names };
    },

    async previewPeriodReportImage() {
      if (!this.periodReportAnalysis) {
        this.showToast(this.t('pr.export.noData'), 'warning');
        return;
      }
      if (this.reportImageGenerating) return;
      this.reportImageGenerating = true;
      this.vibrate(10);
      try {
        const asset = await this._getOrCreatePeriodReportImageAsset();
        if (!asset || (!asset.previewDataUrl && !asset.jpegDataUrl && !asset.dataUrl)) {
          this.showToast(this.t('pr.export.imageFailed'), 'error');
          return;
        }
        this._openImagePreviewWithAsset(asset, asset.names.png, 'periodReport');
      } catch (e) {
        console.error('[PeriodReport] previewPeriodReportImage failed:', e);
        this.showToast(this.t('pr.export.imageFailed'), 'error');
      } finally {
        this.reportImageGenerating = false;
      }
    },

    async exportPeriodReportImage() {
      if (!this.periodReportAnalysis) {
        this.showToast(this.t('pr.export.noData'), 'warning');
        return;
      }
      if (this.reportImageGenerating) return;
      this.reportImageGenerating = true;
      this.vibrate(15);
      const safetyTimer = setTimeout(() => {
        if (this.reportImageGenerating) {
          this.reportImageGenerating = false;
          this.showToast(this.t('toast.share.timeout'), 'error');
        }
      }, 15000);

      try {
        const asset = await this._getOrCreatePeriodReportImageAsset();
        if (!asset || !asset.blob) {
          this.showToast(this.t('pr.export.imageFailed'), 'error');
          return;
        }
        const filename = asset.names.png;

        if (this._isIOSDevice()) {
          if (this._openImagePreviewWithAsset(asset, filename, 'periodReport')) {
            this.showToast(this.t('toast.share.previewOpened'), 'info');
            this.vibrate([10, 30, 10]);
            return;
          }
        }

        const result = await this._downloadAsset(asset, filename);
        if (!result || !result.ok) {
          if (this._openImagePreviewWithAsset(asset, filename, 'periodReport')) {
            this.showToast(this.t('toast.share.previewOpened'), 'info');
            return;
          }
          this.showToast(this.t('pr.export.imageFailed'), 'error');
          return;
        }

        if (result.mode === 'server') {
          this.showToast(this.t('toast.share.huaweiDownloaded'), 'success');
          this.vibrate([10, 30, 10]);
          return;
        }
        if (result.mode === 'offline_fallback') {
          this._openImagePreviewWithAsset(asset, filename, 'periodReport');
          this.showToast(this.t('toast.share.offlineDownloadFallback'), 'info');
          this.vibrate([10, 30, 10]);
          return;
        }

        this.showToast(this.t('toast.share.imageDownloaded'), 'success');
        this.vibrate([10, 30, 10]);
      } catch (e) {
        console.error('[PeriodReport] exportPeriodReportImage failed:', e);
        this.showToast(this.t('pr.export.imageFailed'), 'error');
      } finally {
        clearTimeout(safetyTimer);
        this.reportImageGenerating = false;
      }
    },

    printPeriodReportPdf() {
      if (!this.periodReportAnalysis) {
        this.showToast(this.t('pr.export.noData'), 'warning');
        return;
      }
      this.vibrate(10);
      this.isPrintingPeriodReport = true;
      document.body.classList.add('printing-period-report');

      const cleanup = () => {
        this.isPrintingPeriodReport = false;
        document.body.classList.remove('printing-period-report');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup, { once: true });

      nextTick(() => {
        setTimeout(() => {
          try {
            window.print();
          } catch (e) {
            console.warn('[PeriodReport] window.print failed:', e);
            cleanup();
          }
          // Safety fallback cleanup in case browser skips afterprint
          setTimeout(cleanup, 3000);
        }, 80);
      });
    },

    // ⭐ v23.4-FIX: showToast — كانت مفقودة! تُستدعى من 30+ مكان
    showToast(msg, type = '') {
      this.toast = msg || '';
      this.toastType = type || '';
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => {
        this.toast = '';
        this.toastType = '';
      }, 2500);
    },

    // ⭐ v25.3.12: نافذة تنبيه داخلية للرسائل الطويلة ومتعددة الأسطر
    showAlertDialog(message, title = '') {
      this.appAlertTitle = title ? String(title) : this.t('alertModal.defaultTitle');
      this.appAlertMessage = message !== undefined && message !== null ? String(message) : '';
      this.showAppAlertModal = true;
    },
    closeAlertDialog() {
      this.showAppAlertModal = false;
    },

    // ⭐ v23.4-FIX: applyTheme — كانت مفقودة! تُستدعى عند mount وتغيير الثيم
    applyTheme() {
      document.documentElement.classList.toggle('light', !this.darkMode);
      const meta = document.querySelector('meta[name="theme-color"]:not([media])') || document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute('content', this.darkMode ? '#09090b' : '#f5f7fa');
      }
    },
    setLanguage(lang) {
      if (!window.SAMX_i18n) {
        console.warn('[i18n] SAMX_i18n غير محمّلة');
        return;
      }
      if (!window.SAMX_i18n.SUPPORTED_LANGS.includes(lang)) {
        console.warn('[i18n] لغة غير مدعومة:', lang);
        return;
      }
      // 1. حدّث مصدر i18n
      window.SAMX_i18n.setLang(lang);
      // 2. حدّث Vue reactive state — يُشعل computed t() لإعادة التقييم
      this.currentLang = lang;
      // 3. طبّق سمات DOM
      this.applyLanguageAttributes();
      // 4. ⭐ v23.4-FIX: إجبار إعادة الرسم + تحديث الرسوم
      nextTick(() => {
        this.$forceUpdate();
        this.refreshCharts();
      });
      // 5. Toast
      const langName = this.t('lang.' + lang, lang);
      this.showToast(`🌍 ${langName}`, 'success');
    },
    applyLanguageAttributes() {
      const dir = this.langDir;
      const lang = this.currentLang;
      document.documentElement.setAttribute('lang', lang);
      document.documentElement.setAttribute('dir', dir);
      // بعض المتصفحات تحتاج body أيضاً
      if (document.body) {
        document.body.setAttribute('dir', dir);
      }
      this.updateDocumentTitle();
    },
    // ⭐ v25.4.4: تحديث عنوان النافذة بشكل نظيف دون تكرار اسم النظام
    updateDocumentTitle() {
      try {
        const company = String(this.activeCompanyName || '').trim();
        const isAr = this.currentLang === 'ar';
        if (!company || /^samx$/i.test(company)) {
          document.title = isAr ? 'SAMX — نظام إدارة مبيعات الفروع' : 'SAMX — Branch Sales Management';
        } else if (/\bsamx\b/i.test(company)) {
          document.title = company;
        } else {
          document.title = `${company} — SAMX`;
        }
      } catch (e) {}
    },

    // ================================================================
    //  نظام التنقل
    // ================================================================

    safeDestroyChart(key) {
      const inst = this[key];
      if (inst) {
        try {
          if (typeof inst.stop === 'function') inst.stop();
          if (window.Chart && window.Chart.animator && typeof window.Chart.animator.remove === 'function') {
            try { window.Chart.animator.remove(inst); } catch (e) {}
            const raw = typeof toRaw === 'function' ? toRaw(inst) : inst;
            if (raw) {
              try { window.Chart.animator.remove(raw); } catch (e) {}
            }
          }
          if (typeof inst.destroy === 'function') {
            inst.destroy();
          }
        } catch (e) {
          console.warn('[Chart] safeDestroyChart error for', key, e);
        }
        this[key] = null;
      }
    },

    setStaffChartType(type) {
      if (!['bar', 'doughnut', 'pie'].includes(type)) return;
      if (type === this.staffChartType) return;

      // 1. دمّر الـ instance القديمة بأمان
      this.safeDestroyChart('staffChartInstance');

      // 2. غيّر النوع + احفظه
      this.staffChartType = type;
      try { localStorage.setItem('samx_staff_chart_type', type); } catch(e) {}

      // 3. زيادة الـ key
      this.staffChartKey++;

      // 4. انتظر Vue ثم ارسم على الـ canvas الجديدة
      this.$nextTick(() => {
        setTimeout(() => this.renderStaffChart(), 50);
      });
    },   
    // ⭐ v23.19: حارس الصلاحيات والتنقل بين الشاشات (Navigation Guard)
    canAccessView(viewName) {
      if (!viewName || viewName === 'welcome') return true;
      if (!this.currentUser) return false;
      if (viewName === 'users') {
        return this.currentUser.role === 'admin';
      }
      if (viewName === 'branches') {
        return !!this.canManageBranches;
      }
      if (viewName === 'staff') {
        return !!this.canManageStaff;
      }
      if (viewName === 'admin') {
        return !!this.isManagement;
      }
      return true;
    },

    openView(viewName, opts) {
      this.showMoreMenu = false;
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      if (!this.canAccessView(viewName)) {
        this.showToast(this.t('toast.permissionDenied', 'غير مصرح لك بالوصول إلى هذه الشاشة ⛔'), 'warning');
        this.logActivity(this.t('log.unauthorized', 'محاولة وصول غير مصرح'), viewName);
        return;
      }
      if (viewName === 'dashboard') {
        const requestedTab = opts && opts.tab ? opts.tab : 'daily';
        this.dashboardTab = (requestedTab === 'executive' && !this.canViewExecutive) ? 'daily' : requestedTab;
      }
      if (viewName === 'periodReport') {
        const allowed = this.allowedBranches || [];
        if (allowed.length === 1) {
          this.reportBranchId = allowed[0].id;
        } else if (!this.reportBranchId || (this.reportBranchId !== '__all__' && !allowed.some(b => b.id === this.reportBranchId))) {
          this.reportBranchId = (this.selectedBranchId && allowed.some(b => b.id === this.selectedBranchId))
            ? this.selectedBranchId
            : (allowed[0]?.id || '');
        }
        if (!this.reportStartDate || !this.reportEndDate) {
          this.reportPreset = 'mtd';
          const def = this._computeReportPresetDates('mtd');
          this.reportStartDate = def.startDate;
          this.reportEndDate = def.endDate;
        }
      }
      if (viewName === 'yoy') {
        this.ensureYoYDefaults();
      }
      this.previousView = this.currentView;
      this.currentView = viewName;
      if (viewName !== 'dashboard' && viewName !== 'kpi') this.safeDestroyChart('staffChartInstance');
      if (viewName !== 'monthly') this.safeDestroyChart('monthlyChartInstance');
      if (viewName !== 'analytics') this.safeDestroyChart('trendChartInstance');
      if (viewName !== 'yoy') {
        this.cancelYoYEdit();
        this.showYoYAdjustModal = false;
        this.showYoYNoteModal = false;
        this.showYoYReportModal = false;
        this.safeDestroyChart('yoyChartInstance');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      try { history.replaceState(null, '', '#' + viewName); } catch (e) {}
      nextTick(() => {
        setTimeout(() => {
          if ((viewName === 'dashboard' && this.dashboardTab === 'daily') || viewName === 'kpi') this.renderStaffChart();
          if (viewName === 'monthly')   this.renderMonthlyChart();
          if (viewName === 'analytics') this.renderTrendChart();
          if (viewName === 'yoy')       this.renderYoYChart();
        }, 100);
      });
    },

    // ⭐ v25.4.1: تنقل فوري بنقرة واحدة لتبويبات لوحة المتابعة (اليومي / التنفيذية / الذكاء الإحصائي)
    openDashboardTab(tabName) {
      const targetTab = (tabName === 'executive' && !this.canViewExecutive) ? 'daily' : (tabName || 'daily');
      this.showSettings = false;
      this.showMoreMenu = false;
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      if (this.currentView === 'dashboard') {
        this.dashboardTab = targetTab;
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (targetTab === 'daily') {
          nextTick(() => setTimeout(() => this.renderStaffChart(), 80));
        }
      } else {
        this.openView('dashboard', { tab: targetTab });
      }
    },

    // ⭐ v25.4.3: فتح شاشة الإعدادات المستقلة الكاملة (التصوّر 3 — Tabbed Settings Workspace)
    openSettings(tabName) {
      this.showSettings = false;
      this.showMoreMenu = false;
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      const validTabs = ['branding', 'operations', 'security', 'data'];
      if (tabName && validTabs.includes(tabName)) {
        this.settingsActiveTab = tabName;
        this.settingsTab = tabName;
      } else if (!validTabs.includes(this.settingsActiveTab)) {
        this.settingsActiveTab = 'branding';
        this.settingsTab = 'branding';
      }
      // مزامنة مسودة الهوية مع القيم المحفوظة عند الفتح
      this.brandingForm = {
        companyName: (this.branding && this.branding.companyName) || 'SAMX',
        companyDesc: (this.branding && this.branding.companyDesc) || 'إدارة المبيعات',
        copyrightText: (this.branding && this.branding.copyrightText) || '© 2026 SAMX',
      };
      this.openView('settings');
    },

    lockSessionNow() {
      if (!this.currentUser) return;
      this.isLocked = true;
      this.lockPassword = '';
      this.lockError = '';
    },

    // ⭐ v25.4.1: فتح قسم الفروع والموظفين مع احترام صلاحيات RBAC
    openBranchesAndStaff() {
      this.showSettings = false;
      if (this.canManageBranches) {
        this.openView('branches');
      } else if (this.canManageStaff) {
        this.openView('staff');
      } else if (this.isManagement) {
        this.openView('admin');
      } else {
        this.showToast(this.t('toast.permissionDenied', 'غير مصرح لك بالوصول إلى هذه الشاشة ⛔'), 'warning');
      }
    },

    // ⭐ v25.4.1: طي/توسيع القائمة الجانبية على الكمبيوتر مع حفظ الحالة في localStorage
    toggleSidebar() {
      this.sidebarCollapsed = !this.sidebarCollapsed;
      try {
        localStorage.setItem('samx_sidebar_collapsed', this.sidebarCollapsed ? '1' : '0');
      } catch (e) {}
      nextTick(() => {
        setTimeout(() => this.refreshCharts(), 220);
      });
    },

    // ⭐ v25.4.1: المسار الافتراضي بعد الدخول (التشغيل اليومي على الكمبيوتر >=1024px، وBento Hub على الجوال/التابلت)
    getDefaultLandingView() {
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        return 'dashboard';
      }
      return 'welcome';
    },

    closeView() {
      this.showMoreMenu = false;
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      this.cancelYoYEdit();
      this.currentView = 'welcome';
      this.safeDestroyChart('staffChartInstance');
      this.safeDestroyChart('monthlyChartInstance');
      this.safeDestroyChart('trendChartInstance');
      this.safeDestroyChart('yoyChartInstance');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      try { history.replaceState(null, '', '#'); } catch (e) {}
    },

    roleLabel(role) {
      const fallbacks = {
        admin: 'مدير عام',
        manager: 'مشرف',
        branch_manager: 'مدير فرع',
        cashier: 'بائع / كاشير',
        viewer: 'مشاهد / مدقق',
      };
      return this.t('header.role.' + role, fallbacks[role] || role);
    },

    roleBadgeStyle(role) {
      if (role === 'admin') return { background: 'rgba(212,168,75,.2)', color: '#e6c074' };
      if (role === 'manager') return { background: 'rgba(59,130,246,.2)', color: '#93c5fd' };
      if (role === 'branch_manager') return { background: 'rgba(139,92,246,.2)', color: '#c4b5fd' };
      if (role === 'cashier') return { background: 'rgba(16,185,129,.2)', color: '#6ee7b7' };
      if (role === 'viewer') return { background: 'rgba(148,163,184,.2)', color: '#cbd5e1' };
      return { background: 'rgba(255,255,255,.1)', color: '#fff' };
    },

    onRoleChange() {
      const role = this.userForm.role;
      if (ROLE_PERMISSIONS[role]) {
        this.userForm.permissions = { ...ROLE_PERMISSIONS[role] };
      }
      if (role === 'admin') {
        this.userForm.branchId = '';
      }
    },

    // ⭐ v23.8: طلب تخزين دائم من المتصفح
    async requestPersistentStorage() {
      if (!navigator.storage || !navigator.storage.persist) {
        console.log('[Storage] Persist API not available');
        return;
      }
      try {
        const isPersisted = await navigator.storage.persisted();
        if (isPersisted) {
          console.log('[Storage] ✅ Already persistent');
          return;
        }
        const granted = await navigator.storage.persist();
        console.log('[Storage] ' + (granted ? '✅ Persistent granted' : '⚠️ Persistent denied'));
      } catch (e) {
        console.warn('[Storage] persist() failed:', e);
      }
    },

    // ═══════════════════════════════════════════════════════
    //  ⭐ v23.7: Seed Versioning
    // ═══════════════════════════════════════════════════════
    // ═══════════════════════════════════════════════════════
    //  ⭐ v23.7: Seed Versioning
    // ═══════════════════════════════════════════════════════

    // فحص وتطبيق Seed عند بدء التطبيق
            checkAndApplySeed() {
      const seed = window.SAMX_SEED;
      if (!seed || !seed.version || !seed.data) {
        console.log('[Seed] No seed data found');
        return;
      }
      // ⭐ v23.9-SHIELD: تأكد من صلاحية seed
      if (!Array.isArray(seed.data.branches) || seed.data.branches.length === 0) {
        console.warn('[Seed] ⛔ Refusing empty/invalid seed');
        return;
      }

      const storedVersion = localStorage.getItem('samx_seed_version');
      let savedBranches = [];
      try {
        savedBranches = JSON.parse(localStorage.getItem('samx_branches') || '[]');
      } catch (e) {
        savedBranches = [];
      }
      const hasLocalData = Array.isArray(savedBranches) && savedBranches.length > 0;
      const dismissedVersion = localStorage.getItem('samx_seed_dismissed');

      // ⭐ v23.9-SHIELD-CRITICAL: إذا كانت هناك بيانات محفوظة، لا تُطبِّق Seed إلا بتأكيد صريح
      if (hasLocalData) {
        // الحالة 2: نفس الإصدار — لا شيء
        if (seed.version === storedVersion) {
          console.log('[Seed] Up to date:', seed.version);
          return;
        }
        // الحالة 3: تجاهله المستخدم سابقاً
        if (seed.version === dismissedVersion) {
          console.log('[Seed] Update dismissed by user');
          return;
        }
        // الحالة 4: Seed جديد متوفر — أظهر إشعاراً فقط (لا تطبّق)
        console.log('[Seed] 🎉 Update available (user action required):', storedVersion, '→', seed.version);
        this.seedUpdateAvailable = true;
        this.seedNewVersion = seed.version;
        this.seedNewMonth = seed.month || '';
        return;
      }

      // الحالة 1: لا بيانات محلية — أول زيارة (آمن)
      console.log('[Seed] First visit — applying seed:', seed.version);
      this.applySeedData(seed.data);
      localStorage.setItem('samx_seed_version', seed.version);
    },

    // تطبيق بيانات Seed (بدون الحفاظ على البيانات القديمة)
    applySeedData(seedData) {
      if (seedData.branches) this.branches = seedData.branches;
      if (seedData.staff) this.staff = seedData.staff;
      if (seedData.monthlyTargets) this.monthlyTargets = seedData.monthlyTargets;
      if (seedData.monthlyHeroesTargets) this.monthlyHeroesTargets = seedData.monthlyHeroesTargets;
      if (seedData.monthlyChampionsTargets) this.monthlyChampionsTargets = seedData.monthlyChampionsTargets;
      if (seedData.branding) {
        this.branding = { ...this.branding, ...seedData.branding };
      }
      // ⭐ v23.8: تطبيق المستخدمين إذا وُجدوا في Seed
      if (Array.isArray(seedData.users) && seedData.users.length > 0) {
        this.users = seedData.users;
        this.persistUsers();
        console.log('[Seed] ✅ Applied', seedData.users.length, 'users');
      }
            // ⭐ v23.12-FIX: اكتب مباشرة لـ localStorage (persist() محجوبة قبل load)
      try {
        localStorage.setItem('samx_branches', JSON.stringify(this.branches || []));
        localStorage.setItem('samx_staff', JSON.stringify(this.staff || []));
        localStorage.setItem('samx_monthlyTargets', JSON.stringify(this.monthlyTargets || {}));
        localStorage.setItem('samx_monthlyHeroesTargets', JSON.stringify(this.monthlyHeroesTargets || {}));
        localStorage.setItem('samx_monthlyChampionsTargets', JSON.stringify(this.monthlyChampionsTargets || {}));
        if (seedData.branding) {
          localStorage.setItem('samx_branding', JSON.stringify(this.branding));
        }
        console.log('[Seed] ✅ Data persisted directly to localStorage');
      } catch (e) {
        console.error('[Seed] ❌ Direct persist failed:', e);
      }
    },
    // تطبيق تحديث Seed مع الحفاظ على البيانات اليومية
    applySeedUpdate() {
      try {
        const seed = window.SAMX_SEED;
        if (!seed || !seed.data) {
          this.showToast(this.t('seed.update.failed'), 'error');
          return;
        }

        // 1. احفظ بيانات المستخدم الشخصية
        const userData = {
          daily: this.daily,
          yoyManualTotals: this.yoyManualTotals,
          yoyNotes: this.yoyNotes,
          attendance: this.attendance,
          activityLog: this.activityLog,
          notifications: this.notifications,
          autoBackups: this.autoBackups,
        };

        // 2. طبّق Seed الجديد (فروع + موظفين + تارجت)
        this.applySeedData(seed.data);

        // 3. استعد بيانات المستخدم
        this.daily = userData.daily || {};
        this.yoyManualTotals = userData.yoyManualTotals || {};
        this.yoyNotes = userData.yoyNotes || {};
        this.attendance = userData.attendance || {};
        this.activityLog = userData.activityLog || [];
        this.notifications = userData.notifications || [];
        this.autoBackups = userData.autoBackups || [];

        // 4. احفظ الإصدار الجديد
        localStorage.setItem('samx_seed_version', seed.version);
        localStorage.removeItem('samx_seed_dismissed');

        // 5. أخفي الإشعار
        this.seedUpdateAvailable = false;

        // 6. احفظ كل شيء
        this.persist();
        this.persistNotifications();
        this.persistActivityLog();

        this.showToast(this.t('seed.update.success'), 'success');
        console.log('[Seed] ✅ Updated to version:', seed.version);
      } catch (e) {
        console.error('[Seed] Update failed:', e);
        this.showToast(this.t('seed.update.failed'), 'error');
      }
    },

    // تجاهل التحديث
    dismissSeedUpdate() {
      const seed = window.SAMX_SEED;
      if (seed && seed.version) {
        localStorage.setItem('samx_seed_dismissed', seed.version);
      }
      this.seedUpdateAvailable = false;
      console.log('[Seed] Update dismissed');
    },

    // تصدير Seed (v25.3.7: صلاحية للمدير العام فقط دون تضمين بيانات المستخدمين أو كلمات المرور)
    exportSeed() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('seed.adminOnlyExport'), 'error');
        return;
      }
      const version = prompt(this.t('seed.export.versionPrompt'), '1.0');
      if (!version) return;

      const seed = {
        version: version.trim(),
        releasedAt: new Date().toISOString(),
        month: this.monthlyMonth,
        data: {
          branches: this.branches,
          staff: this.staff,
          monthlyTargets: this.monthlyTargets,
          monthlyHeroesTargets: this.monthlyHeroesTargets,
          monthlyChampionsTargets: this.monthlyChampionsTargets,
          branding: this.branding,
          users: [],
        }
      };

      const content = '// ⭐ SAMX Seed Data — v' + version.trim() + '\n' +
                      '// Generated: ' + new Date().toLocaleString() + '\n' +
                      '// By: ' + (this.currentUser ? this.currentUser.fullName : 'Admin') + '\n' +
                      '// Users: NOT included\n' +
                      '\n' +
                      'window.SAMX_SEED = ' + JSON.stringify(seed, null, 2) + ';\n';

      const blob = new Blob([content], { type: 'text/javascript;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'seed-data.js';
      a.click();
      URL.revokeObjectURL(url);

      this.showToast(this.t('seed.export.success'), 'success');
      this.logActivity('تصدير Seed', `v${version} (بدون حسابات المستخدمين)`);
    },
    // إعادة تحميل Seed يدوياً
    forceReloadSeed() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('seed.adminOnlyReload'), 'error');
        return;
      }
      if (!confirm(this.t('seed.reload.confirm'))) return;
      const seed = window.SAMX_SEED;
      if (!seed) {
        this.showToast(this.t('seed.update.failed'), 'error');
        return;
      }
      this.applySeedUpdate();
    },

    // ⭐ v23.8: زر الحفظ الفوري (Force Save)
        forceSaveNow() {
      try {
        this.persistNow();
        this.persistUsers();
        this.persistNotifications();
        this.persistActivityLog();
        this.persistStaffPhotos();
        this.saveSettingsToStorage();
        this.persistBranding();
        this.vibrate([10, 30, 10]);   // ⭐ v23.10 — نمط نجاح
        this.showToast('✅ ' + this.t('settings.data.saveNow', 'حفظ الآن') + ' — ' + new Date().toLocaleTimeString(), 'success');
        console.log('[Force Save] All data saved at', new Date().toLocaleString());
      } catch (e) {
        console.error('[Force Save] Failed:', e);
        this.vibrate([50, 30, 50, 30, 50]);   // ⭐ v23.10 — نمط خطأ
        this.showToast('❌ فشل الحفظ', 'error');
      }
    },

    // ⭐ v23.6.6: preload الخطوط + الشعار لتسريع أول نقرة توليد صورة
    async preloadFontsAndAssets() {
      if (this._fontsPreloaded) return;
      try {
        // 1. تحميل خطوط Cairo و SaudiRiyal المحلية بكل الأوزان المضمّنة
        if (document.fonts && document.fonts.load) {
          await Promise.all([
            document.fonts.load('400 14px Cairo'),
            document.fonts.load('600 14px Cairo'),
            document.fonts.load('700 14px Cairo'),
            document.fonts.load('900 14px Cairo'),
            document.fonts.load('400 14px SaudiRiyal'),
            document.fonts.load('700 14px SaudiRiyal'),
          ]);
        }
        // 2. تحميل الشعار في الكاش
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = resolve;
          img.onerror = resolve;
          img.src = this.activeLogo || 'samx-logo.svg';
        });
        this._fontsPreloaded = true;
        console.log('[SAMX] ✅ Fonts + Logo preloaded');
      } catch (e) {
        console.warn('[SAMX] Preload failed (non-fatal):', e);
      }
    },

    // ⭐ v23.6: ترجمة أسماء المسميات الوظيفية للعرض فقط
    // (القيمة المخزنة في DB تبقى عربية دائماً)
    jobTitleLabel(title) {
      if (!title) return '—';
      const map = {
        'مدير معرض': 'jobTitle.branchManager',
        'نائب مدير معرض': 'jobTitle.assistantBranchManager',
        'مشرف منطقة': 'jobTitle.areaSupervisor',
        'بائع': 'jobTitle.seller',
      };
      const key = map[title];
      return key ? this.t(key, title) : title;
    },

    // ⭐ v23.6: تنسيق الوقت/التاريخ حسب اللغة الحالية
    formatTime(date = new Date()) {
      const locale = this.t('locale.time');
      return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    },
    formatDateTime(date = new Date()) {
      const locale = this.t('locale.dateTime');
      return date.toLocaleString(locale);
    },
    // ⭐ v23.37: تنسيق وقت السجلات بأرقام قياسية إنجليزية موحدة (0-9)
    formatAuditTime(val) {
      if (!val) return '';
      let d;
      if (typeof val === 'number') {
        d = new Date(val);
      } else if (val instanceof Date) {
        d = val;
      } else if (typeof val === 'string' && val.trim()) {
        const parsed = Date.parse(val);
        d = !isNaN(parsed) ? new Date(parsed) : null;
      }
      if (!d || isNaN(d.getTime())) {
        return String(val).replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit));
      }
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      let hours = d.getHours();
      const mins = String(d.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? this.t('time.pm') : this.t('time.am');
      hours = hours % 12 || 12;
      return `${yyyy}-${mm}-${dd} ${String(hours).padStart(2, '0')}:${mins} ${ampm}`;
    },

    // ================================================================
    //  الإعدادات
    // ================================================================
    saveSettingsToStorage() {
      try { localStorage.setItem('samx_settings_v14', JSON.stringify(this.settings)); } catch (e) {}
      this.getDB().then(sdb => {
        if (sdb && sdb.saveSettings) {
          const cleanSettings = JSON.parse(JSON.stringify(this.settings || {}));
          sdb.saveSettings(cleanSettings);
        }
      }).catch(() => {});
    },
    async loadSettingsFromStorage() {
      try {
        const saved = JSON.parse(localStorage.getItem('samx_settings_v14') || '{}');
        if (saved && typeof saved === 'object') {
          this.settings = { ...this.settings, ...saved };
          if (!saved.themeMode) {
            const legacyTheme = localStorage.getItem('samx_theme');
            if (legacyTheme === 'dark' || legacyTheme === 'light') {
              this.settings.themeMode = legacyTheme;
            }
          }
        }
      } catch (e) {}
      try {
        const sdb = await this.getDB();
        if (sdb && sdb.getSettings) {
          const idbSettings = await sdb.getSettings();
          if (idbSettings && typeof idbSettings === 'object') {
            this.settings = { ...this.settings, ...idbSettings };
            this.applyAllSettings();
          }
        }
      } catch (e) {}
      const tol = Number(this.settings?.paceTolerance);
      this.settings.paceTolerance = Number.isFinite(tol) ? Math.max(1, Math.min(20, Math.round(tol))) : 3;
      this.settings.branchManagerTargetWeight = normalizeManagerTargetWeight(this.settings?.branchManagerTargetWeight);
    },
    setBranchManagerTargetWeight(val) {
      this.settings.branchManagerTargetWeight = normalizeManagerTargetWeight(val);
      this.saveSettingsToStorage();
    },
    applyAllSettings() {
      this.applyFontSize();
      this.applyFontFamily();
      this.applyDensity();
      this.applyPrimaryColor();
      this.applyLightTheme();
      this.applyThemeMode();
      this.applyUiScale();
    },
    setUiScale(scale) {
      this.settings.uiScale = Number(scale) || 100;
      this.applyUiScale();
      this.saveSettingsToStorage();
      this.showToast(this.t('settings.scale.toast', { scale }), 'success');
    },
    applyUiScale() {
      const scale = Number(this.settings.uiScale) || 100;
      document.documentElement.setAttribute('data-ui-scale', scale.toString());
      document.documentElement.style.setProperty('--app-ui-scale', (scale / 100).toString());
      document.documentElement.style.fontSize = scale === 90 ? '14px' : scale === 115 ? '17px' : '15px';
    },
    applyFontSize() {
      document.documentElement.style.setProperty('--app-font-size', this.settings.fontSize + 'px');
    },
    applyFontFamily() {
      document.documentElement.setAttribute('data-font', this.settings.fontFamily);
    },
    applyDensity() {
      document.documentElement.setAttribute('data-density', this.settings.density);
    },
    applyLightTheme() {
      document.documentElement.setAttribute('data-light-theme', this.settings.lightTheme);
    },
    _hexToRgbString(hex) {
      const clean = String(hex || '').replace('#', '').trim();
      if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '212,168,75';
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `${r},${g},${b}`;
    },
    _lightenHexColor(hex, pct = 18) {
      const clean = String(hex || '').replace('#', '').trim();
      if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#e6c074';
      const num = parseInt(clean, 16);
      const amt = Math.round(2.55 * pct);
      const r = Math.min(255, Math.max(0, (num >> 16) + amt));
      const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
      const b = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
      return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
    },
    applyPrimaryColor() {
      let primary = '#d4a84b';
      let secondary = '#e6c074';
      let rgb = '212,168,75';
      if (this.settings.primaryColor === 'custom' && /^#[0-9a-fA-F]{6}$/.test(String(this.settings.customPrimaryHex || '').trim())) {
        primary = String(this.settings.customPrimaryHex).trim();
        secondary = this._lightenHexColor(primary, 18);
        rgb = this._hexToRgbString(primary);
      } else {
        const c = this.colorPalette.find(x => x.id === this.settings.primaryColor) || this.colorPalette[0];
        primary = c.primary;
        secondary = c.secondary;
        rgb = c.rgb;
        if (!this.settings.customPrimaryHex || this.settings.primaryColor !== 'custom') {
          this.settings.customPrimaryHex = c.primary;
        }
      }
      document.documentElement.style.setProperty('--theme-primary', primary);
      document.documentElement.style.setProperty('--theme-secondary', secondary);
      document.documentElement.style.setProperty('--theme-primary-rgb', rgb);
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', primary);
      // ⭐ v23.3: تحديث الرسوم عند تغيير اللون
      nextTick(() => this.refreshCharts());
      // ⭐ v23.12-FIX: أضف resize listener مرة واحدة فقط (منع تسريب الذاكرة)
      if (!this._resizeListenerAttached) {
        this._resizeListenerAttached = true;
        window.addEventListener('resize', () => {
          [this.staffChartInstance, this.monthlyChartInstance,
           this.trendChartInstance, this.yoyChartInstance]
            .forEach(inst => {
              if (inst && typeof inst.resize === 'function' && inst.canvas && document.body.contains(inst.canvas)) {
                try { inst.resize(); } catch(e) {}
              }
            });
        });
      }
    },
    setCustomPrimaryColor(hexVal) {
      let v = String(hexVal || '').trim();
      if (!v) return;
      if (!v.startsWith('#')) v = '#' + v;
      if (/^#[0-9a-fA-F]{6}$/.test(v)) {
        this.settings.customPrimaryHex = v.toLowerCase();
        this.settings.primaryColor = 'custom';
        this.applyPrimaryColor();
        this.saveSettingsToStorage();
      }
    },
    applyThemeMode() {
      const mode = this.settings.themeMode;
      if (mode === 'auto') {
        const hour = new Date().getHours();
        this.darkMode = (hour < 6 || hour >= 18);
      } else {
        this.darkMode = (mode === 'dark');
      }
      this.applyTheme();
      this.applyLightTheme();
    },
    setPrimaryColor(c) {
      this.settings.primaryColor = c.id;
      this.settings.customPrimaryHex = c.primary;
      this.applyPrimaryColor();
      this.saveSettingsToStorage();
      this.showToast(this.t('toast.theme.colorChanged', '', { name: this.t('color.' + c.id, c.name) }), 'success');
    },
    setTheme(mode) {
      this.settings.themeMode = mode;
      this.applyThemeMode();
      this.saveSettingsToStorage();
      const key = mode === 'auto' ? 'toast.theme.auto' : mode === 'dark' ? 'toast.theme.dark' : 'toast.theme.light';
      this.showToast(this.t(key), 'success');
    },
    saveSettings() {
      this.vibrate([10, 30, 10]);
      this.saveSettingsToStorage();
      this.applyAllSettings();
      this.showToast(this.t('toast.settings.saved'), 'success');
      this.logActivity(this.t('log.settings.edit'), this.t('log.settings.updated'));
    },
    saveAllWorkspaceSettings() {
      if (this.canEditOrgBranding) {
        const nextName = (this.brandingForm.companyName || '').trim() || 'SAMX';
        const nextDesc = (this.brandingForm.companyDesc || '').trim() || 'إدارة المبيعات';
        const nextCopy = (this.brandingForm.copyrightText || '').trim() || ('© 2026 ' + nextName);
        this.branding.companyName = nextName;
        this.branding.companyDesc = nextDesc;
        this.branding.copyrightText = nextCopy;
        this.brandingForm = { companyName: nextName, companyDesc: nextDesc, copyrightText: nextCopy };
        this.persistBranding();
      }
      this.saveSettings();
    },
    async resetSettings() {
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.resetTitle'),
        message: this.t('confirm.resetSettings'),
        tone: 'danger',
        confirmText: this.t('confirmModal.resetBtn'),
      });
      if (!ok) return;
      this.settings = {
        fontSize: 15, fontFamily: 'cairo', density: 'normal',
        themeMode: 'light', lightTheme: 'classic',
        primaryColor: 'gold', customPrimaryHex: '#d4a84b', staffPerPage: 20,
        autoDistribute: true,
        currencyFormat: 'symbol',
        uiScale: 100,
        paceTolerance: 3,
        branchManagerTargetWeight: 60,
      };
      this.applyAllSettings();
      this.saveSettingsToStorage();
      this.showToast(this.t('toast.settings.reset'), 'success');
    },
    exportSettings() {
      const data = { version: APP_VERSION, exportedAt: new Date().toISOString(), settings: this.settings };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `samx_settings_${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.settings.exported'), 'success');
    },
    importSettings(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!data.settings) throw new Error('invalid file');
          if (!confirm(this.t('confirm.importSettings'))) return;
          this.settings = { ...this.settings, ...data.settings };
          this.settings.branchManagerTargetWeight = normalizeManagerTargetWeight(this.settings?.branchManagerTargetWeight);
          this.applyAllSettings();
          this.saveSettingsToStorage();
          this.showToast(this.t('toast.settings.imported'), 'success');
        } catch (err) { alert('خطأ: ' + err.message); }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    checkAutoTheme() {
      if (this.settings.themeMode === 'auto') {
        const hour = new Date().getHours();
        const shouldBeDark = (hour < 6 || hour >= 18);
        if (this.darkMode !== shouldBeDark) { this.darkMode = shouldBeDark; this.applyTheme(); }
      }
    },

    // ================================================================
    //  Online / PWA
    // ================================================================
    setupOnlineStatus() {
      window.addEventListener('online', () => { this.onlineStatus = true; this.showToast(this.t('toast.connection.online'), 'success'); });
      window.addEventListener('offline', () => { this.onlineStatus = false; this.showToast(this.t('toast.connection.offline'), 'warning'); });
    },
    // ⭐ v23.24: إدارة تثبيت PWA الذكية وغير المزعجة (UX Option 1)
    setupPWA() {
      // 1. إذا كان التطبيق مفتوحاً بالفعل في وضع الـ Standalone (كتطبيق مثبت على الهاتف)
      if (this.isStandalone) {
        this.isAppInstalled = true;
        this.showInstallBanner = false;
        try { localStorage.setItem('samx_pwa_installed', 'true'); } catch (e) {}
      } else {
        // فحص هل سُجل كـ مثبت مسبقاً في الذاكرة
        try {
          if (localStorage.getItem('samx_pwa_installed') === 'true') {
            this.isAppInstalled = true;
          }
        } catch (e) {}
      }

      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        this.deferredPrompt = e;

        // فحص حاسم:
        // أ. إذا كان التطبيق مثبتاً أو يعمل كـ Standalone
        // ب. أو إذا كان المستخدم قد أغلق المربع مسبقاً (Dismissed)
        const alreadyInstalled = this.isStandalone || localStorage.getItem('samx_pwa_installed') === 'true';
        const alreadyDismissed = localStorage.getItem('samx_pwa_dismissed') === 'true';

        if (!alreadyInstalled && !alreadyDismissed) {
          this.showInstallBanner = true;
        } else {
          this.showInstallBanner = false;
        }
      });

      window.addEventListener('appinstalled', () => {
        this.showInstallBanner = false;
        this.deferredPrompt = null;
        this.isAppInstalled = true;
        try {
          localStorage.setItem('samx_pwa_installed', 'true');
        } catch (e) {}
        this.showToast(this.t('toast.pwa.appInstalled'), 'success');
      });
    },

    // ⭐ v23.24: إغلاق دائم ومحترم لرغبة المستخدم دون إزعاج
    dismissInstallBanner() {
      this.showInstallBanner = false;
      try {
        localStorage.setItem('samx_pwa_dismissed', 'true');
      } catch (e) {}
    },

    async installPWA() {
      if (!this.deferredPrompt) {
        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
        if (isIOS) {
          alert(this.t('pwa.iosInstructions'));
        } else {
          this.showToast(this.t('toast.pwa.manualHint'), 'warning');
        }
        return;
      }
      try {
        this.deferredPrompt.prompt();
        const { outcome } = await this.deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          this.showToast(this.t('toast.pwa.installed'), 'success');
          this.isAppInstalled = true;
          try {
            localStorage.setItem('samx_pwa_installed', 'true');
          } catch (e) {}
        }
      } catch (err) {
        console.warn('[PWA] Prompt error:', err);
      }
      this.deferredPrompt = null;
      this.showInstallBanner = false;
    },
    async setupServiceWorker() {
      if (!('serviceWorker' in navigator)) return;
      try {
        const registration = await navigator.serviceWorker.register('./service-worker.js', { scope: './' });

        // 1. فحص فوري: إذا كان هناك عامل جديد ينتظر التفعيل بالفعل
        if (registration.waiting && navigator.serviceWorker.controller) {
          this.newWorker = registration.waiting;
          this.showUpdateToast = true;
        }

        // 2. مراقبة تثبيت إصدار جديد
        registration.addEventListener('updatefound', () => {
          const nw = registration.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if ((nw.state === 'installed' || nw.state === 'waiting') && navigator.serviceWorker.controller) {
              this.newWorker = nw;
              this.showUpdateToast = true;
            }
          });
        });

        // 3. إعادة تحميل الصفحة عند اكتمال تفعيل العامل وتأكيد طلب التحديث
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!this._isReloading && this.isUpdatingApp) {
            this._isReloading = true;
            setTimeout(() => {
              const url = new URL(window.location.href);
              url.searchParams.set('reload', Date.now().toString());
              window.location.replace(url.toString());
            }, 100);
          }
        });

        // 4. فحص فوري للتحديث وفحص دوري كل 15 دقيقة وعند استئناف شاشة التطبيق
        registration.update().catch(() => {});
        setInterval(() => registration.update().catch(() => {}), 15 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });
      } catch (err) { console.warn('[PWA] SW registration failed:', err); }
    },
    async applyUpdate() {
      this.isUpdatingApp = true;
      this.showUpdateToast = false;

      try {
        if (this.newWorker) {
          this.newWorker.postMessage({ type: 'SKIP_WAITING' });
          this.newWorker.postMessage({ type: 'CLEAR_ALL_CACHES' });
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const reg of regs) {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              reg.waiting.postMessage({ type: 'CLEAR_ALL_CACHES' });
            }
          }
        }
      } catch (e) {
        console.warn('[PWA] applyUpdate error:', e);
      }

      // مسح كافة الكاشات من CacheStorage محلياً
      if ('caches' in window) {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map(k => caches.delete(k)));
        } catch (e) {}
      }

      // إعادة تحميل إجبارية وفورية لتجاوز كاش المتصفح
      setTimeout(() => {
        this._isReloading = true;
        const url = new URL(window.location.href);
        url.searchParams.set('reload', Date.now().toString());
        window.location.replace(url.toString());
      }, 500);
    },

    // ================================================================
    //  Auto Backup
    // ================================================================
    setupAutoBackup() {
      this.saveAutoBackup();
      this._autoBackupTimer = setInterval(() => this.saveAutoBackup(), AUTO_BACKUP_INTERVAL);
    },
    saveAutoBackup() {
      try {
        const data = {
          branches: this.branches,
          staff: this.staff,
          daily: this.daily,
          monthlyTargets: this.monthlyTargets,
          monthlyHeroesTargets: this.monthlyHeroesTargets,
          monthlyChampionsTargets: this.monthlyChampionsTargets,
          yoyManualTotals: this.yoyManualTotals,
          yoyNotes: this.yoyNotes,
          attendance: this.attendance,
        };
        const dataStr = JSON.stringify(data);
        // ⭐ v23.3: تجاوز إذا لم تتغير البيانات
        const lastHash = localStorage.getItem('samx_last_backup_hash');
        const currentHash = simpleHash(dataStr);
        if (lastHash === currentHash) {
          return; // لا تغيير — لا نسخة جديدة
        }

        const snapshot = {
          date: new Date().toLocaleString('ar-EG'),
          timestamp: Date.now(),
          hash: currentHash,
          data,
        };
        const stored = JSON.parse(localStorage.getItem('samx_auto_backups') || '[]');

        // ⭐ v23.3: منع التكرار — إذا آخر نسخة نفس الـ hash
        if (stored.length > 0 && stored[0].hash === currentHash) {
          return;
        }

        stored.unshift(snapshot);

        // ⭐ v23.3: الاحتفاظ بـ 5 فقط
        if (stored.length > 5) stored.length = 5;

        // ⭐ v23.3: محاولة الحفظ مع معالجة QuotaExceededError
        try {
          localStorage.setItem('samx_auto_backups', JSON.stringify(stored));
          localStorage.setItem('samx_last_backup_hash', currentHash);
          this.autoBackups = stored;
        } catch (quotaErr) {
          // المساحة ممتلئة → حذف أقدم نسختين وأعد المحاولة
          if (quotaErr.name === 'QuotaExceededError' || quotaErr.code === 22) {
            console.warn('[AutoBackup] امتلأت المساحة — تنظيف النسخ القديمة');
            while (stored.length > 2) {
              stored.pop();
              try {
                localStorage.setItem('samx_auto_backups', JSON.stringify(stored));
                this.autoBackups = stored;
                this.showToast(this.t('toast.backup.trimmed'), 'warning');
                return;
              } catch (retryErr) {
                // تابع الحذف
              }
            }
            // فشلت كل المحاولات → حذف كل النسخ
            try {
              localStorage.removeItem('samx_auto_backups');
              this.autoBackups = [];
              this.showToast(this.t('toast.backup.noSpace'), 'warning');
            } catch (finalErr) {
              console.error('[AutoBackup] فشل التنظيف النهائي:', finalErr);
            }
          } else {
            throw quotaErr;
          }
        }
      } catch (e) {
        console.warn('[AutoBackup] Failed:', e);
      }
    },
    async restoreAutoBackup(idx) {
      const bk = this.autoBackups[idx];
      if (!bk) return;
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleWarning'),
        message: this.t('confirm.restoreBackup', '', { date: bk.date }),
        tone: 'warning',
        confirmText: this.t('modal.backup.auto.restore'),
      });
      if (!ok) return;
      this.branches = bk.data.branches || [];
      this.staff = bk.data.staff || [];
      this.daily = bk.data.daily || {};
      this.monthlyTargets = bk.data.monthlyTargets || {};
      this.monthlyHeroesTargets = bk.data.monthlyHeroesTargets || {};
      this.monthlyChampionsTargets = bk.data.monthlyChampionsTargets || {};
      this.yoyManualTotals = bk.data.yoyManualTotals || {};
      this.yoyNotes = bk.data.yoyNotes || {};
      this.attendance = bk.data.attendance || {};
      this.normalizeAllDailyRecords();
      // ⭐ v23.3: تحديث hash حتى لا يُنشئ حفظاً مكرراً
      try { localStorage.removeItem('samx_last_backup_hash'); } catch (e) {}
      this.persist();
      this.showToast(this.t('toast.backup.restored'), 'success');
    },
    // ================================================================
    //  Auto Lock
    // ================================================================
    setupAutoLock() {
      let lastReset = 0;
      const resetTimer = () => {
        const now = Date.now();
        // ⭐ v24.3.0: تقليل استهلاك المعالج واستقرار التمرير على الموبايل
        if (now - lastReset < 3000) return;
        lastReset = now;
        clearTimeout(this._lockTimer);
        this._lockTimer = setTimeout(() => {
          if (this.currentUser) { this.isLocked = true; this.lockPassword = ''; }
        }, AUTO_LOCK_AFTER);
      };
      ['mousedown', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt => {
        window.addEventListener(evt, resetTimer, { passive: true });
      });
      resetTimer();
    },
    async unlockApp() {
      this.lockError = '';
      if (!this.currentUser) return;
      const cleanInput = normalizeDigits(String(this.lockPassword || '').trim());
      if (!cleanInput) {
        this.lockError = this.t('lock.errEmpty');
        return;
      }

      // 1. التحقق عبر محقّق الجهاز المحلي (PBKDF2)
      let isOk = await verifyLocalVerifier(this.currentUser.username, cleanInput);

      // 2. Fallback من سجل المستخدمين المحلي إن وُجدت تجزئة محلية
      const user = (Array.isArray(this.users) ? this.users : []).find(u =>
        u && (
          u.id === this.currentUser.id ||
          normalizeDigits(String(u.username || '')).trim().toLowerCase() === normalizeDigits(String(this.currentUser.username || '')).trim().toLowerCase()
        )
      );
      if (!isOk && user && user.passwordHash) {
        isOk = await verifyPassword(cleanInput, user.passwordHash);
        if (isOk) {
          await saveLocalVerifier(user.username || this.currentUser.username, cleanInput);
        }
      }

      // 3. عند الاتصال بالإنترنت: تحقق عبر الخادم أو جدّد رمز السحابة إن كانت الجلسة محلية فقط
      if ((!isOk || !this.hasValidCloudToken()) && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: normalizeDigits(String(this.currentUser.username || '').trim()).toLowerCase(),
              password: cleanInput,
              rememberMe: Boolean(this.rememberMe || this.biometricBinding),
            }),
          });
          if (res.ok) {
            const authRes = await res.json();
            if (authRes && authRes.success && authRes.token && authRes.user) {
              isOk = true;
              const keepRemember = Boolean(this.rememberMe || this.biometricBinding);
              this.saveCloudToken(authRes.token, authRes.expiresAt, keepRemember);
              this.updateBiometricBoundToken(authRes.user, authRes.token, authRes.expiresAt);
              this.cloudSyncError = '';
              await saveLocalVerifier(authRes.user.username, cleanInput);
              saveOfflineProfile(authRes.user);
              if (this.pendingSyncCount > 0) {
                this.syncToCloud({ immediate: false, reason: 'unlockFlush', allowAutoPull: true, notifyOnError: false });
              }
            }
          }
        } catch (e) {}
      }

      if (!isOk) {
        this.lockError = this.t('lock.errInvalid');
        this.lockPassword = '';
        this.vibrate([40, 30, 40]);
        return;
      }
      this.isLocked = false;
      this.lockPassword = '';
      this.lockError = '';
      this.vibrate([10, 30, 10]);
      this.showToast(this.t('toast.lock.unlocked'), 'success');
    },
    // ================================================================
    //  Notifications
    // ================================================================
    setupNotifications() {
      this.checkMorningAlert();
      setInterval(() => this.checkMorningAlert(), 30 * 60 * 1000);
      this.checkSmartNotifications();
      this._notificationTimer = setInterval(() => this.checkSmartNotifications(), 5 * 60 * 1000);
    },
    checkMorningAlert() {
      const now = new Date();
      const hour = now.getHours();
      const today = this.todayStr;
      if (hour >= 9 && this.lastMorningAlertDate !== today) {
        const alert = this.morningAlertCheck;
        if (alert) {
          this.morningAlert = alert;
          this.lastMorningAlertDate = today;
          try { localStorage.setItem('samx_last_morning_alert', today); } catch (e) {}
        }
      }
    },
    dismissMorningAlert() {
      try { localStorage.setItem('samx_last_morning_alert', this.todayStr); } catch (e) {}
    },
    checkSmartNotifications() {
      if (!this.currentUser) return;
      const hour = new Date().getHours();
      if (hour >= 12 && hour < 23) {
        const branchesToCheck = this.allowedBranches;
        const unrecorded = [];
        branchesToCheck.forEach(b => {
          const key = `${this.todayStr}|${b.id}`;
          const d = (typeof this.getDayRecord === 'function' ? this.getDayRecord(this.todayStr, b.id, false) : null) || this.daily?.[key];
          const hasSales = d ? this.calcDayRecordSales(d) > 0 : false;
          if (!hasSales) unrecorded.push(b.name);
        });
        if (unrecorded.length > 0) {
          const list = unrecorded.slice(0, 3).join(this.t('morning.listSeparator'));
          const ellipsis = unrecorded.length > 3 ? this.t('notif.branchesNotRecorded.ellipsis') : '';
          this.addNotification({
            title: this.t('notif.branchesNotRecorded.title'),
            body: unrecorded.length === 1
              ? this.t('notif.branchesNotRecorded.bodyOne', '', { branch: unrecorded[0] })
              : this.t('notif.branchesNotRecorded.bodyMany', '', { count: unrecorded.length, list: list + ellipsis }),
            type: 'warning',
          });
        }
      }
      if (this.selectedBranch && this.heroesPct >= 100) {
        this.addNotification({
          title: this.t('notif.heroesTarget.title'),
          body: this.t('notif.heroesTarget.body', '', { branch: this.selectedBranch.name, pct: this.heroesPct.toFixed(0) }),
          type: 'success',
        });
      }
      if (this.selectedBranch && this.championsPct >= 100) {
        this.addNotification({
          title: this.t('notif.championsTarget.title'),
          body: this.t('notif.championsTarget.body', '', { branch: this.selectedBranch.name, pct: this.championsPct.toFixed(0) }),
          type: 'success',
        });
      }
      if (this.selectedBranch && this.basePct > 0 && this.basePct < 50 && this.isTodaySelected) {
        this.addNotification({
          title: this.t('notif.lowAchievement.title'),
          body: this.t('notif.lowAchievement.body', '', { branch: this.selectedBranch.name, pct: this.basePct.toFixed(0) }),
          type: 'warning',
        });
      }

      // ⭐ v24.5.0: تغذية مركز الإشعارات تلقائياً بتنبيهات الفروع الحرجة
      if (Array.isArray(this.smartExecutiveAlerts)) {
        this.smartExecutiveAlerts.forEach(alt => {
          if (alt.type === 'danger' || alt.type === 'critical' || alt.type === 'warning') {
            this.addNotification({
              title: alt.title,
              body: alt.text,
              type: (alt.type === 'danger' || alt.type === 'critical') ? 'error' : 'warning',
            });
          }
        });
      }
    },
    selectBranchAndFocus(branchId) {
      if (!branchId) return;
      this.selectedBranchId = branchId;
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      if (this.currentView === 'dashboard') {
        this.dashboardTab = 'daily';
      }
      this.vibrate(10);
      this.showToast(this.t('toast.branch.selected', { branch: this.branchName(branchId) }), 'info');
      nextTick(() => {
        const tabsEl = document.querySelector('.dash-segmented-tabs');
        if (tabsEl) {
          tabsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    },
    openAlertsDrawer(filter = 'all') {
      const validFilters = ['all', 'critical', 'warning', 'info'];
      this.alertsDrawerFilter = validFilters.includes(filter) ? filter : 'all';
      this.alertsDrawerOpen = true;
      this.vibrate(8);
    },
    closeAlertsDrawer() {
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
    },
    handleAlertAction(alert) {
      this.closeAlertsDrawer();
      if (alert && alert.branchId) {
        this.selectBranchAndFocus(alert.branchId);
      }
    },
    setAlertsBodyScrollLock(locked) {
      try {
        if (typeof document === 'undefined' || !document.body) return;
        document.body.classList.toggle('alerts-drawer-locked', !!locked);
        document.documentElement.classList.toggle('alerts-drawer-locked', !!locked);
      } catch (e) {}
    },
    // ⭐ v25.4.2: قفل تمرير الخلفية الموحد أثناء فتح أي لوح أو نافذة منبثقة
    setModalBodyScrollLock(locked) {
      try {
        if (typeof document === 'undefined' || !document.body) return;
        document.body.classList.toggle('modal-open', !!locked);
        document.documentElement.classList.toggle('modal-open', !!locked);
      } catch (e) {}
    },
    // ⭐ v25.4.2: نافذة التأكيد القصيرة المتمركزة الموحّدة (.samx-confirm-modal)
    openConfirmModal(opts = {}) {
      if (this._confirmResolver) {
        try { this._confirmResolver(false); } catch (e) {}
        this._confirmResolver = null;
      }
      const tone = ['danger', 'warning', 'info'].includes(opts.tone) ? opts.tone : 'warning';
      const defaultTitle = tone === 'danger'
        ? this.t('confirmModal.titleDanger')
        : tone === 'info'
          ? this.t('confirmModal.titleInfo')
          : this.t('confirmModal.titleWarning');
      this.confirmModal = {
        open: true,
        title: opts.title || defaultTitle,
        message: String(opts.message || ''),
        tone,
        confirmText: opts.confirmText || this.t('confirmModal.confirmBtn'),
        cancelText: opts.cancelText || this.t('common.cancel'),
        busy: false,
      };
      return new Promise((resolve) => {
        this._confirmResolver = resolve;
      });
    },
    resolveConfirmModal(accepted) {
      if (this.confirmModal && this.confirmModal.busy) return;
      const resolver = this._confirmResolver;
      this._confirmResolver = null;
      this.confirmModal.open = false;
      if (typeof resolver === 'function') {
        resolver(Boolean(accepted));
      }
    },
    // ⭐ v25.4.2: لوح التعديل السريع لمبيعات وحضور الموظف (التصوّر 2)
    openStaffQuickEdit(staffRow) {
      if (!staffRow || !staffRow.id) return;
      const attK = this.attKey(staffRow.id);
      const isPres = this.attendance[attK] !== false;
      const savedReason = (this.staffOffReasons && this.staffOffReasons[attK]) || 'rest';
      const isOffReturn = !isPres && (Boolean(staffRow.isOffDayReturn) || Number(staffRow.sales) < 0);
      this.staffQuickEdit = {
        staffId: staffRow.id,
        staffName: staffRow.name || '',
        jobTitle: staffRow.jobTitle || '',
        attendanceStatus: isPres ? 'present' : savedReason,
        offDayReturn: isOffReturn,
        sales: staffRow.sales !== 0 ? (isOffReturn ? Math.abs(staffRow.sales) : staffRow.sales) : '',
        atv: (isPres && Number(staffRow.atv) > 0) ? staffRow.atv : '',
        upt: (isPres && Number(staffRow.upt) > 0) ? staffRow.upt : '',
        target: Math.round(Number(staffRow.target) || 0),
        heroesTarget: Math.round(Number(staffRow.heroesTarget) || 0),
        championsTarget: Math.round(Number(staffRow.championsTarget) || 0),
        initialPresent: isPres,
      };
      this.showStaffQuickEdit = true;
      this.vibrate(8);
    },
    closeStaffQuickEdit() {
      if (this.isSheetSaving) return;
      this.showStaffQuickEdit = false;
    },
    setStaffQuickAttendance(status) {
      if (!this.canManageAttendance || this.isDayClosed || this.isPastDateLocked) return;
      if (!['present', 'rest', 'leave'].includes(status)) return;
      this.staffQuickEdit.attendanceStatus = status;
      if (status === 'present') {
        this.staffQuickEdit.offDayReturn = false;
      } else {
        this.staffQuickEdit.atv = '';
        this.staffQuickEdit.upt = '';
      }
      this.vibrate(10);
    },
    saveStaffQuickEdit() {
      if (this.isSheetSaving) return;
      const f = this.staffQuickEdit;
      if (!f || !f.staffId) {
        this.showStaffQuickEdit = false;
        return;
      }
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      this.isSheetSaving = true;
      try {
        const wantPresent = f.attendanceStatus === 'present';
        const attK = this.attKey(f.staffId);
        if (!wantPresent) {
          this.staffOffReasons[attK] = f.attendanceStatus;
        } else if (this.staffOffReasons && this.staffOffReasons[attK]) {
          delete this.staffOffReasons[attK];
        }

        if (this.canManageAttendance && wantPresent !== f.initialPresent) {
          this.toggleAttendance(f.staffId);
        }

        if (this.canEnterDailySales) {
          const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
          const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
          if (wantPresent) {
            const newSales = Math.max(0, Number(f.sales) || 0);
            const newAtv = Math.max(0, Number(f.atv) || 0);
            const newUpt = Math.max(0, Number(f.upt) || 0);
            this.updateStaffField(f.staffId, 'sales', newSales);
            this.updateStaffField(f.staffId, 'atv', newAtv);
            this.updateStaffField(f.staffId, 'upt', newUpt);
          } else {
            const sd = this.ensureStaffRecord(key, f.staffId);
            if (sd) {
              sd.offDayReturn = Boolean(f.offDayReturn);
              sd.atv = 0;
              sd.upt = 0;
              if (sd.offDayReturn) {
                sd.sales = normalizeOffDayReturnSales(f.sales);
              } else {
                sd.sales = 0;
              }
              if (this.daily && this.daily[key]) {
                this.daily[key].updatedAt = Date.now();
              }
              this.recalcDailyDerivedTotals(key, { forceClearIfEmpty: false });
              this.markSyncPending(key);
              this.schedulePersist();
            }
          }
        }

        if (this.canEditTarget && wantPresent) {
          const newTarget = Math.max(0, Math.round(Number(f.target) || 0));
          this.updateStaffField(f.staffId, 'target', newTarget);
        }

        this.showStaffQuickEdit = false;
        this.vibrate([10, 25, 10]);
        this.showToast(this.t('staffSheet.savedToast', '', { name: f.staffName }), 'success');
      } finally {
        this.isSheetSaving = false;
      }
    },
    // ⭐ v25.4.2: ألواح الإضافة والتعديل الموحدة للفروع والموظفين والمستخدمين
    openBranchSheet(b = null) {
      if (!this.canManageBranches) {
        this.showToast(this.t('branches.noPermission', 'غير مصرح لك بإدارة الفروع ⛔'), 'error');
        return;
      }
      this.branchError = '';
      if (b && b.id) {
        this.editingBranch = b.id;
        this.branchForm = { name: b.name, code: b.code };
      } else {
        this.editingBranch = null;
        this.branchForm = { name: '', code: '' };
      }
      this.showBranchSheet = true;
    },
    closeBranchSheet() {
      if (this.isSheetSaving) return;
      this.showBranchSheet = false;
      this.branchError = '';
    },
    openStaffSheet(s = null) {
      if (!this.currentUser || (!this.canManageStaff && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('staffView.noPermission', 'غير مصرح لك بإدارة الموظفين ⛔'), 'error');
        return;
      }
      this.staffError = '';
      if (s && s.id) {
        this.editingStaff = s.id;
        this.staffForm = { name: s.name, code: s.code, branchId: s.branchId, jobTitle: s.jobTitle || '' };
      } else {
        this.editingStaff = null;
        const defaultBranch = this.selectedBranchId || (this.allowedBranches[0] ? this.allowedBranches[0].id : '');
        this.staffForm = { name: '', code: '', branchId: defaultBranch, jobTitle: '' };
      }
      this.showStaffSheet = true;
    },
    closeStaffSheet() {
      if (this.isSheetSaving) return;
      this.showStaffSheet = false;
      this.staffError = '';
    },
    openUserSheet(u = null) {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('users.noPermission', 'غير مصرح لك بإدارة المستخدمين ⛔'), 'error');
        return;
      }
      this.userError = '';
      if (u && u.id) {
        this.editingUser = u.id;
        this.userForm = {
          fullName: u.fullName,
          username: u.username,
          password: '',
          role: u.role,
          branchId: u.branchId || '',
          permissions: { ...DEFAULT_PERMISSIONS, ...(u.permissions || {}) },
        };
      } else {
        this.editingUser = null;
        this.userForm = {
          fullName: '', username: '', password: '', role: 'manager',
          branchId: '', permissions: { ...DEFAULT_PERMISSIONS },
        };
      }
      this.showUserSheet = true;
    },
    closeUserSheet() {
      if (this.isSheetSaving) return;
      this.showUserSheet = false;
      this.userError = '';
    },
    addNotification(notif) {
      const exists = this.notifications.some(n => n.title === notif.title && (Date.now() - n.timestamp) < 60 * 60 * 1000);
      if (exists) return;
      this.notifications.unshift({
        id: Date.now(), title: notif.title, body: notif.body,
        type: notif.type || 'info',
        time: this.formatDateTime(),
        timestamp: Date.now(), read: false,
      });
      if (this.notifications.length > 50) this.notifications.length = 50;
      this.persistNotifications();
    },
    clearNotifications() {
      this.notifications = [];
      this.persistNotifications();
      this.showNotificationsPanel = false;
    },
    persistNotifications() {
      try { localStorage.setItem('samx_notifications', JSON.stringify(this.notifications)); } catch (e) {}
    },
    loadNotifications() {
      try { this.notifications = JSON.parse(localStorage.getItem('samx_notifications')) || []; } catch (e) {}
    },

    // ================================================================
    //  ⭐ v23.22: Activity Log & Enterprise Audit Trail
    // ================================================================
    openActivityLog() {
      if (!this.canViewActivityLog) {
        this.showToast(this.t('audit.toast.restricted'), 'warning');
        return;
      }
      this.showActivityLog = true;
      this.showMoreMenu = false;
    },
    logActivity(action, details = '', meta = {}) {
      const timestamp = Date.now();
      const currentUser = this.currentUser;

      let category = meta.category || '';
      let level = meta.level || 'info';

      if (!category) {
        if (action.includes('💰') || action.includes('مبيعات')) { category = 'sales'; level = 'info'; }
        else if (action.includes('🎯') || action.includes('تارجت') || action.includes('أبطال')) { category = 'target'; level = 'info'; }
        else if (action.includes('🔒') || action.includes('🔓') || action.includes('إغلاق') || action.includes('فتح يومية')) { category = 'closes'; level = action.includes('🔓') ? 'warning' : 'info'; }
        else if (action.includes('مستخدم') || action.includes('فرع') || action.includes('موظف') || action.includes('👥') || action.includes('🏬')) { category = 'users'; level = action.includes('حذف') ? 'danger' : 'info'; }
        else if (action.includes('غير مصرح') || action.includes('مسح') || action.includes('⚠️') || action.includes('دخول') || action.includes('خروج')) { category = 'security'; level = action.includes('غير مصرح') || action.includes('مسح') ? 'danger' : 'info'; }
        else if (action.includes('نسخ') || action.includes('استيراد') || action.includes('سحاب') || action.includes('هوية')) { category = 'system'; level = 'info'; }
        else { category = 'system'; level = 'info'; }
      }

      const entry = {
        id: 'act_' + timestamp + '_' + Math.random().toString(36).substr(2, 5),
        action,
        details: typeof details === 'string' ? details : JSON.stringify(details),
        category,
        level,
        user: currentUser ? currentUser.fullName : (this.t ? this.t('log.unknown') : 'نظام'),
        username: currentUser ? currentUser.username : 'system',
        role: currentUser ? currentUser.role : '',
        roleLabel: currentUser ? this.roleLabel(currentUser.role) : '',
        branchName: meta.branchName || (this.selectedBranch ? this.selectedBranch.name : (currentUser && currentUser.branchId ? this.branchName(currentUser.branchId) : '')),
        time: this.formatAuditTime(timestamp),
        timestamp,
        oldVal: meta.oldVal !== undefined ? meta.oldVal : null,
        newVal: meta.newVal !== undefined ? meta.newVal : null,
        diff: meta.diff !== undefined ? meta.diff : null,
      };

      if (!Array.isArray(this.activityLog)) this.activityLog = [];
      this.activityLog.unshift(entry);
      if (this.activityLog.length > 500) this.activityLog.length = 500;
      this.persistActivityLog();
    },
    persistActivityLog(immediate = false) {
      if (immediate) {
        if (this._persistLogTimer) {
          clearTimeout(this._persistLogTimer);
          this._persistLogTimer = null;
        }
        try { localStorage.setItem('samx_activity_log', JSON.stringify(this.activityLog)); } catch (e) {}
        return;
      }
      if (this._persistLogTimer) return;
      this._persistLogTimer = setTimeout(() => {
        this._persistLogTimer = null;
        try { localStorage.setItem('samx_activity_log', JSON.stringify(this.activityLog)); } catch (e) {}
      }, 400);
    },
    loadActivityLog() {
      try { this.activityLog = JSON.parse(localStorage.getItem('samx_activity_log')) || []; } catch (e) {}
    },
    async clearActivityLog() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('audit.toast.clearAdminOnly'), 'error');
        return;
      }
      const msg = this.t('audit.confirm.clear');
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: msg,
        tone: 'danger',
        confirmText: this.t('audit.btn.clear'),
      });
      if (!ok) return;

      const adminName = this.currentUser.fullName || this.currentUser.username;
      this.activityLog = [];
      this.persistActivityLog();

      // Indelible audit log entry recording the wipe
      this.logActivity(
        this.t('audit.log.clearedTitle'),
        this.t('audit.log.clearedDetails', { name: adminName }),
        { category: 'security', level: 'danger' }
      );
      this.showToast(this.t('audit.toast.cleared'), 'info');
    },
    exportActivityLogCSV() {
      const logs = this.filteredActivityLog;
      if (!logs || logs.length === 0) {
        this.showToast(this.t('audit.toast.noRecords'), 'warning');
        return;
      }
      const headers = [
        this.t('audit.csv.id'),
        this.t('audit.csv.datetime'),
        this.t('audit.csv.user'),
        this.t('audit.csv.username'),
        this.t('audit.csv.role'),
        this.t('audit.csv.branch'),
        this.t('audit.csv.action'),
        this.t('audit.csv.details'),
      ];

      const escapeCSV = (val) => {
        if (val === null || val === undefined) return '""';
        const s = String(val).replace(/"/g, '""');
        return `"${s}"`;
      };

      const rows = logs.map(l => [
        escapeCSV(l.id || '-'),
        escapeCSV(l.time || '-'),
        escapeCSV(l.user || '-'),
        escapeCSV(l.username || '-'),
        escapeCSV(l.roleLabel || l.role || '-'),
        escapeCSV(l.branchName || '-'),
        escapeCSV(l.action || '-'),
        escapeCSV(l.details || '-')
      ].join(','));

      const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `SAMX_Audit_Log_${dateStr}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('audit.toast.exportedCsv'), 'success');
    },
    getActivityLevelColor(level) {
      if (level === 'danger') return '#ef4444';
      if (level === 'warning') return '#f59e0b';
      if (level === 'success') return '#10b981';
      return '#38bdf8';
    },
    getActivityBadgeBg(category) {
      const bgs = {
        sales: 'rgba(59,130,246,0.18)',
        target: 'rgba(234,179,8,0.18)',
        closes: 'rgba(168,85,247,0.18)',
        users: 'rgba(16,185,129,0.18)',
        security: 'rgba(239,68,68,0.18)',
        system: 'rgba(148,163,184,0.18)',
      };
      return bgs[category] || 'rgba(212,168,75,0.18)';
    },
    getActivityBadgeColor(category) {
      const colors = {
        sales: '#60a5fa',
        target: '#facc15',
        closes: '#c084fc',
        users: '#34d399',
        security: '#f87171',
        system: '#94a3b8',
      };
      return colors[category] || '#e6c074';
    },
    getActivityBadgeBorder(category) {
      const borders = {
        sales: 'rgba(59,130,246,0.3)',
        target: 'rgba(234,179,8,0.3)',
        closes: 'rgba(168,85,247,0.3)',
        users: 'rgba(16,185,129,0.3)',
        security: 'rgba(239,68,68,0.3)',
        system: 'rgba(148,163,184,0.3)',
      };
      return borders[category] || 'rgba(212,168,75,0.3)';
    },
    getActivityCategoryLabel(category) {
      const labels = {
        sales: this.t('audit.cat.sales'),
        target: this.t('audit.cat.target'),
        closes: this.t('audit.cat.closes'),
        users: this.t('audit.cat.users'),
        branches: this.t('audit.cat.branches'),
        security: this.t('audit.cat.security'),
        system: this.t('audit.cat.system'),
      };
      return labels[category] || this.t('audit.cat.general');
    },

    // ================================================================
    //  Live KPI & Input Performance (Debounced / Throttled)
    // ================================================================
    flashKpi(field) {
      this._kpiFlashTimers = this._kpiFlashTimers || {};
      if (this._kpiFlashTimers[field]) clearTimeout(this._kpiFlashTimers[field]);
      this.kpiFlashClass[field] = 'kpi-flash';
      this._kpiFlashTimers[field] = setTimeout(() => {
        this.kpiFlashClass[field] = '';
        delete this._kpiFlashTimers[field];
      }, 450);
    },
    updateLiveTime() {
      this.liveUpdateTime = this.formatTime();
    },

    // ⭐ v24.3.0: Debounce activity logging for rapid inputs to avoid main thread jank
    debounceStaffFieldLog(staffId, field, initialOldVal, finalNewVal, sName, bName) {
      this._staffLogDebouncers = this._staffLogDebouncers || {};
      const logKey = `${staffId}_${field}`;
      if (!this._staffLogDebouncers[logKey]) {
        this._staffLogDebouncers[logKey] = { initialOldVal };
      }
      const debouncer = this._staffLogDebouncers[logKey];
      debouncer.finalNewVal = finalNewVal;
      clearTimeout(debouncer.timer);
      debouncer.timer = setTimeout(() => {
        const startVal = debouncer.initialOldVal;
        const endVal = debouncer.finalNewVal;
        delete this._staffLogDebouncers[logKey];
        if (startVal === endVal) return;

        if (field === 'sales') {
          this.logActivity('💰 تعديل مبيعات', `${sName}: ${this.formatNum(startVal)} → ${this.formatNum(endVal)} (${bName} • ${this.selectedDate})`, {
            category: 'sales', level: 'info', oldVal: startVal, newVal: endVal, diff: endVal - startVal, branchName: bName
          });
        } else if (field === 'target') {
          this.logActivity('🎯 تعديل تارجت', `${sName}: ${this.formatNum(startVal)} → ${this.formatNum(endVal)} (${bName} • ${this.selectedDate})`, {
            category: 'target', level: 'info', oldVal: startVal, newVal: endVal, diff: endVal - startVal, branchName: bName
          });
        } else if (field === 'heroesTarget') {
          this.logActivity('🔥 تعديل تارجت التحدي', `${sName}: ${this.formatNum(startVal)} → ${this.formatNum(endVal)} (${bName} • ${this.selectedDate})`, {
            category: 'target', level: 'info', oldVal: startVal, newVal: endVal, diff: endVal - startVal, branchName: bName
          });
        } else if (field === 'championsTarget') {
          this.logActivity('🏆 تعديل تارجت الأبطال', `${sName}: ${this.formatNum(startVal)} → ${this.formatNum(endVal)} (${bName} • ${this.selectedDate})`, {
            category: 'target', level: 'info', oldVal: startVal, newVal: endVal, diff: endVal - startVal, branchName: bName
          });
        }
      }, 600);
    },

    // ================================================================
    //  Dates
    // ================================================================
    gotoDate(dateStr) {
      this.selectedDate = dateStr;
      this.openView('dashboard');
      this.showToast(this.t('toast.date.navigated', '', { date: dateStr }), 'success');
    },
        setDate(when) {
      const d = new Date();
      if (when === 'yesterday') d.setDate(d.getDate() - 1);
      this.selectedDate = localDateStr(d);
    },
        shiftDate(days) {
      const d = new Date(this.selectedDate + 'T12:00:00');
      d.setDate(d.getDate() + days);
      const newDate = localDateStr(d);
      if (newDate > this.todayStr) return;
      this.selectedDate = newDate;
    },

    // ================================================================
    //  Update Staff Field
    // ================================================================
    recalcDailyDerivedTotals(key, opts = {}) {
      if (!key || !this.daily || !this.daily[key]) return;
      const rec = this.daily[key];
      const sdMap = (rec.staffData && typeof rec.staffData === 'object') ? rec.staffData : {};
      const datePart = String(key).split('|')[0];
      let hasAnyDerived = false;
      let totalInv = 0;
      let totalPcs = 0;
      for (const [sId, sd] of Object.entries(sdMap)) {
        if (!sd || typeof sd !== 'object') continue;
        const isPres = this.attendance[`${datePart}|${sId}`] !== false;
        if (!isPres) continue;
        const res = computeStaffDerivedCounts(sd.sales, sd.atv, sd.upt);
        if (res.hasDerived) {
          hasAnyDerived = true;
          totalInv += res.invoices;
          totalPcs += res.pieces;
        }
      }
      if (hasAnyDerived) {
        rec.invoices = totalInv;
        rec.pieces = totalPcs;
      } else if (opts.forceClearIfEmpty) {
        rec.invoices = 0;
        rec.pieces = 0;
      }
    },

    // ⭐ v25.4.18: إدارة مرتجع الفروع الأخرى / بدون موظف
    toggleExternalReturnRow() {
      if (this.isDayClosed || this.isPastDateLocked || !this.canEnterDailySales) return;
      this.showExternalReturnRow = !this.showExternalReturnRow;
      if (this.showExternalReturnRow) {
        setTimeout(() => {
          const el = document.querySelector('[data-testid="external-return-amount"]');
          if (el) { el.focus(); el.select(); }
        }, 40);
      }
    },

    setExternalReturn(rawValue) {
      if (this.isDayClosed) { this.showToast(this.t('dayClose.toast.locked'), 'warning'); return; }
      if (this.isPastDateLocked) { this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning'); return; }
      if (!this.canEnterDailySales || !this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (!rec) return;
      const nextVal = normalizeExternalReturn(rawValue);
      if ((Number(rec.externalReturn) || 0) !== nextVal) {
        rec.externalReturn = nextVal;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.updateLiveTime();
        this.schedulePersist();
        this.triggerCloudSyncDebounced();
        this.flashKpi('branchSales');
      }
    },

    setExternalReturnNote(rawNote) {
      if (this.isDayClosed || this.isPastDateLocked || !this.canEnterDailySales || !this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (!rec) return;
      const clean = String(rawNote ?? '').slice(0, 80);
      if (String(rec.externalReturnNote || '') !== clean) {
        rec.externalReturnNote = clean;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
        this.triggerCloudSyncDebounced();
      }
    },

    clearExternalReturn() {
      if (this.isDayClosed || this.isPastDateLocked || !this.canEnterDailySales || !this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (!rec) return;
      rec.externalReturn = 0;
      rec.externalReturnNote = '';
      rec.updatedAt = Date.now();
      this.showExternalReturnRow = false;
      this.markSyncPending(key);
      this.updateLiveTime();
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.showToast(this.t('dailyOps.externalReturn.clearedToast'), 'success');
    },

    // ⭐ v25.4.18: الاستيراد الذكي من صورة الكاشير (POS Screenshot Import)
    openPosOcrFilePicker() {
      if (!this.canEnterDailySales || this.isDayClosed || this.isPastDateLocked) {
        this.showToast(this.t('dailyOps.posOcr.disabledHint'), 'warning');
        return;
      }
      const input = document.getElementById('pos-ocr-file-input');
      if (input) {
        input.value = '';
        input.click();
      }
    },

    onPosOcrFileSelected(event) {
      const file = event?.target?.files?.[0];
      if (!file) return;
      const allowed = ['image/jpeg', 'image/png', 'image/webp'];
      if (!allowed.includes(String(file.type || '').toLowerCase())) {
        this.showToast(this.t('dailyOps.posOcr.invalidImage'), 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return;
        const img = new Image();
        img.onload = () => {
          this.posOcrImageDataUrl = dataUrl;
          this.posOcrImageNaturalW = img.naturalWidth || 1000;
          this.posOcrImageNaturalH = img.naturalHeight || 1000;
          this.resetPosOcrCrop();
          this.posOcrStep = 'crop';
          this.posOcrError = '';
          this.posOcrResult = null;
          this.posOcrRows = [];
          this.posOcrDiffHandled = false;
          this.posOcrQueuedExternalDiff = 0;
          this.posOcrDiffStaffId = '';
          this.posOcrDiffAssignSummary = '';
          this.posOcrModalOpen = true;
        };
        img.onerror = () => {
          this.showToast(this.t('dailyOps.posOcr.invalidImage'), 'warning');
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    },

    resetPosOcrCrop() {
      this.posOcrCrop = { x: 0.04, y: 0.06, w: 0.92, h: 0.72 };
    },

    closePosOcrModal() {
      this.posOcrModalOpen = false;
      this.posOcrLoading = false;
      this._posOcrDrag = null;
      this.endPosOcrPointer();
    },

    startPosOcrCropDrag(e, mode = 'move') {
      if (this.posOcrLoading) return;
      const stage = e.currentTarget?.closest?.('.pos-crop-stage') || document.querySelector('.pos-crop-stage');
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      e.preventDefault();
      e.stopPropagation();
      this._posOcrDrag = {
        mode,
        startX: e.clientX,
        startY: e.clientY,
        stageW: rect.width,
        stageH: rect.height,
        orig: { ...this.posOcrCrop },
      };
      window.addEventListener('pointermove', this.onPosOcrPointerMove, { passive: false });
      window.addEventListener('pointerup', this.endPosOcrPointer);
      window.addEventListener('pointercancel', this.endPosOcrPointer);
    },

    onPosOcrPointerMove(e) {
      const d = this._posOcrDrag;
      if (!d) return;
      e.preventDefault();
      const dx = (e.clientX - d.startX) / d.stageW;
      const dy = (e.clientY - d.startY) / d.stageH;
      const minSize = 0.12;
      let { x, y, w, h } = d.orig;
      if (d.mode === 'move') {
        x = Math.min(Math.max(0, x + dx), 1 - w);
        y = Math.min(Math.max(0, y + dy), 1 - h);
      } else {
        if (d.mode.includes('w')) {
          const maxShift = w - minSize;
          const shift = Math.min(Math.max(-x, dx), maxShift);
          x += shift;
          w -= shift;
        }
        if (d.mode.includes('e')) {
          w = Math.min(Math.max(minSize, w + dx), 1 - x);
        }
        if (d.mode.includes('n')) {
          const maxShift = h - minSize;
          const shift = Math.min(Math.max(-y, dy), maxShift);
          y += shift;
          h -= shift;
        }
        if (d.mode.includes('s')) {
          h = Math.min(Math.max(minSize, h + dy), 1 - y);
        }
      }
      this.posOcrCrop = { x, y, w, h };
    },

    endPosOcrPointer() {
      this._posOcrDrag = null;
      window.removeEventListener('pointermove', this.onPosOcrPointerMove);
      window.removeEventListener('pointerup', this.endPosOcrPointer);
      window.removeEventListener('pointercancel', this.endPosOcrPointer);
    },

    async buildCroppedPosOcrBase64() {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const nw = img.naturalWidth || 1000;
          const nh = img.naturalHeight || 1000;
          const c = this.posOcrCrop || { x: 0, y: 0, w: 1, h: 1 };
          const sx = Math.max(0, Math.round(c.x * nw));
          const sy = Math.max(0, Math.round(c.y * nh));
          const sw = Math.max(10, Math.min(nw - sx, Math.round(c.w * nw)));
          const sh = Math.max(10, Math.min(nh - sy, Math.round(c.h * nh)));
          const maxW = 1200;
          const scale = sw > maxW ? (maxW / sw) : 1;
          const tw = Math.max(1, Math.round(sw * scale));
          const th = Math.max(1, Math.round(sh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = tw;
          canvas.height = th;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, tw, th);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          const base64 = dataUrl.split(',')[1] || '';
          resolve({ base64, mimeType: 'image/jpeg' });
        };
        img.onerror = () => reject(new Error('image_load_failed'));
        img.src = this.posOcrImageDataUrl;
      });
    },

    hydratePosOcrReview(data) {
      const safe = (data && typeof data === 'object') ? data : {};
      const performers = Array.isArray(safe.performers) ? safe.performers : [];
      const activeStaff = this.branchStaff || [];
      this.posOcrResult = {
        reportDate: safe.reportDate || null,
        branchNetSales: (safe.branchNetSales !== null && safe.branchNetSales !== undefined && Number.isFinite(Number(safe.branchNetSales)))
          ? Number(safe.branchNetSales)
          : null,
      };
      this.posOcrRows = performers.map((p, idx) => {
        const netSales = Number(p.netSales) || 0;
        const match = matchPosPerformerToStaff(p.name, activeStaff);
        const mapping = match ? match.staffId : (netSales < 0 ? 'external_return' : 'ignore');
        const autoTag = match
          ? (netSales < 0 ? 'off_day_return' : 'matched')
          : (netSales < 0 ? 'external_auto' : 'unmatched');
        return {
          key: `ocr_${idx}_${Date.now()}`,
          ocrName: String(p.name || '').trim(),
          netSales,
          atv: (p.atv !== null && p.atv !== undefined && Number.isFinite(Number(p.atv))) ? Number(p.atv) : null,
          upt: (p.upt !== null && p.upt !== undefined && Number.isFinite(Number(p.upt))) ? Number(p.upt) : null,
          mapping,
          matchedScore: match ? match.score : 0,
          autoTag,
        };
      });
      this.posOcrDiffHandled = false;
      this.posOcrQueuedExternalDiff = 0;
      this.posOcrDiffStaffId = this.posOcrOffDayStaffOptions[0]?.id || '';
      this.posOcrDiffAssignSummary = '';
      this.posOcrError = '';
      this.posOcrStep = 'review';
      this.posOcrModalOpen = true;
    },

    async compressAndSendPosOcr() {
      if (!this.posOcrImageDataUrl || this.posOcrLoading) return;
      this.posOcrLoading = true;
      this.posOcrError = '';
      try {
        let token = String(this.authToken || '').trim();
        if (!token) {
          try {
            const rawStored = localStorage.getItem(SAMX_AUTH_TOKEN_KEY) || '';
            if (rawStored.startsWith('{')) {
              const parsed = JSON.parse(rawStored);
              if (parsed && typeof parsed.token === 'string') token = parsed.token.trim();
            } else {
              token = rawStored.trim();
            }
          } catch (e) { token = ''; }
        }
        if (!token) {
          this.posOcrErrorType = 'warning';
          this.posOcrError = this.t('dailyOps.posOcr.fallbackNoSession');
          return;
        }
        const { base64, mimeType } = await this.buildCroppedPosOcrBase64();
        const res = await fetch('/api/pos-ocr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ imageBase64: base64, mimeType }),
        });
        let json = null;
        try { json = await res.json(); } catch (e) { json = null; }
        if (res.status === 401 || res.status === 403) {
          this.posOcrErrorType = 'warning';
          this.posOcrError = this.t('dailyOps.posOcr.fallbackNoSession');
          return;
        }
        if (res.status === 429 || json?.code === 'OCR_QUOTA_EXCEEDED') {
          this.posOcrErrorType = 'warning';
          this.posOcrError = this.t('dailyOps.posOcr.fallbackQuota');
          return;
        }
        if (res.status === 422 || json?.code === 'OCR_EMPTY_RESULT') {
          this.posOcrErrorType = 'warning';
          this.posOcrError = this.t('dailyOps.posOcr.fallbackEmpty');
          return;
        }
        if (!res.ok || !json?.success || !json?.data) {
          this.posOcrErrorType = 'warning';
          this.posOcrError = this.t('dailyOps.posOcr.fallbackUnavailable');
          return;
        }
        this.hydratePosOcrReview(json.data);
      } catch (e) {
        this.posOcrErrorType = 'warning';
        this.posOcrError = this.t('dailyOps.posOcr.fallbackUnavailable');
      } finally {
        this.posOcrLoading = false;
      }
    },

    applyPosOcrDiffToExternal() {
      const diff = Number(this.posOcrDiffInfo?.diff) || 0;
      if (diff >= -0.5) return;
      this.posOcrQueuedExternalDiff = Math.round(diff * 100) / 100;
      this.posOcrDiffHandled = true;
      this.posOcrDiffAssignSummary = this.t('dailyOps.posOcr.diffNegApplied', '', { diff: this.formatSAR(diff) });
    },

    applyPosOcrDiffToStaffReturn() {
      const diff = Number(this.posOcrDiffInfo?.diff) || 0;
      const staffId = this.posOcrDiffStaffId;
      if (diff >= -0.5 || !staffId) return;
      const staffObj = (this.branchStaff || []).find(s => s.id === staffId);
      if (!staffObj) return;
      this.posOcrRows.push({
        key: `ocr_diff_${Date.now()}`,
        ocrName: `${staffObj.name} (${this.t('dailyOps.return.badge')})`,
        netSales: Math.round(diff * 100) / 100,
        atv: null,
        upt: null,
        mapping: staffId,
        matchedScore: 100,
        autoTag: 'off_day_return',
      });
      this.posOcrDiffHandled = true;
      this.posOcrDiffAssignSummary = this.t('dailyOps.posOcr.diffNegApplied', '', { diff: this.formatSAR(diff) });
    },

    commitPosOcrToDaily() {
      if (this.isDayClosed || this.isPastDateLocked || !this.canEnterDailySales || !this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (!rec) return;

      let filledCount = 0;
      let externalSum = Number(this.posOcrQueuedExternalDiff) || 0;

      for (const row of this.posOcrRows) {
        if (!row || row.mapping === 'ignore') continue;
        const net = Number(row.netSales) || 0;
        if (row.mapping === 'external_return') {
          externalSum += net < 0 ? net : -Math.abs(net);
          filledCount += 1;
          continue;
        }
        const staffId = row.mapping;
        const sd = this.ensureStaffRecord(key, staffId);
        if (!sd) continue;

        if (net < 0) {
          // مرتجع موظف → تلقائياً يوم راحة + مرتجع مع إغلاق ATV/UPT
          if (!this.attendance[key]) this.attendance[key] = {};
          this.attendance[key][staffId] = 'rest';
          sd.offDayReturn = true;
          sd.sales = normalizeOffDayReturnSales(net);
          sd.atv = 0;
          sd.upt = 0;
        } else {
          if (!this.attendance[key]) this.attendance[key] = {};
          if (!this.isPresent(staffId)) {
            this.attendance[key][staffId] = 'present';
          }
          sd.offDayReturn = false;
          sd.sales = Math.round(net * 100) / 100;
          if (row.atv !== null && Number.isFinite(Number(row.atv)) && Number(row.atv) >= 0) {
            sd.atv = Math.round(Number(row.atv) * 100) / 100;
          }
          if (row.upt !== null && Number.isFinite(Number(row.upt)) && Number(row.upt) >= 0) {
            sd.upt = Math.round(Number(row.upt) * 100) / 100;
          }
        }
        filledCount += 1;
      }

      if (externalSum < 0) {
        const nextExt = Math.round(externalSum * 100) / 100;
        rec.externalReturn = normalizeExternalReturn(nextExt);
        this.showExternalReturnRow = true;
      }

      rec.updatedAt = Date.now();
      this.recalcDailyDerivedTotals(key, { forceClearIfEmpty: false });
      this.markSyncPending(key);
      this.updateLiveTime();
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.closePosOcrModal();
      this.flashKpi('branchSales');
      if (externalSum < 0) {
        this.showToast(this.t('dailyOps.posOcr.commitWithExternal', '', {
          count: filledCount,
          amount: this.formatSAR(externalSum),
        }), 'success');
      } else {
        this.showToast(this.t('dailyOps.posOcr.commitSuccess', '', { count: filledCount }), 'success');
      }
    },

    toggleOffDayReturn(staffId) {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      if (!this.canEnterDailySales) {
        this.showToast(this.t('dashboard.toast.noPermission', 'غير مصرح لك بالتعديل'), 'warning');
        return;
      }
      if (!this.selectedBranchId || !staffId || this.isPresent(staffId)) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const sd = this.ensureStaffRecord(key, staffId);
      if (!sd) return;
      const enabling = !sd.offDayReturn;
      sd.offDayReturn = enabling;
      sd.atv = 0;
      sd.upt = 0;
      if (!enabling) {
        sd.sales = 0;
      } else if (sd.sales > 0) {
        sd.sales = normalizeOffDayReturnSales(sd.sales);
      }
      if (this.daily && this.daily[key]) {
        this.daily[key].updatedAt = Date.now();
      }
      this.recalcDailyDerivedTotals(key, { forceClearIfEmpty: false });
      this.markSyncPending(key);
      this.updateLiveTime();
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.vibrate(10);
      if (enabling) {
        this.showToast(this.t('dailyOps.return.addedToast'), 'info');
        setTimeout(() => {
          const matches = Array.from(document.querySelectorAll(`input[data-staff-sales="${staffId}"]`));
          const el = matches.find(node => node.offsetParent !== null && !node.disabled) || matches[0];
          if (el) { el.focus(); el.select(); }
        }, 40);
      } else {
        this.showToast(this.t('dailyOps.return.removedToast'), 'success');
      }
    },

    updateStaffField(staffId, field, value) {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      if (!this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const sd = this.ensureStaffRecord(key, staffId);
      if (!sd) return;

      const isPres = this.isPresent(staffId);
      const isReturnMode = !isPres && (Boolean(sd.offDayReturn) || Number(sd.sales) < 0);

      // حماية صارمة: لا يُسمح بإدخال ATV/UPT في يوم الراحة/الإجازة أبداً
      if (!isPres && (field === 'atv' || field === 'upt')) {
        return;
      }
      // في يوم الراحة لا يُسمح بتعديل المبيعات إلا عند تفعيل زر (+ مرتجع)
      if (!isPres && field === 'sales' && !isReturnMode) {
        return;
      }

      const oldVal = sd[field] || 0;
      let newVal = 0;
      if (!isPres && field === 'sales' && isReturnMode) {
        newVal = normalizeOffDayReturnSales(value);
        sd.offDayReturn = true;
      } else {
        const cleanStr = (typeof normalizeDigits === 'function' ? normalizeDigits(String(value ?? '')) : String(value ?? '')).replace(/,/g, '').replace(/[^\d.]/g, '');
        const parsedVal = Math.max(0, Number(cleanStr) || 0);
        newVal = (field === 'target' || field === 'heroesTarget' || field === 'championsTarget')
          ? Math.round(parsedVal)
          : parsedVal;
      }

      if (oldVal !== newVal) {
        sd[field] = newVal;
        if (this.daily && this.daily[key]) {
          if (field === 'target' || field === 'heroesTarget' || field === 'championsTarget') {
            this.daily[key].manualTargetDistribution = true;
          }
          this.daily[key].updatedAt = Date.now();
        }
        if (field === 'sales' || field === 'atv' || field === 'upt') {
          const forceClear = field === 'atv' || field === 'upt' || (field === 'sales' && Number(sd.atv) > 0);
          this.recalcDailyDerivedTotals(key, { forceClearIfEmpty: forceClear });
        }
        this.markSyncPending(key);
        this.updateLiveTime();
        const staffMember = this.staff.find(s => s.id === staffId);
        const sName = staffMember ? staffMember.name : staffId;
        const bName = this.selectedBranch ? this.selectedBranch.name : '';

        // ⭐ v24.3.0: تسجيل العمليات مع تأخير مؤقت (Debounce) لمنع اختناق الخيط الرئيسي على الموبايل
        this.debounceStaffFieldLog(staffId, field, oldVal, newVal, sName, bName);

        if (field === 'sales' || field === 'atv' || field === 'upt') {
          this.flashKpi('branchSales');
          this.flashKpi('basePct');
          this.flashKpi('heroesPct');
          this.flashKpi('championsPct');
          if (field === 'sales') {
            this.checkConfetti();
            this.scheduleStaffChartRefresh();
          }
        }
        this.schedulePersist();
      }
    },

    updateDayTarget(date, field, value) {
      if (date < this.todayStr && !this.canEditPastDays) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      const branchId = this.monthlyBranchId || this.selectedBranchId;
      if (!branchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(date) : normalizeDateStr(date)) || date;
      const key = `${normDate}|${String(branchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (!rec) return;
      rec[field] = Math.round(Number(value) || 0);
      rec.updatedAt = Date.now();
      this.markSyncPending(key);
      this.autoDistributeForDate(normDate, String(branchId).trim(), true);
      this.schedulePersist();
    },

    // ⭐ v23.50: استعادة الحساب التراكمي التلقائي لمبيعات الشهر (MTD Sales)
    resetManualMtdSales() {
      if (!this.selectedDate || !this.selectedBranchId) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${String(this.selectedBranchId).trim()}`;
      const rec = this.normalizeDayRecord(key);
      if (rec) {
        rec.mtdSales = 0;
        rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
        this.showToast(this.t('monitor.toast.mtdReset'), 'info');
      }
    },

    toggleMonthlyDay(date) {
      if (!this.expandedMonthlyDays) this.expandedMonthlyDays = {};
      this.expandedMonthlyDays[date] = !this.expandedMonthlyDays[date];
    },
    isDayExpanded(date) {
      return !!(this.expandedMonthlyDays && this.expandedMonthlyDays[date]);
    },
    gotoMonitoringDate(dateStr) {
      if (this.monthlyBranchId) {
        this.selectedBranchId = this.monthlyBranchId;
      }
      this.selectedDate = dateStr;
      this.openView('dashboard');
      this.showToast(this.t('toast.date.navigated', '', { date: dateStr }), 'success');
    },
    // ================================================================
    //  ⭐ v23.27 / v25.4.10: التوزيع التلقائي الذكي الموزون حسب الدور (بائع = 100% / مدير معرض = وزن قابل للتعديل)
    // ================================================================
    autoDistributeForDate(date, branchId, bumpTimestamp = true, options = {}) {
      if (!date || !branchId) return { applied: false, reason: 'missing_context' };
      const force = options && options.force === true;
      const onlyIfEmpty = options && options.onlyIfEmpty === true;
      const normDate = normalizeDateStr(date) || date;
      const bId = String(branchId).trim();
      const key = `${normDate}|${bId}`;
      // Never mutate or bump updatedAt on a closed day during target distribution or viewing
      if (typeof this.isDateBranchClosed === 'function' && this.isDateBranchClosed(normDate, bId)) {
        return { applied: false, reason: 'closed' };
      }
      const rec = this.getDayRecord(normDate, bId, true);
      if (!rec || rec.isClosed === true) return { applied: false, reason: 'closed' };
      // Never overwrite a user's manual target distribution unless explicitly forced
      if (!force && rec.manualTargetDistribution === true) {
        return { applied: false, reason: 'manual_locked' };
      }
      const branchStaffList = this.staff.filter(s => s.branchId === bId);
      if (!branchStaffList.length) return { applied: false, reason: 'no_staff' };
      const present = branchStaffList.filter(s => this.attendance[`${normDate}|${s.id}`] !== false);

      // On mere viewing/sync pull, never redistribute historical days or overwrite already saved staff targets
      if (onlyIfEmpty && !force) {
        if (this.todayStr && normDate < this.todayStr) {
          return { applied: false, reason: 'historical_view' };
        }
        const existingStaffData = (rec.staffData && typeof rec.staffData === 'object') ? rec.staffData : {};
        const hasAnySavedTarget = present.some(s => {
          const sd = existingStaffData[s.id];
          return sd && (
            Number(sd.target) > 0 ||
            Number(sd.heroesTarget) > 0 ||
            Number(sd.championsTarget) > 0
          );
        });
        if (hasAnySavedTarget) {
          return { applied: false, reason: 'already_distributed' };
        }
      }

      let changed = false;
      if (present.length === 0) {
        branchStaffList.forEach(s => {
          const sd = this.ensureStaffRecord(key, s.id);
          if (sd && (sd.target !== 0 || sd.heroesTarget !== 0 || sd.championsTarget !== 0)) {
            sd.target = 0; sd.heroesTarget = 0; sd.championsTarget = 0;
            changed = true;
          }
        });
        if (changed && bumpTimestamp) rec.updatedAt = Date.now();
        return { applied: false, reason: 'no_present', changed };
      }

      const baseTotal = Math.round(Number(rec.baseTarget) || 0);
      const heroesTotal = Math.round(Number(rec.heroesTarget) || 0);
      const championsTotal = Math.round(Number(rec.championsTarget) || 0);
      const mgrWeightPct = normalizeManagerTargetWeight(this.settings?.branchManagerTargetWeight);

      const baseShares = computeWeightedTargetShares(present, baseTotal, mgrWeightPct);
      const heroesShares = computeWeightedTargetShares(present, heroesTotal, mgrWeightPct);
      const championsShares = computeWeightedTargetShares(present, championsTotal, mgrWeightPct);
      const shareIdxByStaffId = new Map();
      present.forEach((s, idx) => shareIdxByStaffId.set(s.id, idx));

      branchStaffList.forEach(s => {
        const sd = this.ensureStaffRecord(key, s.id);
        if (!sd) return;
        const idx = shareIdxByStaffId.get(s.id);
        if (idx !== undefined) {
          const bVal = baseShares[idx];
          const hVal = heroesShares[idx];
          const cVal = championsShares[idx];
          if (sd.target !== bVal || sd.heroesTarget !== hVal || sd.championsTarget !== cVal) {
            sd.target = bVal;
            sd.heroesTarget = hVal;
            sd.championsTarget = cVal;
            changed = true;
          }
        } else {
          if (sd.target !== 0 || sd.heroesTarget !== 0 || sd.championsTarget !== 0) {
            sd.target = 0;
            sd.heroesTarget = 0;
            sd.championsTarget = 0;
            changed = true;
          }
        }
      });
      if (force) {
        rec.manualTargetDistribution = false;
      }
      if (changed && bumpTimestamp) rec.updatedAt = Date.now();
      return { applied: true, changed, mgrWeightPct };
    },
    autoDistributeCurrentDay(bumpTimestamp = true, options = {}) {
      if (!options.force && this.settings.autoDistribute === false) return { applied: false, reason: 'disabled' };
      if (!this.selectedDate || !this.selectedBranchId) return { applied: false, reason: 'missing_context' };
      const normDate = normalizeDateStr(this.selectedDate) || this.selectedDate;
      const bId = String(this.selectedBranchId).trim();
      if (typeof this.isDateBranchClosed === 'function' && this.isDateBranchClosed(normDate, bId)) {
        return { applied: false, reason: 'closed' };
      }
      this.ensureDailyRecordFromMonthly(normDate, bId);
      return this.autoDistributeForDate(normDate, bId, bumpTimestamp, options);
    },
    manualAutoDistributeCurrentDay() {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      if (!this.canEditTarget) {
        this.showToast(this.t('smartTarget.toast.editDenied'), 'error');
        return;
      }
      if (!this.selectedDate || !this.selectedBranchId) return;
      const normDate = normalizeDateStr(this.selectedDate) || this.selectedDate;
      const bId = String(this.selectedBranchId).trim();
      const key = `${normDate}|${bId}`;
      const rec = this.ensureDailyRecordFromMonthly(normDate, bId) || this.getDayRecord(normDate, bId, true);
      const totalCheck = (Number(rec?.baseTarget) || 0) + (Number(rec?.heroesTarget) || 0) + (Number(rec?.championsTarget) || 0);
      if (totalCheck <= 0) {
        this.showToast(this.t('toast.distribution.noTargetToDistribute'), 'warning');
        return;
      }
      const res = this.autoDistributeForDate(normDate, bId, true, { force: true });
      if (res.reason === 'no_present') {
        this.showToast(this.t('toast.distribution.noPresentStaff'), 'warning');
        return;
      }
      if (res.applied) {
        if (rec) rec.updatedAt = Date.now();
        this.markSyncPending(key);
        this.schedulePersist();
        this.triggerCloudSyncDebounced();
        const weight = normalizeManagerTargetWeight(this.settings?.branchManagerTargetWeight);
        this.showToast(this.t('toast.distribution.weightedApplied', '', { weight }), 'success');
      }
    },

    // ⭐ v23.27: استرداد أو إنشاء سجل اليوم من التارجت الشهري
    ensureDailyRecordFromMonthly(date, branchId) {
      if (!date || !branchId) return null;
      const normDate = normalizeDateStr(date) || date;
      const key = `${normDate}|${branchId}`;
      if (this.daily[key] && (Number(this.daily[key].baseTarget) > 0 || Number(this.daily[key].heroesTarget) > 0 || Number(this.daily[key].championsTarget) > 0)) {
        return this.daily[key];
      }
      const monthKey = `${normDate.slice(0, 7)}|${branchId}`;
      const mBase      = Number(this.monthlyTargets?.[monthKey]) || 0;
      const mHeroes    = Number(this.monthlyHeroesTargets?.[monthKey]) || 0;
      const mChampions = Number(this.monthlyChampionsTargets?.[monthKey]) || 0;
      if (mBase === 0 && mHeroes === 0 && mChampions === 0) return this.daily[key] || null;
      const [y, m] = normDate.slice(0, 7).split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const rec = this.normalizeDayRecord(key);
      if (!rec) return null;
      if (Number(rec.baseTarget) === 0 && Number(rec.heroesTarget) === 0 && Number(rec.championsTarget) === 0) {
        rec.baseTarget      = Math.round(mBase / daysInMonth);
        rec.heroesTarget    = Math.round(mHeroes / daysInMonth);
        rec.championsTarget = Math.round(mChampions / daysInMonth);
      }
      return rec;
    },
    // ================================================================
    //  Confetti
    // ================================================================
    checkConfetti() {
      if (this.championsPct >= 100 && !this._championsConfettiShown) {
        this._championsConfettiShown = true;
        this.showConfetti();
        this.addNotification({
          title: this.t('notif.confetti.championsTitle'),
          body: this.t('notif.confetti.championsBody', '', { pct: this.championsPct.toFixed(0) }),
          type: 'success',
        });
        setTimeout(() => { this._championsConfettiShown = false; }, 60000);
      } else if (this.heroesPct >= 100 && !this._confettiShown) {
        this._confettiShown = true;
        this.showConfetti();
        this.addNotification({
          title: this.t('notif.confetti.title'),
          body: this.t('notif.confetti.body', '', { pct: this.heroesPct.toFixed(0) }),
          type: 'success',
        });
        setTimeout(() => { this._confettiShown = false; }, 60000);
      }
    },
    showConfetti() {
      const container = document.getElementById('confetti-container');
      if (!container) return;
      const colors = ['#d4a84b', '#e6c074', '#10b981', '#3b82f6', '#ef4444', '#f59e0b'];
      for (let i = 0; i < 50; i++) {
        const piece = document.createElement('div');
        piece.className = 'confetti-piece';
        piece.style.left = Math.random() * 100 + '%';
        piece.style.background = colors[Math.floor(Math.random() * colors.length)];
        piece.style.animationDelay = Math.random() * 0.5 + 's';
        piece.style.animationDuration = (2 + Math.random() * 2) + 's';
        piece.style.transform = `rotate(${Math.random() * 360}deg)`;
        piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '0';
        container.appendChild(piece);
        setTimeout(() => piece.remove(), 4000);
      }
    },

    // ================================================================
    //  Persist / Load
    // ================================================================
    schedulePersist() {
      clearTimeout(this._saveDebounce);
      this._saveDebounce = setTimeout(() => {
        this.persist();
        const locale = this.t('locale.time');
        this.lastSaveTime = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
      }, 300);
    },
    persist(options = {}) {
      // ⭐ v23.9-SHIELD: 3 طبقات حماية
      try {
        // 🛡️ الطبقة 1: لا تُخزِّن قبل تحميل البيانات
        if (!this._dataLoaded) {
          console.warn('[persist] ⏸️ Blocked — data not loaded yet');
          return;
        }

        const savedBranches = JSON.parse(localStorage.getItem('samx_branches') || '[]');
        const savedStaff    = JSON.parse(localStorage.getItem('samx_staff') || '[]');

        // 🛡️ الطبقة 2: ارفض محو بيانات حقيقية
        const wipingBranches = (this.branches || []).length === 0 && savedBranches.length > 0;
        const wipingStaff    = (this.staff || []).length    === 0 && savedStaff.length    > 0;
        if (wipingBranches || wipingStaff) {
          console.error('[persist] 🛡️ BLOCKED wipe:', { 
            inMemory: { b: (this.branches||[]).length, s: (this.staff||[]).length },
            onDisk:   { b: savedBranches.length, s: savedStaff.length } 
          });
          return;
        }

        // 🛡️ الطبقة 3: اكتب
        try {
          localStorage.setItem('samx_branches', JSON.stringify(this.branches || []));
          localStorage.setItem('samx_staff', JSON.stringify(this.staff || []));
          localStorage.setItem('samx_daily', JSON.stringify(this.daily || {}));
          localStorage.setItem('samx_monthlyTargets', JSON.stringify(this.monthlyTargets || {}));
          localStorage.setItem('samx_monthlyHeroesTargets', JSON.stringify(this.monthlyHeroesTargets || {}));
          localStorage.setItem('samx_monthlyChampionsTargets', JSON.stringify(this.monthlyChampionsTargets || {}));
          localStorage.setItem('samx_yoyManualTotals', JSON.stringify(this.yoyManualTotals || {}));
          localStorage.setItem('samx_yoyNotes', JSON.stringify(this.yoyNotes || {}));
          localStorage.setItem('samx_attendance', JSON.stringify(this.attendance || {}));
          localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {}));
          localStorage.setItem('samx_theme', this.darkMode ? 'dark' : 'light');
          try { localStorage.setItem('samx_staff_chart_type', this.staffChartType); } catch(e) {}
        } catch (lsErr) {
          console.warn('[persist] localStorage write error:', lsErr);
          const isQuota = lsErr && (
            lsErr.name === 'QuotaExceededError' ||
            lsErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
            lsErr.code === 22 ||
            lsErr.code === 1014
          );
          if (isQuota && typeof this.showToast === 'function') {
            const now = Date.now();
            if (!this._lastQuotaToastAt || (now - this._lastQuotaToastAt) > 15000) {
              this._lastQuotaToastAt = now;
              this.showToast(this.t('storage.quotaFallback'), 'warning');
            }
          }
        }
        // ⭐ v24.0.0: حفظ تدريجي متوازي غير متزامن في IndexedDB (SamxDatabaseV24)
        this.persistToIndexedDB();

        // ⭐ v23.18 / v25.4.7: إرسال نسخة للسحابة في الخلفية (ما لم يُطلب تجاوز المؤقت لوجود رفع فوري منتظر)
        if (!options || !options.skipCloudDebounce) {
          this.triggerCloudSyncDebounced();
        }
      } catch (e) { console.warn('persist error', e); }
    },
    persistNow(options = {}) {
      clearTimeout(this._saveDebounce);
      this.persist(options);
    },
    load() {
      // 1. قراءة سريعة أولية من الكاش/localStorage لتفادي أي وميض أو تجميد في الواجهة (Zero UI Freeze)
      try {
        this.branches = JSON.parse(localStorage.getItem('samx_branches')) || [];
        this.staff = JSON.parse(localStorage.getItem('samx_staff')) || [];
        this.daily = JSON.parse(localStorage.getItem('samx_daily')) || {};
        this.closedDays = JSON.parse(localStorage.getItem('samx_closed_days')) || {};
        this.monthlyTargets = JSON.parse(localStorage.getItem('samx_monthlyTargets')) || {};
        this.monthlyHeroesTargets = JSON.parse(localStorage.getItem('samx_monthlyHeroesTargets')) || {};
        this.monthlyChampionsTargets = JSON.parse(localStorage.getItem('samx_monthlyChampionsTargets')) || {};
        this.yoyManualTotals = JSON.parse(localStorage.getItem('samx_yoyManualTotals')) || {};
        this.yoyNotes = JSON.parse(localStorage.getItem('samx_yoyNotes')) || {};
        this.attendance = JSON.parse(localStorage.getItem('samx_attendance')) || {};
        this.autoBackups = JSON.parse(localStorage.getItem('samx_auto_backups')) || [];
        const savedTheme = localStorage.getItem('samx_theme');
        this.darkMode = savedTheme ? savedTheme === 'dark' : false;
        this.loadNotifications();
        this.loadActivityLog();
        this.loadStaffPhotos();
        this.lastMorningAlertDate = localStorage.getItem('samx_last_morning_alert') || '';
        this.normalizeAllDailyRecords();
      } catch (e) {}
      this.applyTheme();
      this._dataLoaded = true;   // ⭐ v23.9-SHIELD: فتح البوابة
      console.log('[load] ✅ Data loaded:', this.branches.length, 'branches,', this.staff.length, 'staff');

      // 2. تحميل ومزامنة طبقة قاعدة البيانات المحلية الحديثة (IndexedDB SamxDatabaseV24) بالخلفية
      this.hydrateFromIndexedDB();
    },

    // ================================================================
    //  ⭐ v24.0.0: تكامل طبقة قاعدة البيانات المحلية (IndexedDB SamxDatabaseV24)
    // ================================================================
    async getDB() {
      if (typeof window !== 'undefined' && window.SamxDB) {
        return window.SamxDB;
      }
      try {
        const mod = await import('./db.js');
        if (mod) {
          if (typeof window !== 'undefined' && !window.SamxDB) {
            window.SamxDB = mod.default && mod.initDatabase ? mod : (mod.default || mod);
          }
          return mod.initDatabase ? mod : (mod.default || mod);
        }
      } catch (e) {
        if (typeof document !== 'undefined' && !window.SamxDB) {
          await new Promise((resolve) => {
            const s = document.createElement('script');
            s.type = 'module';
            s.src = './db.js';
            s.onload = () => resolve();
            s.onerror = () => resolve();
            document.head.appendChild(s);
          });
        }
      }
      return typeof window !== 'undefined' ? window.SamxDB : null;
    },

    async persistToIndexedDB() {
      try {
        const sdb = await this.getDB();
        if (!sdb) return;

        // تحويل ونزع تفاعلية Vue 3 (Unwrap Reactive Proxies) لتجنب DataCloneError
        const rawBranches = JSON.parse(JSON.stringify(this.branches || []));
        const rawStaff = JSON.parse(JSON.stringify(this.staff || []));
        const rawSettings = JSON.parse(JSON.stringify(this.settings || {}));

        // 1. حفظ الفروع والموظفين في IndexedDB
        if (rawBranches.length > 0 && sdb.saveBranchesBatch) {
          await sdb.saveBranchesBatch(rawBranches);
        }
        if (rawStaff.length > 0 && sdb.saveStaffBatch) {
          await sdb.saveStaffBatch(rawStaff);
        }

        // 2. حفظ جميع سجلات المبيعات اليومية دفعة واحدة (BulkPut) مع fallback لسجل اليوم المحدد
        const rawDaily = JSON.parse(JSON.stringify(this.daily || {}));
        if (sdb.saveDailyBatch && Object.keys(rawDaily).length > 0) {
          await sdb.saveDailyBatch(rawDaily);
        } else if (this.selectedDate && this.selectedBranchId && sdb.saveDayRecord) {
          const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
          const key = `${normDate}|${this.selectedBranchId}`;
          const currentDayRec = rawDaily[key];
          if (currentDayRec) {
            await sdb.saveDayRecord(normDate, this.selectedBranchId, currentDayRec);
          }
        }

        // 3. حفظ التارجت الشهري
        if (this.monthlyTargets && typeof this.monthlyTargets === 'object' && sdb.saveMonthlyTarget) {
          const rawMonthly = JSON.parse(JSON.stringify(this.monthlyTargets || {}));
          const rawHeroes = JSON.parse(JSON.stringify(this.monthlyHeroesTargets || {}));
          const rawChampions = JSON.parse(JSON.stringify(this.monthlyChampionsTargets || {}));
          const mKeys = Array.from(new Set([...Object.keys(rawMonthly), ...Object.keys(rawHeroes), ...Object.keys(rawChampions)]));
          for (const mk of mKeys) {
            const parts = mk.split('|');
            if (parts.length >= 2) {
              await sdb.saveMonthlyTarget(parts[0], parts.slice(1).join('|'), {
                baseTarget: Number(rawMonthly?.[mk]) || 0,
                heroesTarget: Number(rawHeroes?.[mk]) || 0,
                championsTarget: Number(rawChampions?.[mk]) || 0,
              });
            }
          }
        }

        // 4. حفظ الإعدادات والأرقام اليدوية للمقارنة السنوية
        if (rawSettings && sdb.saveSettings) {
          await sdb.saveSettings(rawSettings);
        }
        if (sdb.saveSettings) {
          const rawYoyTotals = JSON.parse(JSON.stringify(this.yoyManualTotals || {}));
          await sdb.saveSettings({ data: rawYoyTotals }, 'yoy_manual_totals');
          const rawYoyNotes = JSON.parse(JSON.stringify(this.yoyNotes || {}));
          await sdb.saveSettings({ data: rawYoyNotes }, 'yoy_notes');
        }
      } catch (err) {
        console.warn('[SamxDB] Async persistToIndexedDB error (non-fatal):', err);
      }
    },

    async hydrateFromIndexedDB() {
      try {
        const sdb = await this.getDB();
        if (!sdb || !sdb.initDatabase) return;

        await sdb.initDatabase();

        const rawDb = sdb.samxDbInstance ? await sdb.samxDbInstance.getDb() : null;
        const [idbBranches, idbStaff, idbDaily, idbMonthlyTargets, idbSettings, idbYoyManualTotals, idbYoyNotes] = await Promise.all([
          sdb.getAllBranches ? sdb.getAllBranches().catch(() => []) : Promise.resolve([]),
          sdb.getAllStaff ? sdb.getAllStaff().catch(() => []) : Promise.resolve([]),
          rawDb ? rawDb.daily.toArray().catch(() => []) : Promise.resolve([]),
          sdb.getAllMonthlyTargets ? sdb.getAllMonthlyTargets().catch(() => []) : Promise.resolve([]),
          sdb.getSettings ? sdb.getSettings().catch(() => null) : Promise.resolve(null),
          sdb.getSettings ? sdb.getSettings('yoy_manual_totals').catch(() => null) : Promise.resolve(null),
          sdb.getSettings ? sdb.getSettings('yoy_notes').catch(() => null) : Promise.resolve(null),
        ]);

        const hasIdbData = (idbBranches && idbBranches.length > 0) || (idbStaff && idbStaff.length > 0) || (idbDaily && idbDaily.length > 0);

        if (hasIdbData) {
          if ((!this.branches || this.branches.length === 0) && Array.isArray(idbBranches) && idbBranches.length > 0) {
            this.branches = idbBranches;
          }
          if ((!this.staff || this.staff.length === 0) && Array.isArray(idbStaff) && idbStaff.length > 0) {
            this.staff = idbStaff;
          }
          if (Array.isArray(idbDaily) && idbDaily.length > 0) {
            const mergedDaily = Object.assign({}, this.daily || {});
            idbDaily.forEach(rec => {
              if (rec && rec.key) {
                const existing = mergedDaily[rec.key];
                const idbTs = Number(rec.updatedAt) || 0;
                const localTs = Number(existing?.updatedAt) || 0;
                if (!existing || idbTs > localTs) {
                  mergedDaily[rec.key] = rec;
                }
              }
            });
            this.daily = mergedDaily;
          }
          if (Array.isArray(idbMonthlyTargets) && idbMonthlyTargets.length > 0) {
            if (!this.monthlyTargets) this.monthlyTargets = {};
            if (!this.monthlyHeroesTargets) this.monthlyHeroesTargets = {};
            if (!this.monthlyChampionsTargets) this.monthlyChampionsTargets = {};
            idbMonthlyTargets.forEach(mt => {
              if (mt && mt.key) {
                if (!(Number(this.monthlyTargets[mt.key]) > 0) && Number(mt.baseTarget) > 0) {
                  this.monthlyTargets[mt.key] = mt.baseTarget;
                }
                if (!(Number(this.monthlyHeroesTargets[mt.key]) > 0) && Number(mt.heroesTarget) > 0) {
                  this.monthlyHeroesTargets[mt.key] = mt.heroesTarget;
                }
                if (!(Number(this.monthlyChampionsTargets[mt.key]) > 0) && Number(mt.championsTarget) > 0) {
                  this.monthlyChampionsTargets[mt.key] = mt.championsTarget;
                }
              }
            });
          }
          if (idbSettings && typeof idbSettings === 'object') {
            this.settings = { ...this.settings, ...idbSettings };
            this.applyAllSettings();
          }
          if (idbYoyManualTotals && idbYoyManualTotals.data && typeof idbYoyManualTotals.data === 'object') {
            this.yoyManualTotals = { ...idbYoyManualTotals.data, ...(this.yoyManualTotals || {}) };
          }
          if (idbYoyNotes && idbYoyNotes.data && typeof idbYoyNotes.data === 'object') {
            this.yoyNotes = { ...idbYoyNotes.data, ...(this.yoyNotes || {}) };
          }
          this.normalizeAllDailyRecords();
          console.log('[SamxDB] ✅ Loaded data from IndexedDB (SamxDatabaseV24):', this.branches.length, 'branches,', this.staff.length, 'staff');
        } else {
          // هجرة أولية سلسة من localStorage إلى IndexedDB
          console.log('[SamxDB] 🚀 First time migration: syncing localStorage data into IndexedDB...');
          await this.migrateLocalStorageToIndexedDB(sdb);
        }
      } catch (err) {
        console.warn('[SamxDB] Hydration from IndexedDB failed, running on localStorage fallback:', err);
      }
    },

    async migrateLocalStorageToIndexedDB(sdb) {
      try {
        if (!sdb) sdb = await this.getDB();
        if (!sdb) return;

        const rawBranches = JSON.parse(JSON.stringify(this.branches || []));
        const rawStaff = JSON.parse(JSON.stringify(this.staff || []));
        const rawDaily = JSON.parse(JSON.stringify(this.daily || {}));
        const rawTargets = JSON.parse(JSON.stringify(this.monthlyTargets || {}));
        const rawHeroesTargets = JSON.parse(JSON.stringify(this.monthlyHeroesTargets || {}));
        const rawChampionsTargets = JSON.parse(JSON.stringify(this.monthlyChampionsTargets || {}));
        const rawSettings = JSON.parse(JSON.stringify(this.settings || {}));

        if (rawBranches.length > 0 && sdb.saveBranchesBatch) {
          await sdb.saveBranchesBatch(rawBranches);
        }
        if (rawStaff.length > 0 && sdb.saveStaffBatch) {
          await sdb.saveStaffBatch(rawStaff);
        }
        if (rawDaily && typeof rawDaily === 'object' && sdb.saveDayRecord) {
          const promises = Object.entries(rawDaily).map(([key, data]) => {
            const parts = key.split('|');
            if (parts.length >= 2) {
              return sdb.saveDayRecord(parts[0], parts.slice(1).join('|'), data);
            }
            return Promise.resolve();
          });
          await Promise.all(promises);
        }
        if (rawTargets && typeof rawTargets === 'object' && sdb.saveMonthlyTarget) {
          const allMtKeys = Array.from(new Set([...Object.keys(rawTargets), ...Object.keys(rawHeroesTargets), ...Object.keys(rawChampionsTargets)]));
          const mtPromises = allMtKeys.map(key => {
            const parts = key.split('|');
            if (parts.length >= 2) {
              const baseVal = rawTargets?.[key] || 0;
              const heroesVal = rawHeroesTargets?.[key] || 0;
              const championsVal = rawChampionsTargets?.[key] || 0;
              return sdb.saveMonthlyTarget(parts[0], parts.slice(1).join('|'), {
                baseTarget: Number(baseVal) || 0,
                heroesTarget: Number(heroesVal) || 0,
                championsTarget: Number(championsVal) || 0,
              });
            }
            return Promise.resolve();
          });
          await Promise.all(mtPromises);
        }
        if (rawSettings && typeof rawSettings === 'object' && sdb.saveSettings) {
          await sdb.saveSettings(rawSettings);
        }
        if (sdb.saveSettings) {
          const rawYoyTotals = JSON.parse(JSON.stringify(this.yoyManualTotals || {}));
          await sdb.saveSettings({ data: rawYoyTotals }, 'yoy_manual_totals');
          const rawYoyNotes = JSON.parse(JSON.stringify(this.yoyNotes || {}));
          await sdb.saveSettings({ data: rawYoyNotes }, 'yoy_notes');
        }
        console.log('[SamxDB] ✅ Migration to IndexedDB completed successfully');
      } catch (e) {
        console.warn('[SamxDB] Migration to IndexedDB error:', e);
      }
    },

    // ================================================================
    //  ⭐ v23.18 / v25.3.7: Cloudflare D1 Sync Engine (Bearer Auth + Offline-First)
    // ================================================================
    hasValidCloudToken() {
      if (!this.authToken || typeof this.authToken !== 'string') return false;
      if (this.authTokenExpiresAt && Number(this.authTokenExpiresAt) <= Date.now()) {
        return false;
      }
      return true;
    },

    saveCloudToken(token, expiresAt, rememberMe = false) {
      this.authToken = token || '';
      this.authTokenExpiresAt = Number(expiresAt) || 0;
      const shouldRemember = Boolean(rememberMe);
      this.rememberMe = shouldRemember;
      try {
        localStorage.removeItem(SAMX_AUTH_TOKEN_KEY);
        sessionStorage.removeItem(SAMX_AUTH_TOKEN_KEY);
        localStorage.setItem('samx_remember_me', shouldRemember ? '1' : '0');
        if (this.authToken) {
          const storage = shouldRemember ? localStorage : sessionStorage;
          storage.setItem(SAMX_AUTH_TOKEN_KEY, JSON.stringify({
            token: this.authToken,
            expiresAt: this.authTokenExpiresAt,
            rememberMe: shouldRemember,
          }));
        }
      } catch (e) {}
    },

    updateBiometricBoundToken(user, token, expiresAt) {
      try {
        const rawBinding = localStorage.getItem('samx_biometric_binding');
        const storedBinding = rawBinding ? JSON.parse(rawBinding) : this.biometricBinding;
        if (!storedBinding || !user) return;
        const uname = normalizeDigits(String(user.username || '')).trim().toLowerCase();
        const boundUname = normalizeDigits(String(storedBinding.username || '')).trim().toLowerCase();
        const matches = (user.id && storedBinding.userId === user.id) || (uname && boundUname === uname);
        if (!matches) return;
        const updatedBinding = {
          ...storedBinding,
          authToken: token || '',
          authTokenExpiresAt: Number(expiresAt) || 0,
        };
        this.biometricBinding = updatedBinding;
        localStorage.setItem('samx_biometric_binding', JSON.stringify(updatedBinding));
      } catch (e) {}
    },

    clearBiometricBoundToken() {
      try {
        const rawBinding = localStorage.getItem('samx_biometric_binding');
        const storedBinding = rawBinding ? JSON.parse(rawBinding) : this.biometricBinding;
        if (!storedBinding) return;
        const updatedBinding = {
          ...storedBinding,
          authToken: '',
          authTokenExpiresAt: 0,
        };
        this.biometricBinding = updatedBinding;
        localStorage.setItem('samx_biometric_binding', JSON.stringify(updatedBinding));
      } catch (e) {}
    },

    clearCloudToken() {
      this.authToken = '';
      this.authTokenExpiresAt = 0;
      try {
        localStorage.removeItem(SAMX_AUTH_TOKEN_KEY);
        sessionStorage.removeItem(SAMX_AUTH_TOKEN_KEY);
      } catch (e) {}
    },

    loadStoredCloudToken() {
      try {
        const sessionRaw = sessionStorage.getItem(SAMX_AUTH_TOKEN_KEY);
        const localRaw = localStorage.getItem(SAMX_AUTH_TOKEN_KEY);
        const raw = sessionRaw || localRaw;
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.token) return null;
        if (parsed.expiresAt && Number(parsed.expiresAt) <= Date.now()) {
          this.clearCloudToken();
          return null;
        }
        this.authToken = parsed.token;
        this.authTokenExpiresAt = Number(parsed.expiresAt) || 0;
        if (parsed.rememberMe !== undefined) {
          this.rememberMe = Boolean(parsed.rememberMe);
        } else if (localRaw && !sessionRaw) {
          this.rememberMe = true;
        }
        return parsed;
      } catch (e) {
        return null;
      }
    },

    async refreshCloudToken(options = {}) {
      const opts = options || {};
      const candidateToken = opts.token || this.authToken || '';
      const rememberMe = opts.rememberMe !== undefined ? Boolean(opts.rememberMe) : Boolean(this.rememberMe);
      if (!candidateToken) {
        return { ok: false, unauthorized: true, error: 'missing_token' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { ok: false, offline: true, error: 'offline' };
      }
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + candidateToken,
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
          body: JSON.stringify({ rememberMe }),
        });
        if (res.status === 401) {
          this.clearCloudToken();
          this.clearBiometricBoundToken();
          this.cloudSyncStatus = 'reauth';
          this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
          return { ok: false, unauthorized: true, error: this.cloudSyncError };
        }
        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status}` };
        }
        const data = await res.json();
        if (data && data.bindingConfigured === false) {
          this.cloudSyncStatus = 'unconfigured';
          return { ok: false, unconfigured: true, error: 'binding_unconfigured' };
        }
        if (data && data.success && data.token) {
          const nextRemember = data.rememberMe !== undefined ? Boolean(data.rememberMe) : rememberMe;
          this.saveCloudToken(data.token, data.expiresAt, nextRemember);
          const targetUser = data.user || this.currentUser;
          if (targetUser) {
            this.updateBiometricBoundToken(targetUser, data.token, data.expiresAt);
          }
          if (this.cloudSyncStatus === 'reauth') {
            this.cloudSyncStatus = this.pendingSyncCount > 0 ? 'pending' : 'synced';
          }
          this.cloudSyncError = '';
          return { ok: true, token: data.token, expiresAt: data.expiresAt, user: data.user || null };
        }
        return { ok: false, error: (data && data.error) || 'refresh_failed' };
      } catch (err) {
        return { ok: false, offline: typeof navigator !== 'undefined' && !navigator.onLine, error: err?.message || 'network_error' };
      }
    },

    openCloudReauthModal() {
      if (!this.currentUser) return;
      this.cloudReauthPassword = '';
      this.cloudReauthError = '';
      this.cloudReauthLoading = false;
      this.showCloudReauthPassword = false;
      this.cloudReauthRememberMe = true;
      this.showCloudReauthModal = true;
    },

    closeCloudReauthModal() {
      this.showCloudReauthModal = false;
      this.cloudReauthPassword = '';
      this.cloudReauthError = '';
      this.cloudReauthLoading = false;
      this.showCloudReauthPassword = false;
    },

    async submitCloudReauth() {
      if (!this.currentUser || this.cloudReauthLoading) return;
      const password = String(this.cloudReauthPassword || '').trim();
      if (!password) {
        this.cloudReauthError = this.t('users.errors.enterPassword', 'يرجى إدخال كلمة المرور');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.cloudReauthError = 'لا يوجد اتصال بالإنترنت حالياً';
        return;
      }
      this.cloudReauthLoading = true;
      this.cloudReauthError = '';
      try {
        const username = normalizeDigits(String(this.currentUser.username || '').trim()).toLowerCase();
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            password,
            rememberMe: Boolean(this.cloudReauthRememberMe),
          }),
        });
        if (res.status === 401) {
          this.cloudReauthError = this.t('users.errors.invalidCreds', 'بيانات الدخول غير صحيحة');
          this.cloudReauthLoading = false;
          return;
        }
        if (!res.ok) {
          this.cloudReauthError = `تعذر الاتصال بالخادم (HTTP ${res.status})`;
          this.cloudReauthLoading = false;
          return;
        }
        const authRes = await res.json();
        if (!authRes || !authRes.success || !authRes.token) {
          this.cloudReauthError = (authRes && authRes.error) || 'تعذر تجديد الجلسة السحابية';
          this.cloudReauthLoading = false;
          return;
        }
        const nextUser = authRes.user ? stripSensitiveUserObj(authRes.user) : this.currentUser;
        this.saveCloudToken(authRes.token, authRes.expiresAt, this.cloudReauthRememberMe);
        this.updateBiometricBoundToken(nextUser, authRes.token, authRes.expiresAt);
        await saveLocalVerifier(nextUser.username || username, password);
        saveOfflineProfile(nextUser);
        this.cloudSyncError = '';
        this.cloudSyncStatus = 'syncing';
        this.startSyncRetryLoop();
        this.closeCloudReauthModal();

        // دمج آمن من السحابة أولاً دون حذف البيانات المحلية، ثم رفع كافة السجلات المعلّقة فوراً
        await this.syncFromCloud(false);
        if (this.pendingSyncCount > 0 && this._cloudPulledOnce) {
          const pushRes = await this.syncToCloud({
            immediate: true,
            reason: 'reauthFlush',
            allowAutoPull: false,
            notifyOnError: true,
          });
          if (pushRes && pushRes.ok) {
            this.showToast('تم تجديد الدخول السحابي ومزامنة كافة البيانات المعلّقة ✅', 'success');
          }
        } else if (this._cloudPulledOnce) {
          this.showToast('تم تجديد الدخول السحابي وربط المزامنة بنجاح ✅', 'success');
        }
      } catch (err) {
        this.cloudReauthError = err?.message || 'تعذر الاتصال بالخادم';
      } finally {
        this.cloudReauthLoading = false;
      }
    },

    onSyncBadgeClick() {
      if (this.syncBadgeState === 'reauth' && this.currentUser) {
        this.openCloudReauthModal();
        return;
      }
      this.syncNow();
    },

    async checkCloudHealth(isManual = false) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.cloudSyncStatus = 'offline';
        if (isManual) this.showToast(this.t('toast.offline') || 'لا يوجد اتصال بالإنترنت', 'warning');
        return false;
      }

      try {
        this.cloudSyncStatus = 'syncing';
        const res = await fetch(`/api/health?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.bindingConfigured === false) {
          this.cloudSyncStatus = 'unconfigured';
          this.loginSyncMsg = this.t('cloud.unconfigured');
          this.loginSyncMsgType = 'error';
          if (isManual) {
            this.showToast(this.loginSyncMsg, 'info');
          }
          return false;
        }

        if (this.currentUser && !this.hasValidCloudToken()) {
          this.cloudSyncStatus = 'reauth';
          this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
        } else {
          this.cloudSyncStatus = this.hasValidCloudToken()
            ? (this.pendingSyncCount > 0 ? 'pending' : 'synced')
            : 'idle';
          this.cloudSyncError = '';
        }
        this.loginSyncMsg = this.t('cloud.ready');
        this.loginSyncMsgType = 'success';
        if (this._loginSyncMsgTimer) clearTimeout(this._loginSyncMsgTimer);
        this._loginSyncMsgTimer = setTimeout(() => {
          if (this.loginSyncMsgType === 'success') this.loginSyncMsg = '';
        }, 3000);

        if (isManual) {
          this.showToast(this.loginSyncMsg, 'success');
        }
        return true;
      } catch (err) {
        this.cloudSyncStatus = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'error';
        this.loginSyncMsg = this.t('cloud.connectFailed', { error: err.message || this.t('cloud.unknownError') });
        this.loginSyncMsgType = 'error';
        if (isManual) {
          this.showToast(this.loginSyncMsg, 'error');
        }
        return false;
      }
    },

    loadPendingSyncKeys() {
      try {
        const raw = localStorage.getItem('samx_pending_sync_keys');
        const arr = raw ? JSON.parse(raw) : [];
        this.pendingSyncKeys = Array.isArray(arr)
          ? Array.from(new Set(arr.map(k => String(k || '').trim()).filter(Boolean)))
          : [];
      } catch (e) {
        this.pendingSyncKeys = [];
      }
      if (this.pendingSyncKeys.length > 0 && this.cloudSyncStatus === 'idle') {
        this.cloudSyncStatus = 'pending';
      }
    },

    savePendingSyncKeys() {
      try {
        localStorage.setItem('samx_pending_sync_keys', JSON.stringify(this.pendingSyncKeys || []));
      } catch (e) {}
    },

    markSyncPending(key = '__global__') {
      const k = String(key || '__global__').trim();
      if (!k) return;
      if (!Array.isArray(this.pendingSyncKeys)) this.pendingSyncKeys = [];
      if (!this.pendingSyncKeys.includes(k)) {
        this.pendingSyncKeys = [...this.pendingSyncKeys, k];
        this.savePendingSyncKeys();
      }
      if (this.cloudSyncStatus === 'synced' || this.cloudSyncStatus === 'idle') {
        this.cloudSyncStatus = 'pending';
      }
    },

    clearPendingSyncKeys(pushedKeys = []) {
      if (!Array.isArray(this.pendingSyncKeys) || this.pendingSyncKeys.length === 0) return;
      if (!Array.isArray(pushedKeys) || pushedKeys.length === 0) {
        this.pendingSyncKeys = [];
      } else {
        const pushedSet = new Set(pushedKeys);
        this.pendingSyncKeys = this.pendingSyncKeys.filter(k => !pushedSet.has(k));
      }
      this.savePendingSyncKeys();
    },

    notifyLocalOnlyFailure(reason, forceToast = false) {
      if (this._isLoggingOut || !this.currentUser) return;
      const msg = reason || 'تعذر الاتصال بالخادم';
      this.cloudSyncError = msg;
      const now = Date.now();
      if (forceToast || !this._lastSyncErrToastAt || (now - this._lastSyncErrToastAt) > 10000) {
        this._lastSyncErrToastAt = now;
        if (typeof this.showToast === 'function') {
          this.showToast(`تم الحفظ محلياً فقط — فشل الرفع للسحابة: ${msg}`, 'warning');
        }
      }
    },

    startSyncRetryLoop() {
      if (this._syncRetryTimer) clearInterval(this._syncRetryTimer);
      this._syncRetryTimer = setInterval(() => {
        if (
          !this._isLoggingOut &&
          this.pendingSyncCount > 0 &&
          this.currentUser &&
          this.hasValidCloudToken() &&
          (typeof navigator === 'undefined' || navigator.onLine) &&
          this.cloudSyncStatus !== 'syncing'
        ) {
          this.syncToCloud({ immediate: false, reason: 'retryQueue', allowAutoPull: true, notifyOnError: false });
        }
      }, 30000);
    },

    stopSyncRetryLoop() {
      if (this._syncRetryTimer) {
        clearInterval(this._syncRetryTimer);
        this._syncRetryTimer = null;
      }
      if (this._cloudSyncDebounce) {
        clearTimeout(this._cloudSyncDebounce);
        this._cloudSyncDebounce = null;
      }
    },

    triggerCloudSyncDebounced(key = null) {
      if (key) this.markSyncPending(key);
      if (this._isLoggingOut || !this.currentUser || !this.hasValidCloudToken()) return;
      clearTimeout(this._cloudSyncDebounce);
      this._cloudSyncDebounce = setTimeout(() => {
        if (this._isLoggingOut || !this.currentUser) return;
        this.syncToCloud({ immediate: false, reason: 'debounced', allowAutoPull: true });
      }, 1200);
    },

    async syncToCloud(options = {}) {
      const opts = (typeof options === 'boolean')
        ? { immediate: options, allowAutoPull: true, notifyOnError: options }
        : (options || {});
      const isImmediate = Boolean(opts.immediate);
      const isLogoutFlush = opts.reason === 'logoutFlush';
      const notifyOnError = opts.notifyOnError !== undefined ? Boolean(opts.notifyOnError) : (isImmediate && !isLogoutFlush);
      const allowAutoPull = opts.allowAutoPull !== undefined ? Boolean(opts.allowAutoPull) : true;
      const targetKeys = Array.isArray(opts.keys) ? opts.keys.filter(Boolean) : [];
      targetKeys.forEach(k => this.markSyncPending(k));

      if (this._isLoggingOut && !isLogoutFlush) {
        return { ok: false, status: 'logging_out', error: 'logging_out' };
      }

      if (!this._dataLoaded) {
        return { ok: false, status: 'not_loaded', error: 'البيانات لم تكتمل تحميلها بعد' };
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.cloudSyncStatus = 'offline';
        const reason = 'لا يوجد اتصال بالإنترنت';
        this.notifyLocalOnlyFailure(reason, notifyOnError);
        return { ok: false, status: 'offline', offline: true, error: reason };
      }

      if (!this.currentUser) {
        return { ok: false, status: 'no_session', unauthorized: true, error: 'no_session' };
      }

      if (!this.hasValidCloudToken()) {
        const isExpired = Boolean(this.authToken && this.authTokenExpiresAt && Number(this.authTokenExpiresAt) <= Date.now());
        if (isExpired) {
          this.clearCloudToken();
          this.clearBiometricBoundToken();
        }
        const reason = isExpired
          ? 'انتهت جلسة المزامنة السحابية (401) — أعد الدخول للمزامنة'
          : 'جلسة محلية — أعد الدخول للمزامنة';
        this.cloudSyncStatus = 'reauth';
        this.notifyLocalOnlyFailure(reason, notifyOnError);
        return { ok: false, status: 'unauthorized', unauthorized: true, error: reason };
      }

      // حماية السحابة: إذا لم يُسحب بعد، قم بسحب ودمج آمن أولاً (بدلاً من ابتلاع الرفع بصمت)
      if (!this._cloudPulledOnce) {
        if (allowAutoPull) {
          console.info('[CloudSync] Initial pull required before push — pulling safely first...');
          await this.syncFromCloud(false);
        }
        if (!this._cloudPulledOnce) {
          const reason = this.cloudSyncError || 'تعذر التحقق من نسخة السحابة قبل الرفع';
          this.cloudSyncStatus = 'error';
          this.notifyLocalOnlyFailure(reason, notifyOnError);
          return { ok: false, status: 'pull_required', error: reason };
        }
      }

      // حماية من رفع مصفوفات فارغة تمحو السحابة
      if ((!this.branches || this.branches.length === 0) && (!this.staff || this.staff.length === 0)) {
        return { ok: false, status: 'empty_dataset', error: 'لا توجد بيانات فروع أو موظفين للرفع' };
      }

      // انتظر أي عملية رفع جارية ثم نفّذ رفعاً جديداً يشمل آخر تعديل
      if (this._syncPushPromise && !opts._afterWait) {
        try { await this._syncPushPromise; } catch (_) {}
        return this.syncToCloud({ ...opts, _afterWait: true });
      }

      const pushRun = (async () => {
        const keysSnapshot = Array.from(new Set([
          ...(this.pendingSyncKeys || []),
          ...targetKeys,
        ]));

        try {
          clearTimeout(this._cloudSyncDebounce);
          this.cloudSyncStatus = 'syncing';
          const sanitizedPayloadUsers = (this.users || []).map(u => {
            if (!u || typeof u !== 'object') return u;
            const copy = { ...u };
            delete copy.password;
            delete copy.salt;
            if (!copy.newPassword) delete copy.newPassword;
            return copy;
          });

          const payload = {
            branches: this.branches || [],
            staff: this.staff || [],
            daily: this.daily || {},
            closedDays: this.closedDays || {},
            monthlyTargets: this.monthlyTargets || {},
            monthlyHeroesTargets: this.monthlyHeroesTargets || {},
            monthlyChampionsTargets: this.monthlyChampionsTargets || {},
            yoyManualTotals: this.yoyManualTotals || {},
            yoyNotes: this.yoyNotes || {},
            attendance: this.attendance || {},
            activityLog: this.activityLog || [],
            users: sanitizedPayloadUsers,
            branding: this.branding || null,
            updated_at: Date.now(),
          };
          const yoyTombstones = Object.entries(payload.yoyManualTotals || {})
            .filter(([, v]) => v === null)
            .map(([k]) => k);
          const yoyNoteTombstones = Object.entries(payload.yoyNotes || {})
            .filter(([, v]) => v === null)
            .map(([k]) => k);

          const bodyStr = JSON.stringify({ payload, version: APP_VERSION });
          const fetchOpts = {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer ' + this.authToken,
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
            body: bodyStr,
          };
          if (opts.keepalive && bodyStr.length < 60000) {
            fetchOpts.keepalive = true;
          }

          const res = await fetch('/api/sync', fetchOpts);

          if (res.status === 401) {
            this.clearCloudToken();
            this.clearBiometricBoundToken();
            const reason = 'انتهت جلسة المزامنة السحابية (401) — أعد الدخول للمزامنة';
            this.cloudSyncStatus = 'reauth';
            this.notifyLocalOnlyFailure(reason, notifyOnError);
            return { ok: false, status: 'unauthorized', unauthorized: true, error: reason };
          }

          if (res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            const reason = errData.error || 'غير مصرح بهذه العملية (403)';
            this.cloudSyncStatus = 'error';
            this.notifyLocalOnlyFailure(reason, true);
            return { ok: false, status: 'forbidden', forbidden: true, error: reason };
          }

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            const reason = errData.error || `خطأ خادم (HTTP ${res.status})`;
            throw new Error(reason);
          }

          const data = await res.json();
          if (data.bindingConfigured === false) {
            const reason = 'قاعدة بيانات D1 غير مربوطة بعد في Cloudflare';
            this.cloudSyncStatus = 'unconfigured';
            this.notifyLocalOnlyFailure(reason, notifyOnError);
            return { ok: false, status: 'unconfigured', unconfigured: true, error: reason };
          }

          if (data.success) {
            if (yoyTombstones.length > 0 && this.yoyManualTotals && typeof this.yoyManualTotals === 'object') {
              const cleanedManual = { ...this.yoyManualTotals };
              let manualChanged = false;
              for (const tk of yoyTombstones) {
                if (cleanedManual[tk] === null) {
                  delete cleanedManual[tk];
                  manualChanged = true;
                }
              }
              if (manualChanged) {
                this.yoyManualTotals = cleanedManual;
                try { localStorage.setItem('samx_yoyManualTotals', JSON.stringify(this.yoyManualTotals || {})); } catch (e) {}
                this.persistToIndexedDB();
              }
            }
            if (yoyNoteTombstones.length > 0 && this.yoyNotes && typeof this.yoyNotes === 'object') {
              const cleanedNotes = { ...this.yoyNotes };
              let notesChanged = false;
              for (const tk of yoyNoteTombstones) {
                if (cleanedNotes[tk] === null) {
                  delete cleanedNotes[tk];
                  notesChanged = true;
                }
              }
              if (notesChanged) {
                this.yoyNotes = cleanedNotes;
                try { localStorage.setItem('samx_yoyNotes', JSON.stringify(this.yoyNotes || {})); } catch (e) {}
                this.persistToIndexedDB();
              }
            }
            this.clearPendingSyncKeys(keysSnapshot);
            this.cloudSyncStatus = this.pendingSyncCount > 0 ? 'pending' : 'synced';
            this.cloudSyncError = '';
            console.info('[CloudSync] Push succeeded', {
              reason: opts.reason || 'sync',
              storageMode: data.storageMode || 'single',
              partitionsCount: data.partitionsCount ?? 0,
              writtenPartitionsCount: data.writtenPartitionsCount ?? null,
              updated_at: data.updated_at ?? null,
            });
            const locale = this.t ? this.t('locale.time') : 'ar-SA';
            this.lastCloudSyncTime = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
            try { localStorage.setItem('samx_last_cloud_sync', String(data.updated_at || Date.now())); } catch (e) {}
            return { ok: true, status: 'saved', updated_at: data.updated_at, writtenPartitionsCount: data.writtenPartitionsCount };
          } else {
            const reason = data.error || 'فشل غير معروف من الخادم';
            this.cloudSyncStatus = 'error';
            this.notifyLocalOnlyFailure(reason, true);
            return { ok: false, status: 'error', error: reason };
          }
        } catch (err) {
          const isOffline = (typeof navigator !== 'undefined' && !navigator.onLine);
          const reason = isOffline ? 'انقطع الاتصال بالإنترنت' : (err.message || 'خطأ شبكة غير معروف');
          console.warn('[CloudSync] Push failed:', reason);
          this.cloudSyncStatus = isOffline ? 'offline' : 'error';
          this.notifyLocalOnlyFailure(reason, notifyOnError);
          return { ok: false, status: isOffline ? 'offline' : 'error', offline: isOffline, error: reason };
        }
      })();

      this._syncPushPromise = pushRun;
      try {
        return await pushRun;
      } finally {
        if (this._syncPushPromise === pushRun) {
          this._syncPushPromise = null;
        }
      }
    },

    async syncFromCloud(isManual = false) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.cloudSyncStatus = 'offline';
        if (isManual) this.showToast(this.t('toast.offline') || 'لا يوجد اتصال بالإنترنت', 'warning');
        return;
      }

      if (!this.currentUser || !this.hasValidCloudToken()) {
        if (isManual) {
          return await this.checkCloudHealth(true);
        }
        return;
      }

      try {
        this.cloudSyncStatus = 'syncing';
        const res = await fetch(`/api/sync?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
            'Authorization': 'Bearer ' + this.authToken,
          },
        });

        if (res.status === 401) {
          this.clearCloudToken();
          this.clearBiometricBoundToken();
          this.cloudSyncStatus = 'reauth';
          this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
          this.loginSyncMsg = this.cloudSyncError;
          this.loginSyncMsgType = 'error';
          if (isManual) this.showToast(this.cloudSyncError, 'warning');
          return;
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const resJson = await res.json();
        if (resJson.bindingConfigured === false) {
          this.cloudSyncStatus = 'unconfigured';
          this.loginSyncMsg = 'قاعدة بيانات D1 غير مربوطة بعد في Cloudflare (Binding: DB)';
          this.loginSyncMsgType = 'error';
          if (isManual) {
            this.showToast('قاعدة بيانات Cloudflare D1 غير مربوطة بعد في لوحة التحكم (Binding Name: DB)', 'info');
          }
          return;
        }

        if (resJson.success === false && resJson.error) {
          throw new Error(resJson.error);
        }

        if (!resJson.data || resJson.status === 'empty') {
          // السحابة فارغة — هذا أول تشغيل للنظام
          console.info('[CloudSync] Pull succeeded (empty cloud)', {
            storageMode: resJson.storageMode || 'single',
            partitionsCount: resJson.partitionsCount ?? 0,
          });
          this._cloudPulledOnce = true;
          this.cloudSyncStatus = 'synced';
          this.loginSyncMsg = this.t('cloud.dbReady');
          this.loginSyncMsgType = 'success';
          if (this._loginSyncMsgTimer) clearTimeout(this._loginSyncMsgTimer);
          this._loginSyncMsgTimer = setTimeout(() => {
            if (this.loginSyncMsgType === 'success') {
              this.loginSyncMsg = '';
            }
          }, 3000);
          if ((this.branches && this.branches.length > 0) || (this.staff && this.staff.length > 0)) {
            await this.syncToCloud();
          }
          if (isManual) {
            this.showToast('تم تهيئة قاعدة D1 ورفع نسختك المحلية إليها بنجاح ✅', 'success');
          }
          return;
        }

        const cloud = resJson.data;
        const cloudUpdatedAt = resJson.updated_at || cloud.updated_at || 0;

        // 1. ⭐ حماية وتحديث حسابات المستخدمين في المزامنة السحابية بأمان (دون تجزئات كلمات المرور)
        if (Array.isArray(cloud.users) && cloud.users.length > 0) {
          const localUsers = Array.isArray(this.users) ? this.users : [];
          const localUserMap = new Map();
          localUsers.forEach(u => {
            if (u && u.username) {
              localUserMap.set(normalizeDigits(u.username.trim()).toLowerCase(), u);
            }
          });

          const mergedMap = new Map();
          cloud.users.forEach(cu => {
            if (!cu || !cu.username) return;
            const cleanCloudUser = stripSensitiveUserObj(cu);
            const unameKey = normalizeDigits(cleanCloudUser.username.trim()).toLowerCase();
            const existingLocal = localUserMap.get(unameKey);

            if (existingLocal) {
              const mergedRole = cleanCloudUser.role || existingLocal.role || 'manager';
              const defaultRolePerms = ROLE_PERMISSIONS[mergedRole] || DEFAULT_PERMISSIONS;
              const mergedPermissions = {
                ...defaultRolePerms,
                ...(existingLocal.permissions || {}),
                ...(cleanCloudUser.permissions || {})
              };

              const mergedUser = stripSensitiveUserObj({
                ...existingLocal,
                ...cleanCloudUser,
                username: cleanCloudUser.username.trim(),
                role: mergedRole,
                permissions: mergedPermissions,
              });
              if (existingLocal.passwordHash) mergedUser.passwordHash = existingLocal.passwordHash;
              mergedMap.set(unameKey, mergedUser);
            } else {
              const uRole = cleanCloudUser.role || 'manager';
              mergedMap.set(unameKey, {
                ...cleanCloudUser,
                username: cleanCloudUser.username.trim(),
                permissions: cleanCloudUser.permissions || { ...(ROLE_PERMISSIONS[uRole] || DEFAULT_PERMISSIONS) },
              });
            }
          });

          // لغير المسؤول، احتفظ فقط بتحديث المستخدم الحالي في الذاكرة المحلية ولا تترك أي حسابات غير مصرح بها
          if (this.currentUser && this.currentUser.role === 'admin') {
            this.users = Array.from(mergedMap.values());
          } else {
            localUsers.forEach(lu => {
              if (lu && lu.username) {
                const unameKey = normalizeDigits(lu.username.trim()).toLowerCase();
                if (!mergedMap.has(unameKey)) {
                  mergedMap.set(unameKey, stripSensitiveUserObj(lu));
                }
              }
            });
            this.users = Array.from(mergedMap.values());
          }

          try {
            localStorage.setItem('samx_users', JSON.stringify(this.users.map(u => {
              const copy = { ...u };
              delete copy.newPassword;
              delete copy.password;
              delete copy.salt;
              return copy;
            })));
          } catch (e) {}

          if (this.currentUser && this.currentUser.username) {
            const activeKey = normalizeDigits(this.currentUser.username.trim()).toLowerCase();
            const updatedActive = mergedMap.get(activeKey);
            if (updatedActive) {
              this.currentUser.role = updatedActive.role;
              this.currentUser.branchId = updatedActive.branchId || '';
              this.currentUser.permissions = { ...(updatedActive.permissions || this.currentUser.permissions) };
              saveOfflineProfile(this.currentUser);
              try {
                localStorage.setItem('samx_current_user', JSON.stringify(stripSensitiveUserObj(this.currentUser)));
              } catch (e) {}
            }
          }
        }

        // 2. مزامنة الفروع والموظفين
        if (Array.isArray(cloud.branches) && cloud.branches.length > 0) {
          this.branches = cloud.branches;
        }
        if (Array.isArray(cloud.staff) && cloud.staff.length > 0) {
          this.staff = cloud.staff;
        }

        // 3. ⭐ v25.3.11: دمج سجل اليوميات على مستوى كل سجل (Record-level updatedAt Merge) مع توحيد المفاتيح
        if (cloud.daily && typeof cloud.daily === 'object') {
          const mergedDaily = Object.assign({}, this.daily || {});
          Object.entries(cloud.daily).forEach(([k, cRec]) => {
            if (!cRec || typeof cRec !== 'object') return;
            const parsed = parseDailyKey(k);
            let targetKey = k;
            if (parsed) {
              targetKey = parsed.canonicalKey;
            } else {
              const parts = k.split('|');
              const rawDate = parts[0];
              const branchId = parts.slice(1).join('|');
              const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(rawDate) : normalizeDateStr(rawDate)) || rawDate;
              targetKey = `${normDate}|${branchId}`;
            }

            const cloneCloudRec = () => {
              const copy = JSON.parse(JSON.stringify(cRec));
              copy.baseTarget = Number(cRec.baseTarget) || 0;
              copy.heroesTarget = Number(cRec.heroesTarget) || 0;
              copy.championsTarget = Number(cRec.championsTarget) || 0;
              copy.manualExtra = Number(cRec.manualExtra) || 0;
              copy.externalReturn = (Number(cRec.externalReturn) || 0) < 0 ? Number(cRec.externalReturn) : 0;
              copy.externalReturnNote = typeof cRec.externalReturnNote === 'string' ? cRec.externalReturnNote.slice(0, 80) : '';
              copy.invoices = Number(cRec.invoices) || 0;
              copy.pieces = Number(cRec.pieces) || 0;
              copy.monthlyTarget = cRec.monthlyTarget !== undefined ? (Number(cRec.monthlyTarget) || 0) : (copy.monthlyTarget || 0);
              copy.mtdSales = cRec.mtdSales !== undefined ? (Number(cRec.mtdSales) || 0) : (copy.mtdSales || 0);
              copy.isClosed = Boolean(cRec.isClosed);
              if (cRec.updatedAt !== undefined) copy.updatedAt = Number(cRec.updatedAt) || 0;
              if (!copy.staffData || typeof copy.staffData !== 'object') copy.staffData = {};
              return copy;
            };

            if (!mergedDaily[targetKey]) {
              mergedDaily[targetKey] = cloneCloudRec();
            } else {
              mergedDaily[targetKey] = _mergeTwoDailyRecords(mergedDaily[targetKey], cloneCloudRec());
            }
          });
          this.daily = mergedDaily;
          this.normalizeAllDailyRecords();
        }

        // 3.5 ⭐ v25.3.11: دمج الأيام المغلقة (closedDays) على المفتاح القياسي مع احترام إعادة الفتح الأحدث (reopenedAt > closedAt)
        {
          const mergedClosedDays = {};
          const ingestClosedEntry = (ck, closedMeta) => {
            if (!closedMeta || typeof closedMeta !== 'object') return;
            const parsed = parseDailyKey(ck);
            const targetKey = parsed ? parsed.canonicalKey : ck;
            const prev = mergedClosedDays[targetKey];
            if (!prev || (Number(closedMeta.closedAt) || 0) >= (Number(prev.closedAt) || 0)) {
              mergedClosedDays[targetKey] = Object.assign({}, closedMeta);
            }
          };
          Object.entries(this.closedDays || {}).forEach(([ck, meta]) => ingestClosedEntry(ck, meta));
          Object.entries((cloud.closedDays && typeof cloud.closedDays === 'object') ? cloud.closedDays : {}).forEach(([ck, meta]) => ingestClosedEntry(ck, meta));

          Object.keys(mergedClosedDays).forEach(ck => {
            const closedMeta = mergedClosedDays[ck];
            const closedAt = Number(closedMeta?.closedAt) || 0;
            const parsed = parseDailyKey(ck);
            const dRec = (this.daily && ((parsed && this.daily[parsed.canonicalKey]) || this.daily[ck])) || null;
            if (dRec && dRec.isClosed === false) {
              const reopenedAt = Number(dRec.reopenedAt) || 0;
              const recClosedAt = Number(dRec.closedAt) || 0;
              if (reopenedAt > Math.max(closedAt, recClosedAt)) {
                delete mergedClosedDays[ck];
              }
            }
          });
          this.closedDays = mergedClosedDays;
          try { localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {})); } catch (_) {}
        }

        // 4. ⭐ v23.28: مزامنة التارجت الشهري والتحدي والأبطال الشهري
        if (cloud.monthlyTargets && typeof cloud.monthlyTargets === 'object') {
          this.monthlyTargets = Object.assign({}, this.monthlyTargets || {}, cloud.monthlyTargets);
        }
        if (cloud.monthlyHeroesTargets && typeof cloud.monthlyHeroesTargets === 'object') {
          this.monthlyHeroesTargets = Object.assign({}, this.monthlyHeroesTargets || {}, cloud.monthlyHeroesTargets);
        }
        if (cloud.monthlyChampionsTargets && typeof cloud.monthlyChampionsTargets === 'object') {
          this.monthlyChampionsTargets = Object.assign({}, this.monthlyChampionsTargets || {}, cloud.monthlyChampionsTargets);
        }
        if (cloud.yoyManualTotals && typeof cloud.yoyManualTotals === 'object') {
          const mergedManual = {};
          Object.entries(this.yoyManualTotals || {}).forEach(([k, v]) => {
            if (v === null) {
              mergedManual[k] = null;
            } else if (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0) {
              mergedManual[k] = Number(v);
            }
          });
          Object.entries(cloud.yoyManualTotals).forEach(([k, v]) => {
            if (v === null) {
              delete mergedManual[k];
            } else if (mergedManual[k] === null) {
              // الإبقاء على إشارة المسح المحلية المعلّقة لحين تأكيد رفعها إلى السحابة
            } else if (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0) {
              mergedManual[k] = Number(v);
            }
          });
          this.yoyManualTotals = mergedManual;
        }
        if (cloud.yoyNotes && typeof cloud.yoyNotes === 'object') {
          this.yoyNotes = mergeYoYNotesWithTombstones(this.yoyNotes, cloud.yoyNotes);
        }
        if (this.currentView === 'yoy') {
          this.ensureYoYDefaults();
        }

        // 5. مزامنة الحضور والهوية
        if (cloud.attendance && typeof cloud.attendance === 'object') {
          this.attendance = Object.assign({}, this.attendance || {}, cloud.attendance);
        }
        if (cloud.branding && typeof cloud.branding === 'object') {
          this.branding = { ...this.branding, ...cloud.branding };
        }

        // 5.5 ⭐ v25.2.0: مزامنة ودمج سجل التدقيق السحابي التراكمي (Audit Trail Cumulative Merge)
        if (Array.isArray(cloud.activityLog) && cloud.activityLog.length > 0) {
          const logMap = new Map();
          [...(this.activityLog || []), ...cloud.activityLog].forEach(entry => {
            if (!entry) return;
            const key = entry.id || `${entry.timestamp}_${entry.action}`;
            if (!logMap.has(key)) logMap.set(key, entry);
          });
          this.activityLog = Array.from(logMap.values())
            .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
            .slice(0, 500);
          try {
            localStorage.setItem('samx_activity_log', JSON.stringify(this.activityLog));
          } catch (e) {}
        }

        // 6. ⭐ v23.28: حفظ فوري لكافة الجداول في localStorage بالهاتف
        try {
          localStorage.setItem('samx_branches', JSON.stringify(this.branches || []));
          localStorage.setItem('samx_staff', JSON.stringify(this.staff || []));
          localStorage.setItem('samx_daily', JSON.stringify(this.daily || {}));
          localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {}));
          localStorage.setItem('samx_monthlyTargets', JSON.stringify(this.monthlyTargets || {}));
          localStorage.setItem('samx_monthlyHeroesTargets', JSON.stringify(this.monthlyHeroesTargets || {}));
          localStorage.setItem('samx_monthlyChampionsTargets', JSON.stringify(this.monthlyChampionsTargets || {}));
          localStorage.setItem('samx_yoyManualTotals', JSON.stringify(this.yoyManualTotals || {}));
          localStorage.setItem('samx_yoyNotes', JSON.stringify(this.yoyNotes || {}));
          localStorage.setItem('samx_attendance', JSON.stringify(this.attendance || {}));
          localStorage.setItem('samx_users', JSON.stringify((this.users || []).map(u => {
            const copy = { ...u };
            delete copy.newPassword;
            delete copy.password;
            delete copy.salt;
            return copy;
          })));
          if (this.branding) localStorage.setItem('samx_branding', JSON.stringify(this.branding));
          localStorage.setItem('samx_last_cloud_sync', String(cloudUpdatedAt || Date.now()));
        } catch (e) {
          console.warn('[Sync] LocalStorage write error:', e);
        }

        await this.persistToIndexedDB();

        // 7. ⭐ v23.28 / v25.4.7: إعادة حساب التارجت وتوزيعه بدون تعديل timestamp أو إفساد اليوميات المغلقة
        if (this.selectedDate && this.selectedBranchId) {
          this.autoDistributeCurrentDay(false, { onlyIfEmpty: true });
        }
        this.refreshCharts();

        // 8. تأكيد إتمام السحب بنجاح لحماية السحابة وتفعيل إمكانية الرفع
        this._cloudPulledOnce = true;
        this.cloudSyncStatus = this.pendingSyncCount > 0 ? 'pending' : 'synced';
        this.cloudSyncError = '';
        console.info('[CloudSync] Pull succeeded', {
          storageMode: resJson.storageMode || 'single',
          partitionsCount: resJson.partitionsCount ?? 0,
        });
        const locale = this.t ? this.t('locale.time') : 'ar-SA';
        this.lastCloudSyncTime = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
        try { localStorage.setItem('samx_last_cloud_sync', String(cloudUpdatedAt || Date.now())); } catch (e) {}

        this.loginSyncMsg = this.t('cloud.syncedSuccess');
        this.loginSyncMsgType = 'success';

        if (this._loginSyncMsgTimer) clearTimeout(this._loginSyncMsgTimer);
        this._loginSyncMsgTimer = setTimeout(() => {
          if (this.loginSyncMsgType === 'success') {
            this.loginSyncMsg = '';
          }
        }, 3000);

        if (isManual) {
          this.showToast(this.t('cloud.toast.synced'), 'success');
        }
      } catch (err) {
        console.warn('[CloudSync] Sync from cloud error:', err);
        this.cloudSyncStatus = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'error';
        this.cloudSyncError = err.message || this.t('cloud.unknownError');
        this.loginSyncMsg = this.t('cloud.connectFailed', { error: this.cloudSyncError });
        this.loginSyncMsgType = 'error';
        if (isManual) {
          this.showToast(this.loginSyncMsg, 'error');
        }
      }
    },

    async syncNow() {
      if (this.cloudSyncStatus === 'syncing') return;
      this.persistNow({ skipCloudDebounce: true });

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.cloudSyncStatus = 'offline';
        this.notifyLocalOnlyFailure('لا يوجد اتصال بالإنترنت', true);
        return;
      }

      if (!this.currentUser) {
        await this.checkCloudHealth(true);
        return;
      }

      if (!this.hasValidCloudToken()) {
        this.cloudSyncStatus = 'reauth';
        this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
        this.openCloudReauthModal();
        return;
      }

      // 1. إذا لم يتم السحب من السحابة بعد في هذه الجلسة، اسحب وادمج بأمان أولاً
      if (!this._cloudPulledOnce) {
        await this.syncFromCloud(false);
        if (!this._cloudPulledOnce) {
          this.notifyLocalOnlyFailure(this.cloudSyncError || 'تعذر السحب من السحابة', true);
          return;
        }
      }

      // 2. ادفع أي تعديلات محلية غير متزامنة إلى D1 فوراً
      if (this.pendingSyncCount > 0) {
        const pushRes = await this.syncToCloud({ immediate: true, reason: 'manualSync', notifyOnError: true, allowAutoPull: true });
        if (!pushRes || !pushRes.ok) {
          return;
        }
      }

      // 3. اسحب أحدث نسخة من D1 لتأكيد التطابق الكامل بين الجوال والكمبيوتر
      await this.syncFromCloud(true);
    },
    // ================================================================
    //  Users Management
    // ================================================================
    async initUsers() {
      // 1. محاولة استرجاع المستخدمين أولاً من قاعدة البيانات المحلية IndexedDB
      try {
        const sdb = await this.getDB();
        if (sdb && sdb.getAllUsers) {
          const idbUsers = await sdb.getAllUsers();
          if (Array.isArray(idbUsers) && idbUsers.length > 0) {
            this.users = idbUsers.map(u => {
              const copy = { ...u };
              delete copy.newPassword;
              delete copy.password;
              delete copy.salt;
              return copy;
            });
            try { localStorage.setItem('samx_users', JSON.stringify(this.users)); } catch (e) {}
            return;
          }
        }
      } catch (e) {
        console.warn('[Users] IndexedDB load attempt:', e);
      }

      // 2. Fallback من localStorage
      try {
        const stored = localStorage.getItem('samx_users');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed.forEach(u => {
              if (!u) return;
              delete u.newPassword;
              delete u.password;
              delete u.salt;
              if (!u.permissions) {
                u.permissions = { ...(ROLE_PERMISSIONS[u.role] || DEFAULT_PERMISSIONS) };
              } else if (u.permissions.editPastDays === undefined) {
                u.permissions.editPastDays = (u.role === 'admin' || u.role === 'manager');
              }
            });

            if (window.SAMX_SEED?.data?.users && Array.isArray(window.SAMX_SEED.data.users)) {
              window.SAMX_SEED.data.users.forEach(su => {
                if (su && su.username && !parsed.some(x => (x.username || '').toLowerCase() === su.username.toLowerCase())) {
                  parsed.push({ ...su });
                }
              });
            }

            this.users = parsed;
            try { localStorage.setItem('samx_users', JSON.stringify(this.users)); } catch (e) {}
            return;
          }
        }
      } catch (e) {
        console.warn('[Users] فشل تحميل المستخدمين المخزّنين:', e);
      }

      // أول تشغيل: استخدام Seed Data إن وُجد دون إنشاء حسابات افتراضية مكشوفة
      let initialUsers = [];
      if (window.SAMX_SEED?.data?.users && Array.isArray(window.SAMX_SEED.data.users) && window.SAMX_SEED.data.users.length > 0) {
        initialUsers = JSON.parse(JSON.stringify(window.SAMX_SEED.data.users));
      }
      this.users = initialUsers;
      try { localStorage.setItem('samx_users', JSON.stringify(this.users)); } catch (e) {}
    },
    persistUsers() {
      const sanitizedForStorage = (Array.isArray(this.users) ? this.users : []).map(u => {
        if (!u || typeof u !== 'object') return u;
        const copy = { ...u };
        delete copy.newPassword;
        delete copy.password;
        delete copy.salt;
        return copy;
      });
      try { localStorage.setItem('samx_users', JSON.stringify(sanitizedForStorage)); } catch (e) {}
      this.getDB().then(sdb => {
        if (sdb && sdb.saveUser && Array.isArray(sanitizedForStorage)) {
          const rawUsers = JSON.parse(JSON.stringify(sanitizedForStorage));
          for (const u of rawUsers) {
            if (u && u.id) sdb.saveUser(u);
          }
        }
      }).catch(() => {});
      if (this.currentUser && this.hasValidCloudToken()) {
        this.triggerCloudSyncDebounced();
      }
    },
    async doLogin() {
      this.loginError = '';
      const inputUsername = normalizeDigits((this.loginForm.username || '').trim()).toLowerCase();
      const inputPassword = normalizeDigits(String(this.loginForm.password || '').trim());
      if (!inputUsername || !inputPassword) {
        this.loginError = this.t('login.errEmptyCreds');
        return;
      }
      this.loggingIn = true;
      try {
        await this.initUsers();
        let user = null;
        let loggedInViaCloud = false;
        let shouldFallbackOffline = (typeof navigator !== 'undefined' && !navigator.onLine);

        // 1. عند الاتصال بالإنترنت: المصادقة عبر الخادم أولاً (/api/auth/login)
        if (!shouldFallbackOffline) {
          try {
            const res = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: inputUsername,
                password: inputPassword,
                rememberMe: Boolean(this.rememberMe),
              }),
            });

            if (res.status === 401) {
              this.loginError = this.t('users.errors.invalidCreds', 'بيانات الدخول غير صحيحة');
              this.loggingIn = false;
              return;
            }

            if (res.ok) {
              const authRes = await res.json();
              if (authRes && authRes.success && authRes.token && authRes.user) {
                loggedInViaCloud = true;
                user = stripSensitiveUserObj(authRes.user);
                this.saveCloudToken(authRes.token, authRes.expiresAt, this.rememberMe);
                await saveLocalVerifier(user.username || inputUsername, inputPassword);
                saveOfflineProfile(user);
                // تحديث ربط البصمة إن وُجد لنفس الحساب بالرمز الجديد (قراءة مباشرة من localStorage)
                this.updateBiometricBoundToken(user, this.authToken, this.authTokenExpiresAt);
              } else if (authRes && (authRes.bindingConfigured === false || authRes.status === 'empty_db' || authRes.status === 'unconfigured')) {
                shouldFallbackOffline = true;
              } else {
                this.loginError = (authRes && authRes.error) || this.t('users.errors.invalidCreds', 'بيانات الدخول غير صحيحة');
                this.loggingIn = false;
                return;
              }
            } else {
              shouldFallbackOffline = true;
            }
          } catch (e) {
            console.warn('[doLogin] Cloud auth unreachable — falling back to offline verifier:', e.message);
            shouldFallbackOffline = true;
          }
        }

        // 2. الوضع دون إنترنت / بيئة غير مربوطة بالسحابة: التحقق من محقّق الجهاز المحلي (PBKDF2) ثم المستخدمين المحليين
        if (!loggedInViaCloud && shouldFallbackOffline) {
          this.clearCloudToken();
          let passwordOk = await verifyLocalVerifier(inputUsername, inputPassword);
          if (passwordOk) {
            user = getOfflineProfile(inputUsername)
              || this.users.find(u => normalizeDigits(String(u.username || '').trim()).toLowerCase() === inputUsername)
              || (window.SAMX_SEED?.data?.users || []).find(u => normalizeDigits(String(u.username || '').trim()).toLowerCase() === inputUsername)
              || null;
          }

          if (!user || !passwordOk) {
            const candidate = this.users.find(u => normalizeDigits(String(u.username || '').trim()).toLowerCase() === inputUsername)
              || (window.SAMX_SEED?.data?.users || []).find(u => normalizeDigits(String(u.username || '').trim()).toLowerCase() === inputUsername);
            if (candidate && candidate.passwordHash) {
              passwordOk = await verifyPassword(inputPassword, candidate.passwordHash);
              if (passwordOk) {
                user = candidate;
                await saveLocalVerifier(candidate.username || inputUsername, inputPassword);
                saveOfflineProfile(candidate);
                if (!this.users.some(u => normalizeDigits(String(u.username || '').trim()).toLowerCase() === inputUsername)) {
                  this.users.push(stripSensitiveUserObj(candidate));
                  try { localStorage.setItem('samx_users', JSON.stringify(this.users)); } catch (e) {}
                }
              }
            }
          }

          if (!user || !passwordOk) {
            this.loginError = this.t('users.errors.invalidCreds', 'بيانات الدخول غير صحيحة');
            this.loggingIn = false;
            return;
          }
        }

        if (!user) {
          this.loginError = this.t('users.errors.invalidCreds', 'بيانات الدخول غير صحيحة');
          this.loggingIn = false;
          return;
        }

        // ⭐ v24.0.0: عزل وتجريد بيانات الاعتماد الحساسة من الجلسة النشطة
        this.currentUser = {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          role: user.role,
          branchId: user.branchId || '',
          permissions: { ...(user.permissions || ROLE_PERMISSIONS[user.role] || DEFAULT_PERMISSIONS) }
        };
        delete this.currentUser.passwordHash;
        saveOfflineProfile(this.currentUser);

        const storage = this.rememberMe ? localStorage : sessionStorage;
        try { storage.setItem('samx_session', JSON.stringify(this.currentUser)); } catch (e) {}

        // تأمين حفظ الجلسة في IndexedDB
        this.getDB().then(sdb => {
          if (sdb && sdb.saveSettings) {
            sdb.saveSettings({ ...this.settings, activeSession: this.currentUser }, 'app_session');
          }
        }).catch(() => {});

        this._isLoggingOut = false;
        this._skipAutoBiometricOnce = false;
        if (loggedInViaCloud) {
          this.cloudSyncError = '';
          this.startSyncRetryLoop();
          await this.syncFromCloud(false);
          if (this.pendingSyncCount > 0 && this._cloudPulledOnce) {
            await this.syncToCloud({ immediate: true, reason: 'loginFlush', allowAutoPull: false, notifyOnError: true });
          }
        } else {
          this.cloudSyncStatus = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'reauth';
          this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
        }

        this.loginForm = { username: '', password: '' };
        this.load();
        this.setDefaultSelections();
        this.dashboardTab = 'daily';
        this.currentView = this.getDefaultLandingView();
        nextTick(() => this.refreshCharts());
        this.showToast(this.t('toast.login.welcome', '', { name: user.fullName }), 'success');
        this.logActivity(this.t('log.login'), `${user.fullName} (${user.username})`);
      } catch (e) {
        this.loginError = 'خطأ: ' + (e.message || e);
      }
      this.loggingIn = false;
    },
    setDefaultSelections() {
      if (!this.branches.length) return;
      const allowed = this.allowedBranches;
      if (!allowed.length) return;
      const defaultBranchId = allowed[0].id;
      this.selectedBranchId = defaultBranchId;
      this.monthlyBranchId = defaultBranchId;
      this.yoyBranchId = defaultBranchId;
      this.analyticsBranchId = defaultBranchId;
      this.distBranchId = defaultBranchId;
    },
    async doLogout() {
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.logoutTitle'),
        message: this.t('confirm.logout'),
        tone: 'warning',
        confirmText: this.t('confirmModal.logoutBtn'),
      });
      if (!ok) return;

      // 1. إيقاف المزامنة الخلفية ومؤقت إعادة المحاولة فوراً قبل أي مسح للجلسة
      this._isLoggingOut = true;
      this.stopSyncRetryLoop();
      if (this._biometricAbortController) {
        try { this._biometricAbortController.abort(); } catch (e) {}
      }
      this.showCloudReauthModal = false;

      // 2. تسجيل نشاط الخروج وحفظه محلياً بدون تشغيل مؤقت مزامنة متأخر
      this.logActivity(this.t('log.logout'), this.currentUser?.fullName || '');
      this.persistNow({ skipCloudDebounce: true });

      // 3. محاولة دفع الطابور المعلّق إلى السحابة **قبل** مسح التوكن السحابي
      if (this._syncPushPromise) {
        try { await this._syncPushPromise; } catch (e) {}
      }
      if (
        this.pendingSyncCount > 0 &&
        this.currentUser &&
        this.hasValidCloudToken() &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        try {
          await this.syncToCloud({
            immediate: true,
            reason: 'logoutFlush',
            notifyOnError: false,
            allowAutoPull: true,
          });
        } catch (e) {}
      }

      // 4. بعد اكتمال محاولة الرفع فقط، امسح التوكن والجلسة ونظّف الحالة
      this.alertsDrawerOpen = false;
      this.setAlertsBodyScrollLock(false);
      this.setModalBodyScrollLock(false);
      this.currentUser = null;
      this.clearCloudToken();
      this._cloudPulledOnce = false;
      this.cloudSyncError = '';
      this.cloudSyncStatus = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'idle';
      this._skipAutoBiometricOnce = true;
      try {
        sessionStorage.removeItem('samx_session');
        localStorage.removeItem('samx_session');
      } catch (e) {}
      this.getDB().then(sdb => {
        if (sdb && sdb.saveSettings) {
          sdb.saveSettings({ ...this.settings, activeSession: null }, 'app_session');
        }
      }).catch(() => {});
      this.currentView = 'welcome';
      this._isLoggingOut = false;
    },
    async restoreSession() {
      try {
        const storedToken = this.loadStoredCloudToken();
        try {
          if (!storedToken && localStorage.getItem('samx_remember_me') === '1') {
            this.rememberMe = true;
          }
        } catch (e) {}
        const s = sessionStorage.getItem('samx_session') || localStorage.getItem('samx_session');
        if (s) {
          const parsed = JSON.parse(s);
          if (parsed && parsed.id) {
            delete parsed.passwordHash;
            delete parsed.salt;
            delete parsed.password;
            delete parsed.newPassword;
            let liveUser = null;
            try {
              const sdb = await this.getDB();
              if (sdb && sdb.getUserById) {
                liveUser = await sdb.getUserById(parsed.id);
              }
            } catch (err) {}
            if (!liveUser && Array.isArray(this.users)) {
              liveUser = this.users.find(u => u.id === parsed.id);
            }
            if (!liveUser && parsed.username) {
              liveUser = getOfflineProfile(parsed.username);
            }

            if (liveUser) {
              this.currentUser = {
                id: liveUser.id,
                username: liveUser.username,
                fullName: liveUser.fullName,
                role: liveUser.role,
                branchId: liveUser.branchId || '',
                permissions: { ...(liveUser.permissions || ROLE_PERMISSIONS[liveUser.role] || DEFAULT_PERMISSIONS) }
              };
            } else {
              this.currentUser = parsed;
            }
            delete this.currentUser.passwordHash;

            // إذا لم يُعثر على التوكن في storage، افحص ربط البصمة لنفس الحساب قبل اعتبار الجلسة محلية فقط
            if (!this.hasValidCloudToken() && this.biometricBinding) {
              const curUname = normalizeDigits(String(this.currentUser.username || '')).trim().toLowerCase();
              const bindUname = normalizeDigits(String(this.biometricBinding.username || '')).trim().toLowerCase();
              const matchesUser = (this.currentUser.id && this.biometricBinding.userId === this.currentUser.id)
                || (curUname && bindUname === curUname);
              const boundValid = matchesUser
                && this.biometricBinding.authToken
                && this.biometricBinding.authTokenExpiresAt
                && Number(this.biometricBinding.authTokenExpiresAt) > Date.now();
              if (boundValid) {
                this.saveCloudToken(this.biometricBinding.authToken, this.biometricBinding.authTokenExpiresAt, true);
              }
            }

            if (!this.hasValidCloudToken() && (typeof navigator === 'undefined' || navigator.onLine)) {
              this.cloudSyncStatus = 'reauth';
              this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
            }

            if (!this._dataLoaded) this.load();
            this.setDefaultSelections();
            this.dashboardTab = 'daily';
            this.currentView = this.getDefaultLandingView();
          }
        }
      } catch (e) {}
    },
    async saveUser() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('users.noPermission', 'غير مصرح لك بإدارة المستخدمين ⛔'), 'error');
        return;
      }
      this.userError = '';
      const { fullName, username, password, role, branchId, permissions } = this.userForm;
      const cleanUsername = (username || '').trim();
      const cleanFullName = (fullName || '').trim();
      const cleanPassword = normalizeDigits(String(password || '').trim());
      if (!cleanFullName || !cleanUsername) { this.userError = this.t('users.errors.nameUser'); return; }

      const isOnlineWithToken = this.hasValidCloudToken() && (typeof navigator === 'undefined' || navigator.onLine);
      let targetUserRef = null;

      if (this.editingUser) {
        const u = this.users.find(x => x.id === this.editingUser);
        if (!u) return;
        u.fullName = cleanFullName;
        u.username = cleanUsername;
        u.role = role;
        u.permissions = { ...permissions };
        u.branchId = branchId;
        if (cleanPassword) {
          if (isOnlineWithToken) {
            u.newPassword = cleanPassword;
          } else {
            u.passwordHash = await hashPasswordPBKDF2(cleanPassword);
          }
          if (
            u.id === this.currentUser.id ||
            normalizeDigits(cleanUsername).toLowerCase() === normalizeDigits(String(this.currentUser.username || '')).trim().toLowerCase()
          ) {
            await saveLocalVerifier(cleanUsername, cleanPassword);
          }
        }
        targetUserRef = u;
        this.editingUser = null;
        this.showToast(this.t('users.toast.edited'), 'success');
        this.logActivity(this.t('log.user.edit'), cleanUsername);
      } else {
        if (!cleanPassword || cleanPassword.length < 4) { this.userError = this.t('users.errors.passwordShort'); return; }
        if (this.users.some(u => normalizeDigits((u.username || '').trim()).toLowerCase() === normalizeDigits(cleanUsername).toLowerCase())) {
          this.userError = this.t('users.errors.userExists');
          return;
        }
        const newUserObj = {
          id: this.uid(),
          username: cleanUsername,
          fullName: cleanFullName,
          role,
          branchId,
          permissions: { ...permissions },
        };
        if (isOnlineWithToken) {
          newUserObj.newPassword = cleanPassword;
        } else {
          newUserObj.passwordHash = await hashPasswordPBKDF2(cleanPassword);
        }
        this.users.push(newUserObj);
        targetUserRef = newUserObj;
        this.showToast(this.t('users.toast.added'), 'success');
        this.logActivity(this.t('log.user.add'), `${cleanUsername} (${this.roleLabel(role)})`);
      }

      saveOfflineProfile(targetUserRef);
      this.userForm = {
        fullName: '', username: '', password: '', role: 'manager', branchId: '',
        permissions: { ...DEFAULT_PERMISSIONS },
      };
      this.showUserSheet = false;
      this.vibrate([10, 30, 10]);

      try {
        if (isOnlineWithToken) {
          await this.syncToCloud();
        }
      } finally {
        if (targetUserRef) {
          delete targetUserRef.newPassword;
          delete targetUserRef.password;
          delete targetUserRef.salt;
        }
        this.persistUsers();
      }
    },
    async deleteUser(id) {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('users.noPermission', 'غير مصرح لك بإدارة المستخدمين ⛔'), 'error');
        return;
      }
      const u = this.users.find(x => x.id === id);
      if (!u) return;

      if (this.currentUser && u.id === this.currentUser.id) {
        this.showToast(this.t('users.toast.cannotDeleteSelf'), 'warning');
        return;
      }

      if (u.role === 'admin') {
        const otherAdmins = this.users.filter(x => x.role === 'admin' && x.id !== id);
        if (otherAdmins.length === 0) {
          this.showToast(this.t('users.toast.cannotDeleteLastAdmin'), 'warning');
          return;
        }
      }

      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('users.confirm.delete', '', { name: u.fullName }),
        tone: 'danger',
        confirmText: this.t('confirmModal.deleteBtn'),
      });
      if (!ok) return;

      this.users = this.users.filter(x => x.id !== id);
      this.persistUsers();
      this.getDB().then(sdb => {
        if (sdb && sdb.deleteUser) sdb.deleteUser(id);
      }).catch(() => {});
      this.showToast(this.t('users.toast.deleted'), 'success');
      this.logActivity(this.t('log.user.delete'), u.username);
      await this.syncToCloud();
    },
    editUser(u) {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('users.noPermission', 'غير مصرح لك بإدارة المستخدمين ⛔'), 'error');
        return;
      }
      this.editingUser = u.id;
      this.userForm = {
        fullName: u.fullName,
        username: u.username,
        password: '',
        role: u.role,
        branchId: u.branchId || '',
        permissions: { ...DEFAULT_PERMISSIONS, ...(u.permissions || {}) },
      };
      this.userError = '';
      this.showUserSheet = true;
    },
    cancelUserEdit() {
      this.editingUser = null;
      this.userForm = {
        fullName: '', username: '', password: '', role: 'manager',
        branchId: '', permissions: { ...DEFAULT_PERMISSIONS },
      };
      this.userError = '';
      this.showUserSheet = false;
    },
    // ================================================================
    //  Attendance
    // ================================================================
    attKey(staffId) { return `${this.selectedDate}|${staffId}`; },
    isPresent(staffId) { return this.attendance[this.attKey(staffId)] !== false; },
    toggleAttendance(staffId) {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      if (!this.canManageAttendance) {
        this.showToast(this.t('dayClose.toast.attendanceDenied'), 'warning');
        return;
      }
      const key = this.attKey(staffId);
      const cur = this.attendance[key] !== false;
      const nextPresent = !cur;
      this.attendance[key] = nextPresent;

      // ⭐ v25.4.14: تصفير حقول الجودة/المرتجع عند التبديل وإعادة حساب الإجماليات المستنتجة
      if (this.selectedBranchId) {
        const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
        const dayKey = `${normDate}|${String(this.selectedBranchId).trim()}`;
        const sd = this.daily && this.daily[dayKey] && this.daily[dayKey].staffData && this.daily[dayKey].staffData[staffId];
        if (sd) {
          const hadDerived = Number(sd.atv) > 0;
          if (!nextPresent) {
            sd.atv = 0;
            sd.upt = 0;
            sd.offDayReturn = false;
            if (Number(sd.sales) < 0) sd.sales = 0;
          } else {
            sd.offDayReturn = false;
            if (Number(sd.sales) < 0) sd.sales = 0;
          }
          if (this.daily[dayKey]) {
            this.daily[dayKey].updatedAt = Date.now();
          }
          this.recalcDailyDerivedTotals(dayKey, { forceClearIfEmpty: hadDerived });
          this.markSyncPending(dayKey);
        }
      }

      this.vibrate(15);   // ⭐ v23.10
      this.autoDistributeCurrentDay();
      this.schedulePersist();
      this.triggerCloudSyncDebounced();

      const staffMember = this.staff.find(s => s.id === staffId);
      const sName = staffMember ? staffMember.name : staffId;
      const bName = this.selectedBranch ? this.selectedBranch.name : '';
      this.logActivity('👥 تسجيل حضور', `${sName}: ${nextPresent ? 'حاضر ✅' : 'غائب ❌'} (${bName} • ${this.selectedDate})`, {
        category: 'users', level: 'info', branchName: bName
      });
    },
    markAllPresent() {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      if (!this.canManageAttendance) {
        this.showToast(this.t('dayClose.toast.attendanceDenied'), 'warning');
        return;
      }
      this.branchStaff.forEach(s => { this.attendance[this.attKey(s.id)] = true; });
      this.vibrate([10, 40, 10]);   // ⭐ v23.10 — نمط مميز للحضور الجماعي
      if (this.selectedDate && this.selectedBranchId) {
        this.ensureDailyRecordFromMonthly(this.selectedDate, this.selectedBranchId);
        this.autoDistributeForDate(this.selectedDate, this.selectedBranchId);
      }
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.showToast(this.t('toast.attendance.allPresent'), 'success');
    },
    // ⭐ v24.3.0: قياس ارتفاع رأس التطبيق بانسيابية مع requestAnimationFrame لتجنب Reflow غير الضروري
    syncHeaderHeight() {
      if (this._syncHeaderRaf) cancelAnimationFrame(this._syncHeaderRaf);
      this._syncHeaderRaf = requestAnimationFrame(() => {
        this._syncHeaderRaf = null;
        try {
          const header = document.querySelector('header.app-top-header') || document.querySelector('header');
          if (header) {
            const h = header.getBoundingClientRect().height;
            if (h > 0) {
              document.documentElement.style.setProperty('--app-header-height', Math.round(h) + 'px');
            }
          }
        } catch (e) {}
      });
    },
    // ⭐ v23.10: Pull-to-Refresh
    setupPullToRefresh() {
      const app = document.getElementById('app');
      if (!app) return;
      if (!('ontouchstart' in window)) return;

      // touchstart (passive)
      app.addEventListener('touchstart', (e) => {
        if (!this.currentUser) return;
        if (this.showImagePreview || this.showShareModal || this.showSettings || this.showHelpCenter || this.showAppAlertModal || this.alertsDrawerOpen) return;
        if (this.ptr.refreshing) return;
        if (window.scrollY > 0) return;

        const tgt = e.target;
        if (tgt.closest && tgt.closest('.swipe-wrap')) return;
        if (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT') return;

        this.ptr.startY = e.touches[0].clientY;
        this.ptr.pullDistance = 0;
        this.ptr.active = true;
      }, { passive: true });

      // touchmove (non-passive for preventDefault)
      app.addEventListener('touchmove', (e) => {
        if (this.showImagePreview || this.showShareModal || this.showSettings || this.showHelpCenter || this.showAppAlertModal) {
          this.ptr.active = false;
          this.ptr.visible = false;
          this.ptr.pullDistance = 0;
          return;
        }
        if (!this.ptr.active) return;
        if (this.ptr.refreshing) return;
        if (window.scrollY > 0) {
          this.ptr.active = false;
          this.ptr.visible = false;
          this.ptr.pullDistance = 0;
          return;
        }

        const dy = e.touches[0].clientY - this.ptr.startY;

        if (dy < -5) {
          this.ptr.active = false;
          this.ptr.visible = false;
          this.ptr.pullDistance = 0;
          return;
        }
        if (dy < 5) return;

        const distance = Math.min(dy * 0.55, 100);
        this.ptr.pullDistance = distance;
        this.ptr.visible = true;
        this.ptr.text = distance >= 60 ? 'أفلت للتحديث' : 'اسحب للتحديث';

        if (e.cancelable) e.preventDefault();
      }, { passive: false });

      // touchend (passive)
      app.addEventListener('touchend', () => {
        if (!this.ptr.active) return;
        this.ptr.active = false;

        if (this.ptr.pullDistance >= 60 && !this.ptr.refreshing) {
          this.ptrRefresh();
        } else {
          this.ptr.visible = false;
          this.ptr.pullDistance = 0;
        }
      }, { passive: true });

      // touchcancel (passive)
      app.addEventListener('touchcancel', () => {
        this.ptr.active = false;
        this.ptr.visible = false;
        this.ptr.pullDistance = 0;
      }, { passive: true });
    },

    ptrRefresh() {
      this.ptr.refreshing = true;
      this.ptr.visible = true;
      this.ptr.text = 'جارٍ التحديث...';
      this.vibrate(20);

      setTimeout(() => {
        try {
          // 1) حدّث الرسوم البيانية
          this.refreshCharts();

          // 2) افحص التنبيهات الذكية
          if (typeof this.checkSmartNotifications === 'function') {
            try { this.checkSmartNotifications(); } catch(e) {}
          }

          // 3) حدّث الوقت
          this.updateLiveTime();

          this.showToast('✅ تم التحديث', 'success');
        } catch (e) {
          console.error('[PTR] Refresh failed:', e);
        }

        setTimeout(() => {
          this.ptr.refreshing = false;
          this.ptr.visible = false;
          this.ptr.pullDistance = 0;
        }, 300);
      }, 600);
    },

    async clearAllSales() {
      if (this.isDayClosed) {
        this.showToast(this.t('dayClose.toast.locked'), 'warning');
        return;
      }
      if (this.isPastDateLocked) {
        this.showToast(this.t('toast.dateLocked', 'هذا التاريخ مقفل ولا يمكن تعديله 🔒'), 'warning');
        return;
      }
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.clearSalesTitle'),
        message: this.t('confirm.clearAllSales'),
        tone: 'danger',
        confirmText: this.t('confirmModal.clearSalesBtn'),
      });
      if (!ok) return;
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : normalizeDateStr(this.selectedDate)) || this.selectedDate;
      const d = (this.selectedBranchId && normDate) ? this.normalizeDayRecord(`${normDate}|${this.selectedBranchId}`) : this.dayData;
      if (d && d.staffData) {
        Object.values(d.staffData).forEach(sd => {
          sd.sales = 0;
          sd.atv = 0;
          sd.upt = 0;
          sd.offDayReturn = false;
        });
      }
      if (d) {
        d.manualExtra = 0;
        d.externalReturn = 0;
        d.externalReturnNote = '';
        d.invoices = 0;
        d.pieces = 0;
        d.updatedAt = Date.now();
        this.showExternalReturnRow = false;
        this.markSyncPending(`${normDate}|${String(this.selectedBranchId).trim()}`);
      }
      this.logActivity('⚠️ مسح جميع المبيعات', `${this.selectedBranch?.name || ''} • تاريخ: ${this.selectedDate}`);
      this.showToast(this.t('toast.sales.reset'), 'success');
      this.schedulePersist();
    },
    // ================================================================
    //  ⭐ v23.21: حوكمة إغلاق وترحيل اليوميات (Daily Shift Closure)
    // ================================================================
    //  ⭐ v25.3.2 / v25.4.7: الإغلاق المباشر والنهائي مع انتظار الرفع السحابي الفوري
    // ================================================================
    async forceCloseCurrentDay(event) {
      if (event && typeof event.stopPropagation === 'function') {
        event.stopPropagation();
      }
      if (this._isTogglingDayLock) return;
      this._isTogglingDayLock = true;

      try {
        const branchId = this.selectedBranchId || (this.allowedBranches && this.allowedBranches[0]?.id) || '';
        const date = this.selectedDate || this.todayStr || localDateStr();
        const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(date) : (typeof normalizeDateStr === 'function' ? normalizeDateStr(date) : date)) || date;
        const branchName = this.selectedBranch?.name || branchId;

        if (!branchId) {
          this.showToast(this.t('dayClose.toast.selectBranch'), 'warning');
          return;
        }

        const bIdStr = String(branchId).trim();
        const primaryKey = `${normDate}|${bIdStr}`;
        const matchesDayBranch = (k) => {
          const parsed = parseDailyKey(k);
          return !!parsed && parsed.normDate === normDate && parsed.branchId === bIdStr;
        };

        // قراءة حالة الإغلاق الحالية بدقة مرة واحدة فقط قبل أي قرار
        const currentlyClosed = !!this.isDayClosed;

        // ─── الحالة 1: اليومية مغلقة حالياً — طلب إعادة الفتح ───
        if (currentlyClosed) {
          if (!this.currentUser || this.currentUser.role !== 'admin') {
            this.showToast(this.t('dayClose.toast.reopenAdminOnly'), 'error');
            return;
          }

          const confirmReopen = await this.openConfirmModal({
            title: this.t('confirmModal.reopenDayTitle'),
            message: this.t('dayClose.confirmReopen', { branch: branchName, date: normDate }),
            tone: 'warning',
            confirmText: this.t('confirmModal.reopenDayBtn'),
          });
          if (!confirmReopen) return;

          const updatedClosedDays = Object.assign({}, this.closedDays || {});
          Object.keys(updatedClosedDays).forEach(k => {
            if (matchesDayBranch(k)) delete updatedClosedDays[k];
          });
          this.closedDays = updatedClosedDays;

          const reopenNow = Date.now();
          const reopenedBy = this.currentUser ? this.currentUser.fullName : 'المدير العام';
          if (!this.daily) this.daily = {};
          const updatedDaily = Object.assign({}, this.daily);
          let consolidated = updatedDaily[primaryKey] || null;
          Object.keys(updatedDaily).forEach(k => {
            if (matchesDayBranch(k)) {
              consolidated = consolidated ? _mergeTwoDailyRecords(consolidated, updatedDaily[k]) : updatedDaily[k];
              if (k !== primaryKey) delete updatedDaily[k];
            }
          });
          const baseReopenRec = consolidated || {
            baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0,
            staffData: {}, invoices: 0, pieces: 0,
          };
          updatedDaily[primaryKey] = Object.assign({}, baseReopenRec, {
            isClosed: false,
            reopenedAt: reopenNow,
            updatedAt: reopenNow,
            reopenedBy,
          });
          this.daily = updatedDaily;

          try {
            localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {}));
          } catch (_) {}

          this.markSyncPending(primaryKey);
          this.logActivity('🔓 إعادة فتح يومية', `${branchName} (${normDate})`);
          this.persistNow({ skipCloudDebounce: true });
          if (typeof this.$forceUpdate === 'function') this.$forceUpdate();
          if (typeof this.vibrate === 'function') this.vibrate(25);
          this.showReopenDayModal = false;

          this.getDB().then(sdb => {
            if (sdb && sdb.reopenDayRecord) {
              sdb.reopenDayRecord(normDate, bIdStr, '', { reopenedAt: reopenNow, reopenedBy, updatedAt: reopenNow });
            }
          }).catch(() => {});

          const syncRes = await this.syncToCloud({
            immediate: true,
            reason: 'reopenDay',
            keys: [primaryKey],
            notifyOnError: true,
            allowAutoPull: true,
          });
          if (syncRes && syncRes.ok) {
            this.showToast(`${this.t('dayClose.toast.reopened')} ☁️`, 'info');
          }
          return;
        }

        // ─── الحالة 2: اليومية مفتوحة — الاعتماد والإغلاق الفوري ───
        const currentSalesStr = this.formatSAR ? this.formatSAR(this.branchSales) : this.branchSales;
        const confirmClose = await this.openConfirmModal({
          title: this.t('confirmModal.closeDayTitle'),
          message: this.t('dayClose.confirmClose', { branch: branchName, date: normDate, sales: currentSalesStr }),
          tone: 'info',
          confirmText: this.t('confirmModal.closeDayBtn'),
        });
        if (!confirmClose) return;

        const closeNow = Date.now();
        const closedMeta = {
          closedAt: closeNow,
          closedBy: this.currentUser ? this.currentUser.fullName : 'المدير',
          closedRole: this.currentUser ? this.currentUser.role : 'admin',
          closedSales: Number(this.branchSales) || 0,
          closedInvoices: Number(this.branchInvoices) || 0,
          closeNote: (this.closeDayNote || 'اعتماد وإغلاق رسمي').trim(),
        };

        const updatedClosedDays = Object.assign({}, this.closedDays || {});
        Object.keys(updatedClosedDays).forEach(k => {
          if (k !== primaryKey && matchesDayBranch(k)) delete updatedClosedDays[k];
        });
        updatedClosedDays[primaryKey] = Object.assign({}, closedMeta);
        this.closedDays = updatedClosedDays;

        if (!this.daily) this.daily = {};
        const updatedDaily = Object.assign({}, this.daily);
        let baseRec = updatedDaily[primaryKey] || null;
        Object.keys(updatedDaily).forEach(k => {
          if (matchesDayBranch(k)) {
            baseRec = baseRec ? _mergeTwoDailyRecords(baseRec, updatedDaily[k]) : updatedDaily[k];
            if (k !== primaryKey) delete updatedDaily[k];
          }
        });
        updatedDaily[primaryKey] = baseRec || {
          baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0,
          staffData: {}, invoices: 0, pieces: 0,
        };
        this.daily = updatedDaily;

        const rec = (typeof this.normalizeDayRecord === 'function') ? this.normalizeDayRecord(primaryKey) : this.daily[primaryKey];
        rec.isClosed = true;
        rec.closedAt = closeNow;
        rec.updatedAt = closeNow;
        rec.closedBy = closedMeta.closedBy;
        rec.closedRole = closedMeta.closedRole;
        rec.closedSales = closedMeta.closedSales;
        rec.closedInvoices = closedMeta.closedInvoices;
        rec.closeNote = closedMeta.closeNote;
        // التأكد من حفظ المبيعات والفواتير والقطع الحالية للسجل التاريخي المحدد
        if (Number(rec.invoices) === 0 && Number(this.branchInvoices) > 0) rec.invoices = Number(this.branchInvoices);
        if (Number(rec.pieces) === 0 && Number(this.branchPieces) > 0) rec.pieces = Number(this.branchPieces);
        this.daily = Object.assign({}, this.daily, { [primaryKey]: Object.assign({}, rec) });

        try {
          localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays));
        } catch (_) {}

        this.markSyncPending(primaryKey);
        this.logActivity('🔒 إغلاق يومية', `${branchName} - تاريخ: ${normDate} • المبيعات: ${currentSalesStr}`);
        this.persistNow({ skipCloudDebounce: true });
        if (typeof this.$forceUpdate === 'function') this.$forceUpdate();
        if (typeof this.vibrate === 'function') this.vibrate([20, 50, 20]);

        await this.getDB().then(sdb => {
          if (sdb && sdb.closeDayRecord) {
            return sdb.closeDayRecord(normDate, bIdStr, {
              closedAt: closeNow,
              updatedAt: closeNow,
              closedBy: rec.closedBy,
              closedRole: rec.closedRole,
              closeNote: rec.closeNote,
              closedSales: rec.closedSales,
              closedInvoices: rec.closedInvoices,
            });
          }
        }).catch(() => {});

        const syncRes = await this.syncToCloud({
          immediate: true,
          reason: 'closeDay',
          keys: [primaryKey],
          notifyOnError: true,
          allowAutoPull: true,
        });
        if (syncRes && syncRes.ok) {
          this.showToast(`${this.t('dayClose.toast.closedSuccess')} (تم الرفع للسحابة ☁️)`, 'success');
        }
        return;
      } catch (err) {
        console.error('[forceCloseCurrentDay error]', err);
        this.showToast(`حدث خطأ أثناء إغلاق اليومية: ${err.message || err}`, 'error');
      } finally {
        setTimeout(() => { this._isTogglingDayLock = false; }, 350);
      }
    },
    openReopenModal() {
      if (!this.canReopenDay) {
        this.showToast(this.t('dayClose.toast.reopenAdminOnly'), 'error');
        return;
      }
      this.reopenDayReason = '';
      this.reopenDayError = '';
      this.showReopenDayModal = true;
    },
    async confirmReopenDay() {
      if (!this.canReopenDay) {
        this.showToast(this.t('dayClose.toast.reopenAdminOnly'), 'error');
        return;
      }
      if (!this.reopenDayReason || !this.reopenDayReason.trim()) {
        this.reopenDayError = this.t('dayClose.modal.reasonRequired');
        return;
      }
      if (!this.selectedDate || !this.selectedBranchId) return;
      const bId = String(this.selectedBranchId).trim();
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(this.selectedDate) : (typeof normalizeDateStr === 'function' ? normalizeDateStr(this.selectedDate) : this.selectedDate)) || this.selectedDate;
      const key = `${normDate}|${bId}`;
      const matchesDayBranch = (k) => {
        const parsed = parseDailyKey(k);
        return !!parsed && parsed.normDate === normDate && parsed.branchId === bId;
      };

      const updatedDaily = Object.assign({}, this.daily || {});
      let consolidated = updatedDaily[key] || null;
      Object.keys(updatedDaily).forEach(k => {
        if (matchesDayBranch(k)) {
          consolidated = consolidated ? _mergeTwoDailyRecords(consolidated, updatedDaily[k]) : updatedDaily[k];
          if (k !== key) delete updatedDaily[k];
        }
      });
      if (consolidated) updatedDaily[key] = consolidated;
      this.daily = updatedDaily;

      const rec = this.normalizeDayRecord(key);
      if (!rec) return;

      const reopenNow = Date.now();
      const reopenedBy = this.currentUser ? this.currentUser.fullName : this.t('dayClose.defaultAdmin');
      const reasonText = this.reopenDayReason.trim();
      rec.isClosed = false;
      rec.reopenedAt = reopenNow;
      rec.updatedAt = reopenNow;
      rec.reopenedBy = reopenedBy;
      rec.reopenReason = reasonText;

      const updatedClosedDays = Object.assign({}, this.closedDays || {});
      Object.keys(updatedClosedDays).forEach(ck => {
        if (matchesDayBranch(ck)) delete updatedClosedDays[ck];
      });
      this.closedDays = updatedClosedDays;
      try {
        localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {}));
      } catch (_) {}

      this.daily = Object.assign({}, this.daily, { [key]: Object.assign({}, rec) });

      this.markSyncPending(key);
      this.logActivity('🔓 إعادة فتح يومية', `${this.selectedBranch?.name || ''} (${normDate}) • السبب: ${reasonText}`);
      this.persistNow({ skipCloudDebounce: true });
      this.vibrate(25);
      this.showReopenDayModal = false;

      await this.getDB().then(sdb => {
        if (sdb && sdb.reopenDayRecord) {
          return sdb.reopenDayRecord(normDate, bId, reasonText, { reopenedAt: reopenNow, reopenedBy, updatedAt: reopenNow });
        }
      }).catch(() => {});

      const syncRes = await this.syncToCloud({
        immediate: true,
        reason: 'reopenDay',
        keys: [key],
        notifyOnError: true,
        allowAutoPull: true,
      });
      if (syncRes && syncRes.ok) {
        this.showToast(`${this.t('dayClose.toast.reopenedEdit')} ☁️`, 'info');
      }
    },

    // ================================================================
    //  Helpers
    // ================================================================
        uid() {
      return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    },

    // ================================================================
    //  ⭐ v23.27: دوال التطبيع والبحث في سجلات الأيام (Normalization & Day Records)
    // ================================================================
    normalizeDateStr(val) {
      return normalizeDateStr(val);
    },
    extractYearMonth(val) {
      return extractYearMonth(val);
    },
    parseDailyKey(key) {
      return parseDailyKey(key);
    },

    calcDayRecordSales(rec) {
      if (!rec || typeof rec !== 'object') return 0;
      let staffSales = 0;
      if (rec.staffData && typeof rec.staffData === 'object') {
        for (const s of Object.values(rec.staffData)) {
          staffSales += Number(s?.sales) || 0;
        }
      }
      let total = staffSales + (Number(rec.manualExtra) || 0);
      if (total === 0 && Number(rec.sales) > 0) total = Number(rec.sales);
      const extRet = Number(rec.externalReturn) || 0;
      if (extRet < 0) total += extRet;
      return total;
    },

    isDateBranchClosed(date, branchId) {
      if (!date || !branchId) return false;
      const bId = String(branchId).trim();
      const rawDate = String(date).trim();
      const normDate = (typeof this.normalizeDateStr === 'function' ? this.normalizeDateStr(rawDate) : normalizeDateStr(rawDate)) || rawDate;
      const canonical = `${normDate}|${bId}`;
      if (this.closedDays) {
        if (this.closedDays[canonical]) return true;
        for (const ck of Object.keys(this.closedDays)) {
          const parsed = parseDailyKey(ck);
          if (parsed && parsed.normDate === normDate && parsed.branchId === bId) {
            return true;
          }
        }
      }
      if (this.daily) {
        const rec = this.daily[canonical] ||
                    (typeof this.getDayRecord === 'function' ? this.getDayRecord(normDate, bId, false) : null);
        if (rec && rec.isClosed === true) return true;
      }
      return false;
    },

    getDayRecord(date, branchId, autoCreate = false) {
      if (!date || !branchId) return null;
      const normDate = normalizeDateStr(date) || String(date).trim();
      const bId = String(branchId).trim();
      const primaryKey = `${normDate}|${bId}`;

      // 1. فحص السجل المباشر بالمفتاح القياسي المُوحّد
      if (this.daily && this.daily[primaryKey]) {
        return this.daily[primaryKey];
      }

      // 2. فحص السجلات القديمة عبر parseDailyKey وتوحيدها تحت المفتاح القياسي فقط دون ترك نسخ مكررة
      if (this.daily) {
        let matched = null;
        const dupKeys = [];
        for (const k of Object.keys(this.daily)) {
          const parsed = parseDailyKey(k);
          if (parsed && parsed.normDate === normDate && parsed.branchId === bId) {
            matched = matched ? _mergeTwoDailyRecords(matched, this.daily[k]) : this.daily[k];
            if (k !== primaryKey) dupKeys.push(k);
          }
        }
        if (matched) {
          this.daily[primaryKey] = matched;
          dupKeys.forEach(dk => { delete this.daily[dk]; });
          return this.daily[primaryKey];
        }
      }

      // 3. فحص التارجت الشهري إذا كان موجوداً
      const monthlyRec = this.ensureDailyRecordFromMonthly(normDate, bId);
      if (monthlyRec && (Number(monthlyRec.baseTarget) > 0 || Number(monthlyRec.heroesTarget) > 0 || Number(monthlyRec.championsTarget) > 0)) {
        return monthlyRec;
      }

      // 4. إذا طُلب الإنشاء التلقائي
      if (autoCreate) {
        return this.normalizeDayRecord(primaryKey);
      }

      return null;
    },

    normalizeDayRecord(key) {
      if (!key) return null;
      if (!this.daily[key]) {
        this.daily[key] = {
          baseTarget: 0, heroesTarget: 0, championsTarget: 0, manualExtra: 0,
          externalReturn: 0, externalReturnNote: '',
          staffData: {}, invoices: 0, pieces: 0,
        };
        return this.daily[key];
      }
      const rec = this.daily[key];
      if (!rec.staffData || typeof rec.staffData !== 'object') rec.staffData = {};
      if (typeof rec.baseTarget      !== 'number') rec.baseTarget      = Number(rec.baseTarget)      || 0;
      if (typeof rec.heroesTarget    !== 'number') rec.heroesTarget    = Number(rec.heroesTarget)    || 0;
      if (typeof rec.championsTarget !== 'number') rec.championsTarget = Number(rec.championsTarget) || 0;
      if (typeof rec.manualExtra     !== 'number') rec.manualExtra     = Number(rec.manualExtra)     || 0;
      const extRetNum = Number(rec.externalReturn) || 0;
      rec.externalReturn = extRetNum < 0 ? extRetNum : 0;
      if (typeof rec.externalReturnNote !== 'string') rec.externalReturnNote = '';
      if (typeof rec.invoices        !== 'number') rec.invoices        = Number(rec.invoices)        || 0;
      if (typeof rec.pieces          !== 'number') rec.pieces          = Number(rec.pieces)          || 0;
      if (typeof rec.isClosed        !== 'boolean') rec.isClosed       = !!rec.isClosed;
      return rec;
    },

    ensureStaffRecord(key, staffId) {
      const rec = this.normalizeDayRecord(key);
      if (!rec || !staffId) return null;
      if (!rec.staffData[staffId]) {
        rec.staffData[staffId] = { target: 0, heroesTarget: 0, championsTarget: 0, sales: 0, atv: 0, upt: 0, offDayReturn: false };
      }
      const sd = rec.staffData[staffId];
      if (typeof sd.target          !== 'number') sd.target          = Number(sd.target)          || 0;
      if (typeof sd.heroesTarget    !== 'number') sd.heroesTarget    = Number(sd.heroesTarget)    || 0;
      if (typeof sd.championsTarget !== 'number') sd.championsTarget = Number(sd.championsTarget) || 0;
      if (typeof sd.sales           !== 'number') sd.sales           = Number(sd.sales)           || 0;
      if (typeof sd.atv             !== 'number') sd.atv             = Math.max(0, Number(sd.atv) || 0);
      if (typeof sd.upt             !== 'number') sd.upt             = Math.max(0, Number(sd.upt) || 0);
      if (typeof sd.offDayReturn    !== 'boolean') sd.offDayReturn   = Boolean(sd.offDayReturn || sd.sales < 0);
      return sd;
    },

    // ⭐ v25.3.11: تطبيع وتوحيد كل سجلات الأيام والأيام المغلقة ودمج المكررات على المفتاح القياسي (YYYY-MM-DD|branchId)
    normalizeAllDailyRecords() {
      if (!this.daily || typeof this.daily !== 'object') {
        this.daily = {};
      } else {
        const migrated = {};
        Object.keys(this.daily).forEach(key => {
          const rec = this.daily[key];
          if (!rec || typeof rec !== 'object') return;
          const parsed = parseDailyKey(key);
          const targetKey = parsed ? parsed.canonicalKey : key;
          migrated[targetKey] = migrated[targetKey] ? _mergeTwoDailyRecords(migrated[targetKey], rec) : rec;
        });
        this.daily = migrated;
        Object.keys(this.daily).forEach(key => {
          this.normalizeDayRecord(key);
        });
      }

      if (this.closedDays && typeof this.closedDays === 'object') {
        const cleanedClosed = {};
        let closedChanged = false;
        Object.entries(this.closedDays).forEach(([ck, meta]) => {
          if (!meta || typeof meta !== 'object') {
            closedChanged = true;
            return;
          }
          const parsed = parseDailyKey(ck);
          const targetKey = parsed ? parsed.canonicalKey : ck;
          if (targetKey !== ck) closedChanged = true;

          const dRec = this.daily && this.daily[targetKey];
          const closedAt = Number(meta.closedAt) || 0;
          if (dRec && dRec.isClosed === false) {
            const reopenedAt = Number(dRec.reopenedAt) || 0;
            const recClosedAt = Number(dRec.closedAt) || 0;
            if (reopenedAt > Math.max(closedAt, recClosedAt)) {
              closedChanged = true;
              return;
            }
          }

          const prev = cleanedClosed[targetKey];
          if (!prev) {
            cleanedClosed[targetKey] = meta;
          } else {
            closedChanged = true;
            if (closedAt >= (Number(prev.closedAt) || 0)) {
              cleanedClosed[targetKey] = meta;
            }
          }
        });
        this.closedDays = cleanedClosed;
        if (closedChanged) {
          try { localStorage.setItem('samx_closed_days', JSON.stringify(this.closedDays || {})); } catch (_) {}
        }
      }
    },
    // ================================================================
    //  ⭐ v18: ترحيل البيانات من shiaka_ → samx_
    //  ⭐ v23: تصحيح اسم المفتاح القديم (كان shaka_ بالخطأ)
    // ================================================================
    migrateFromShaka() {
      const migrationFlag = 'samx_migration_done_v23';
      if (localStorage.getItem(migrationFlag) === 'true') return;

      // ⭐ v23: المفتاح الصحيح هو shiaka_ (وليس shaka_)
      const oldBranches = localStorage.getItem('shiaka_branches') || localStorage.getItem('shaka_branches');
      const oldStaff = localStorage.getItem('shiaka_staff') || localStorage.getItem('shaka_staff');

      if (!oldBranches && !oldStaff) {
        localStorage.setItem(migrationFlag, 'true');
        return;
      }

      try {
        const keys = [
          'branches', 'staff', 'daily', 'monthlyTargets',
          'monthlyHeroesTargets', 'monthlyChampionsTargets', 'yoyManualTotals', 'yoyNotes', 'attendance', 'users',
          'notifications', 'activity_log', 'auto_backups',
          'staff_photos', 'settings_v14', 'theme',
          'last_morning_alert', 'session'
        ];

        let migratedCount = 0;
        keys.forEach(key => {
          const newKey = `samx_${key}`;
          const oldKey1 = `shiaka_${key}`;  // ⭐ الصحيح
          const oldKey2 = `shaka_${key}`;   // احتياطي
          const value = localStorage.getItem(oldKey1) || localStorage.getItem(oldKey2);
          if (value !== null && localStorage.getItem(newKey) === null) {
            localStorage.setItem(newKey, value);
            migratedCount++;
          }
        });

        localStorage.setItem(migrationFlag, 'true');
        console.log(`[Migration] ✅ تم ترحيل ${migratedCount} مفتاح من shiaka_ إلى samx_`);

        setTimeout(() => {
          if (migratedCount > 0) {
            this.showToast(this.t('toast.migration.success', '', { count: migratedCount }), 'success');
          }
        }, 2000);
      } catch (e) {
        console.error('[Migration] Failed:', e);
        localStorage.setItem(migrationFlag, 'true');
      }
    },

    formatNum(n) {
      n = Math.round(Number(n) || 0);
      return n.toLocaleString('en-US', { maximumFractionDigits: 0, minimumFractionDigits: 0 });
    },
    // ⭐ v23.13: تنسيق العملة — الرمز الرسمي الجديد U+20C1 بخط مدعوم بالكامل أو النص الصريح ر.س
    formatSAR(amount) {
      const sym = this.currencySymbol || '\u20C1';
      return this.formatNum(amount) + '\u00A0' + sym;
    },
    summarySmartMessage() {
      const d = this.dayData;
      const sales = this.branchSales;
      const t = Number(d.baseTarget) || 0;
      if (t === 0) return this.t('summary.msg.noTarget');
      if (sales === 0) return this.t('summary.msg.noSales');
      const pct = (sales / t) * 100;
      if (pct >= 100) {
        const extra = sales - t;
        const extraPct = pct - 100;
        return this.t('summary.msg.exceeded', '', {
          extra: this.formatNum(extra),
          pct: extraPct.toFixed(1),
        });
      }
      if (pct >= 70) {
        const remaining = t - sales;
        return this.t('summary.msg.close', '', {
          remaining: this.formatNum(remaining),
        });
      }
      const remaining = t - sales;
      return this.t('summary.msg.low', '', {
        remaining: this.formatNum(remaining),
      });
    },

    // ⭐ v23.4-FIX: اسم الفرع من الـ id (كانت مفقودة)
    branchName(id) {
      if (!id) return '—';
      const b = this.branches.find(x => x.id === id);
      return b ? b.name : '—';
    },

    // ⭐ v23.4-FIX: عدد موظفي الفرع (كانت مفقودة)
    staffCount(branchId) {
      if (!branchId) return 0;
      return this.staff.filter(s => s.branchId === branchId).length;
    },

    // ⭐ v23.4-FIX: زر تبديل الثيم السريع (كانت مفقودة)
    toggleTheme() {
      const newMode = this.darkMode ? 'light' : 'dark';
      this.settings.themeMode = newMode;
      this.applyThemeMode();
      this.saveSettingsToStorage();
      this.showToast(this.t(newMode === 'dark' ? 'toast.theme.dark' : 'toast.theme.light'), 'success');
    },
    // ================================================================
    //  Branches
    // ================================================================
    saveBranch() {
      if (!this.canManageBranches) {
        this.showToast(this.t('branches.noPermission', 'غير مصرح لك بإدارة الفروع ⛔'), 'error');
        return;
      }
      this.branchError = '';
      const { name, code } = this.branchForm;
      if (!name || !code) { this.branchError = this.t('branches.errors.nameCode'); return; }
      if (this.editingBranch) {
        const b = this.branches.find(x => x.id === this.editingBranch);
        if (b) { b.name = name; b.code = code; }
        this.editingBranch = null;
        this.showToast(this.t('branches.toast.edited'), 'success');
        this.logActivity(this.t('log.branch.edit'), `${name} (${code})`);
      } else {
        if (this.branches.some(b => b.code === code)) { this.branchError = this.t('branches.errors.codeUsed'); return; }
        this.branches.push({ id: this.uid(), name, code });
        this.showToast(this.t('branches.toast.added'), 'success');
        this.logActivity(this.t('log.branch.add'), `${name} (${code})`);
      }
      this.vibrate([10, 30, 10]);
      this.branchForm = { name: '', code: '' };
      this.showBranchSheet = false;
    },
    editBranch(b) {
      this.editingBranch = b.id;
      this.branchForm = { name: b.name, code: b.code };
      this.branchError = '';
      this.showBranchSheet = true;
    },
    cancelBranchEdit() {
      this.editingBranch = null;
      this.branchForm = { name: '', code: '' };
      this.branchError = '';
      this.showBranchSheet = false;
    },
    async deleteBranch(id) {
      if (!this.currentUser || (!this.canManageBranches && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('branches.noPermission', 'غير مصرح لك بإدارة وحذف الفروع ⛔'), 'error');
        return;
      }
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('branches.confirm.delete'),
        tone: 'danger',
        confirmText: this.t('confirmModal.deleteBtn'),
      });
      if (!ok) return;
      const b = this.branches.find(x => x.id === id);
      this.branches = this.branches.filter(b => b.id !== id);
      this.staff = this.staff.filter(s => s.branchId !== id);
      if (this.selectedBranchId === id) this.selectedBranchId = '';
      this.persist();
      this.getDB().then(sdb => {
        if (sdb && sdb.deleteBranch) sdb.deleteBranch(id);
      }).catch(() => {});
      this.showToast(this.t('branches.toast.deleted'), 'success');
      this.logActivity(this.t('log.branch.delete'), b ? b.name : '');
    },
    // ================================================================
    //  Staff
    // ================================================================
    saveStaff() {
      if (!this.currentUser || (!this.canManageStaff && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('staffView.noPermission', 'غير مصرح لك بإدارة الموظفين ⛔'), 'error');
        return;
      }
      this.staffError = '';
      const { name, code, branchId, jobTitle } = this.staffForm;
      if (!name || !code || !branchId) { this.staffError = this.t('staffView.errors.incomplete'); return; }
      if (this.editingStaff) {
        const s = this.staff.find(x => x.id === this.editingStaff);
        if (s) { s.name = name; s.code = code; s.branchId = branchId; s.jobTitle = jobTitle; }
        this.editingStaff = null;
        this.showToast(this.t('staffView.toast.edited'), 'success');
        this.logActivity(this.t('log.staff.edit'), name);
      } else {
        this.staff.push({ id: this.uid(), name, code, branchId, jobTitle });
        this.showToast(this.t('staffView.toast.added'), 'success');
        this.logActivity(this.t('log.staff.add'), `${name} → ${this.branchName(branchId)}`);
      }
      this.vibrate([10, 30, 10]);
      this.staffForm = { name: '', code: '', branchId: '', jobTitle: '' };
      this.showStaffSheet = false;
    },
    editStaff(s) {
      this.editingStaff = s.id;
      this.staffForm = { name: s.name, code: s.code, branchId: s.branchId, jobTitle: s.jobTitle || '' };
      this.staffError = '';
      this.showStaffSheet = true;
    },
    cancelStaffEdit() {
      this.editingStaff = null;
      this.staffForm = { name: '', code: '', branchId: '', jobTitle: '' };
      this.staffError = '';
      this.showStaffSheet = false;
    },
    async deleteStaff(id) {
      if (!this.currentUser || (!this.canManageStaff && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('staffView.noPermission', 'غير مصرح لك بإدارة وحذف الموظفين ⛔'), 'error');
        return;
      }
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('staffView.confirm.delete'),
        tone: 'danger',
        confirmText: this.t('confirmModal.deleteBtn'),
      });
      if (!ok) return;
      const s = this.staff.find(x => x.id === id);
      this.staff = this.staff.filter(s => s.id !== id);
      this.persist();
      this.getDB().then(sdb => {
        if (sdb && sdb.deleteStaffMember) sdb.deleteStaffMember(id);
      }).catch(() => {});
      this.showToast(this.t('staffView.toast.deleted'), 'success');
      this.logActivity(this.t('log.staff.delete'), s ? s.name : '');
    },
    // ================================================================
    //  Manual Distribution
    // ================================================================
    openDrawer() {
      if (this.monthlyBranchId) { this.distMonth = this.monthlyMonth; this.distBranchId = this.monthlyBranchId; }
      else if (this.allowedBranches.length) this.distBranchId = this.allowedBranches[0].id;
      this.drawerOpen = true;
    },
    monthlyTargetFor(month, branchId, type) {
      if (!month || !branchId) return 0;
      const key = `${month}|${branchId}`;
      const store = type === 'champions'
        ? (this.monthlyChampionsTargets || {})
        : type === 'heroes'
          ? (this.monthlyHeroesTargets || {})
          : (this.monthlyTargets || {});
      return Number(store[key]) || 0;
    },
    initDistDays() {
      if (!this.distMonth || !this.distBranchId) { this.distDays = []; return; }
      const [y, m] = this.distMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const dayKeys = ['days.sun','days.mon','days.tue','days.wed','days.thu','days.fri','days.sat'];
      const arr = [];
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dt = new Date(y, m - 1, day);
        const d = this.daily[`${dateStr}|${this.distBranchId}`] || { baseTarget: 0, heroesTarget: 0, championsTarget: 0 };
        arr.push({
          date: dateStr,
          dayName: this.t(dayKeys[dt.getDay()]),
          base: Number(d.baseTarget) || 0,
          heroes: Number(d.heroesTarget) || 0,
          champions: Number(d.championsTarget) || 0,
        });
    }
      this.distDays = arr;
    },
    distributeEvenly() {
      const n = this.distDays.length;
      if (n === 0) return;
      const base = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'base') / n;
      const heroes = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'heroes') / n;
      const champions = this.monthlyTargetFor(this.distMonth, this.distBranchId, 'champions') / n;
      this.distDays.forEach(d => {
        d.base = Math.round(base);
        d.heroes = Math.round(heroes);
        d.champions = Math.round(champions);
      });
      this.showToast(this.t('toast.distribution.evenly'), 'success');
    },
    async clearAllDistDays() {
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('confirm.clearAllDistDays'),
        tone: 'danger',
        confirmText: this.t('drawer.actions.clearValues'),
      });
      if (!ok) return;
      this.distDays.forEach(d => { d.base = 0; d.heroes = 0; d.champions = 0; });
    },
    saveDistribution() {
      if (!this.currentUser || (!this.canEditTarget && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('smartTarget.toast.editDenied'), 'error');
        return;
      }
      if (!this.distBranchId) return;
      let count = 0;
      this.distDays.forEach(d => {
        const key = `${d.date}|${this.distBranchId}`;
        const rec = this.normalizeDayRecord(key);
        if (!rec) return;
        rec.baseTarget = Math.round(Number(d.base) || 0);
        rec.heroesTarget = Math.round(Number(d.heroes) || 0);
        rec.championsTarget = Math.round(Number(d.champions) || 0);
        rec.updatedAt = Date.now();
        count++;
      });
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.showToast(this.t('toast.distribution.saved', '', { count }), 'success');
      this.logActivity(this.t('log.distribution.manual'), `${count} يوم - ${this.branchName(this.distBranchId)}`);
      nextTick(() => this.renderMonthlyChart());   // ⭐ v23.9-FIX
    },
    async clearDistribution() {
      if (!this.currentUser || (!this.canEditTarget && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('smartTarget.toast.editDenied'), 'error');
        return;
      }
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('confirm.clearDistribution'),
        tone: 'danger',
        confirmText: this.t('drawer.actions.remove'),
      });
      if (!ok) return;
      const [y, m] = this.distMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const now = Date.now();
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const key = `${dateStr}|${this.distBranchId}`;
        if (this.daily[key]) { this.daily[key].baseTarget = 0; this.daily[key].heroesTarget = 0; this.daily[key].championsTarget = 0; this.daily[key].updatedAt = now; }
      }
      this.initDistDays();
      this.schedulePersist();
      this.triggerCloudSyncDebounced();
      this.showToast(this.t('toast.distribution.cleared'), 'success');
      nextTick(() => this.renderMonthlyChart());   // ⭐ v23.9-FIX
    },

    // ================================================================
    //  استيراد التارجت الشهري من Excel
    // ================================================================
    async handleExcelImport(e) {
      const file = e.target.files[0];
      if (!file) return;

      // ⭐ v23.3: تحميل المكتبة عند الحاجة
      const loaded = await this.loadXlsxStyleLib();
      if (!loaded) {
        alert(this.t('alert.excel.libFailed'));
        e.target.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const data = new Uint8Array(ev.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const findSheetAny = (aliases) => {
            const normAliases = aliases.map(a => String(a).toLowerCase().trim().replace(/\s+/g, ''));
            const key = workbook.SheetNames.find(n => {
              const clean = String(n || '').toLowerCase().trim().replace(/\s+/g, '');
              return normAliases.includes(clean);
            });
            return key ? workbook.Sheets[key] : null;
          };
          const basicSheet = findSheetAny(['basic', 'الأساسي', 'الاساسي', 'target1', 't1']);
          const challengeSheet = findSheetAny(['challenge', 'heroes', 'التحدي', 'target2', 't2']);
          const championsSheet = findSheetAny(['champions', 'champion', 'الأبطال', 'الابطال', 'target3', 't3']);
          if (!basicSheet && !challengeSheet && !championsSheet) {
            alert(this.t('alert.excel.sheetNotFound'));
            return;
          }
          const basicRows = basicSheet ? XLSX.utils.sheet_to_json(basicSheet, { header: 1, raw: true, defval: null, cellDates: false }) : [];
          const challengeRows = challengeSheet ? XLSX.utils.sheet_to_json(challengeSheet, { header: 1, raw: true, defval: null, cellDates: false }) : [];
          const championsRows = championsSheet ? XLSX.utils.sheet_to_json(championsSheet, { header: 1, raw: true, defval: null, cellDates: false }) : [];
          this.processMonthlyTargetRows(basicRows, challengeRows, championsRows);
        } catch (err) {
          alert(this.t('alert.excel.readError', '', { error: err.message }));
          console.error(err);
        }
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
    },
    processMonthlyTargetRows(basicRows = [], challengeRows = [], championsRows = []) {
      if (!basicRows.length && !challengeRows.length && !championsRows.length) {
        alert(this.t('alert.excel.emptyFile'));
        return;
      }
      const headerSource = basicRows.length ? basicRows : (challengeRows.length ? challengeRows : championsRows);
      if (!headerSource.length || headerSource.length < 2) {
        alert(this.t('alert.excel.insufficientRows'));
        return;
      }
      const headerRow = headerSource[0];
      const dateColumns = [];
      let detectedMonth = '';
      for (let i = 3; i < headerRow.length; i++) {
        const cell = headerRow[i];
        if (!cell) continue;
        const dateStr = this.parseExcelDate(cell);
        if (dateStr) dateColumns.push({ colIndex: i, date: dateStr });
      }
      if (dateColumns.length === 0) {
        alert(this.t('alert.excel.noDateColumns'));
        return;
      }
      detectedMonth = dateColumns[0].date.slice(0, 7);
      const basicMap = this.buildBranchTargetMap(basicRows, dateColumns);
      const challengeMap = this.buildBranchTargetMap(challengeRows, dateColumns);
      const championsMap = this.buildBranchTargetMap(championsRows, dateColumns);
      const allKeys = new Set([...basicMap.keys(), ...challengeMap.keys(), ...championsMap.keys()]);
      const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const preview = [];
      const unmatched = [];
      const conflicts = [];
      allKeys.forEach(key => {
        const b = basicMap.get(key) || { code: '', name: '', total: 0, days: {} };
        const c = challengeMap.get(key) || { code: '', name: '', total: 0, days: {} };
        const ch = championsMap.get(key) || { code: '', name: '', total: 0, days: {} };
        const code = b.code || c.code || ch.code;
        const name = b.name || c.name || ch.name;
        const matched = this.branches.find(br =>
          (code && norm(br.code) === norm(code)) || (name && norm(br.name) === norm(name))
        );
        const basicSumFromDays = Object.values(b.days).reduce((s, v) => s + (Number(v) || 0), 0);
        const heroesSumFromDays = Object.values(c.days).reduce((s, v) => s + (Number(v) || 0), 0);
        const championsSumFromDays = Object.values(ch.days).reduce((s, v) => s + (Number(v) || 0), 0);
        const basicTotalFromFile = Number(b.total) || 0;
        const heroesTotalFromFile = Number(c.total) || 0;
        const championsTotalFromFile = Number(ch.total) || 0;
        const basicMismatch = basicTotalFromFile > 0 && Math.abs(basicSumFromDays - basicTotalFromFile) > 1;
        const heroesMismatch = heroesTotalFromFile > 0 && Math.abs(heroesSumFromDays - heroesTotalFromFile) > 1;
        const championsMismatch = championsTotalFromFile > 0 && Math.abs(championsSumFromDays - championsTotalFromFile) > 1;
        const row = {
          code, name, basicTotalFromFile, heroesTotalFromFile, championsTotalFromFile,
          basicSumFromDays: Math.round(basicSumFromDays * 100) / 100,
          heroesSumFromDays: Math.round(heroesSumFromDays * 100) / 100,
          championsSumFromDays: Math.round(championsSumFromDays * 100) / 100,
          basicDays: b.days, heroesDays: c.days, championsDays: ch.days,
          matchedBranchId: matched ? matched.id : null,
          matchedBranchName: matched ? matched.name : '',
          basicMismatch, heroesMismatch, championsMismatch,
        };
        if (!matched) unmatched.push(row);
        else {
          const hasExisting = this.branchHasMonthlyData(matched.id, detectedMonth);
          if (hasExisting) conflicts.push({ branchId: matched.id, branchName: matched.name });
          preview.push(row);
        }
      });
      preview.sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true }));
      this.importPreview = preview;
      this.importMeta = {
        detectedMonth, dateColumnsCount: dateColumns.length,
        unmatched, conflicts,
        basicFound: !!basicRows.length,
        challengeFound: !!challengeRows.length,
        championsFound: !!championsRows.length,
      };
      const unmatchedPart = unmatched.length ? this.t('toast.import.unmatchedPart', '', { count: unmatched.length }) : '';
      const conflictsPart = conflicts.length ? this.t('toast.import.conflictsPart', '', { count: conflicts.length }) : '';
      this.showToast(this.t('toast.import.loaded', '', { matched: preview.length, unmatched: unmatchedPart, conflicts: conflictsPart }), 'success');
    },
    buildBranchTargetMap(rows, dateColumns) {
      const map = new Map();
      if (!rows || rows.length < 2) return map;
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row.length) continue;
        const code = String(row[0] ?? '').trim();
        const name = String(row[1] ?? '').trim();
        const total = Number(row[2]) || 0;
        if (!code && !name) continue;
        const key = code || name;
        const days = {};
        dateColumns.forEach(dc => {
          const v = Number(row[dc.colIndex]);
          if (!isNaN(v) && v > 0) days[dc.date] = v;
        });
        map.set(key, { code, name, total, days });
      }
      return map;
    },
    parseExcelDate(cell) {
      return normalizeDateStr(cell);
    },
    branchHasMonthlyData(branchId, month) {
      if (!branchId || !month) return false;
      const normMonth = (typeof this.extractYearMonth === 'function' ? this.extractYearMonth(month) : extractYearMonth(month)) || month;
      for (const [key, rec] of Object.entries(this.daily || {})) {
        if (!rec) continue;
        const parsed = parseDailyKey(key);
        if (!parsed) continue;
        const kMonth = extractYearMonth(parsed.normDate);
        if (kMonth === normMonth && parsed.branchId === String(branchId).trim()) {
          if (Number(rec.baseTarget) > 0 || Number(rec.heroesTarget) > 0 || Number(rec.championsTarget) > 0) return true;
        }
      }
      const monthlyKey = `${normMonth}|${branchId}`;
      if (Number(this.monthlyTargets?.[monthlyKey]) > 0) return true;
      if (Number(this.monthlyHeroesTargets?.[monthlyKey]) > 0) return true;
      if (Number(this.monthlyChampionsTargets?.[monthlyKey]) > 0) return true;
      for (const [k, v] of Object.entries(this.monthlyTargets || {})) {
        const parts = k.split('|');
        if (parts[0] === normMonth && String(parts[1]).trim() === String(branchId).trim() && Number(v) > 0) return true;
      }
      return false;
    },
    confirmImport() {
      if (!this.currentUser || (!this.canEditTarget && this.currentUser.role !== 'admin')) {
        this.showToast(this.t('smartTarget.toast.importDenied'), 'error');
        return;
      }
      if (!this.importPreview.length) return;
      const meta = this.importMeta || {};
      const month = meta.detectedMonth;
      if (!month) { alert(this.t('alert.import.noMonth')); return; }

      if (meta.conflicts && meta.conflicts.length > 0) {
        const names = meta.conflicts.map(c => c.branchName).slice(0, 5).join('، ');
        const extra = meta.conflicts.length > 5 ? this.t('confirm.import.conflicts.extra', '', { count: meta.conflicts.length - 5 }) : '';
        if (!confirm(this.t('confirm.import.conflicts', '', { count: meta.conflicts.length, month, names: names + extra }))) return;
      }
      const mismatched = this.importPreview.filter(r => r.basicMismatch || r.heroesMismatch || r.championsMismatch);
      if (mismatched.length > 0) {
        if (!confirm(this.t('confirm.import.mismatched', '', { count: mismatched.length }))) return;
      }
      if (!confirm(this.t('confirm.import.final', '', { branches: this.importPreview.length, month, days: meta.dateColumnsCount }))) return;
      if (!this.monthlyTargets) this.monthlyTargets = {};
      if (!this.monthlyHeroesTargets) this.monthlyHeroesTargets = {};
      if (!this.monthlyChampionsTargets) this.monthlyChampionsTargets = {};
      let appliedBranches = 0, appliedDays = 0;
      this.importPreview.forEach(row => {
        if (!row.matchedBranchId) return;
        const importNow = Date.now();
        Object.entries(row.basicDays || {}).forEach(([date, value]) => {
          const normDate = normalizeDateStr(date) || date;
          const key = `${normDate}|${row.matchedBranchId}`;
          const rec = this.normalizeDayRecord(key);
          if (!rec) return;
          rec.baseTarget = Math.round(Number(value) || 0);
          rec.updatedAt = importNow;
          appliedDays++;
        });
        Object.entries(row.heroesDays || {}).forEach(([date, value]) => {
          const normDate = normalizeDateStr(date) || date;
          const key = `${normDate}|${row.matchedBranchId}`;
          const rec = this.normalizeDayRecord(key);
          if (!rec) return;
          rec.heroesTarget = Math.round(Number(value) || 0);
          rec.updatedAt = importNow;
        });
        Object.entries(row.championsDays || {}).forEach(([date, value]) => {
          const normDate = normalizeDateStr(date) || date;
          const key = `${normDate}|${row.matchedBranchId}`;
          const rec = this.normalizeDayRecord(key);
          if (!rec) return;
          rec.championsTarget = Math.round(Number(value) || 0);
          rec.updatedAt = importNow;
        });
        const monthlyKey = `${month}|${row.matchedBranchId}`;
        if (meta.basicFound) {
          this.monthlyTargets[monthlyKey] = Math.round(row.basicSumFromDays || 0);
        }
        if (meta.challengeFound) {
          this.monthlyHeroesTargets[monthlyKey] = Math.round(row.heroesSumFromDays || 0);
        }
        if (meta.championsFound) {
          this.monthlyChampionsTargets[monthlyKey] = Math.round(row.championsSumFromDays || 0);
        }
        appliedBranches++;
      });
      this.logActivity(this.t('log.import.monthly'), `${appliedBranches} فرع • ${appliedDays} يوم • ${month}`);
      this.showToast(this.t('toast.import.success', '', { branches: appliedBranches, days: appliedDays }), 'success');
      this.importPreview = [];
      this.importMeta = null;
      this.showImportModal = false;
      if (month) this.monthlyMonth = month;
      
      // ⭐ v23.27: تحديث تارجت اليوم وتوزيعه فورياً إذا كان الفرع والتاريخ معروضين
      if (this.selectedDate && this.selectedBranchId) {
        this.autoDistributeCurrentDay();
      }
      this.persist();
      // ⭐ v23.27: رفع فوري لبيانات التارجت إلى سحابة D1 عبر (/api/sync)
      this._cloudPulledOnce = true;
      this.syncToCloud(true);
      nextTick(() => this.renderMonthlyChart());
    },

    // ================================================================
    //  استيراد الفروع والموظفين (Bulk)
    // ================================================================
    async handleBulkImport(e) {
      const file = e.target.files[0];
      if (!file) return;

      // ⭐ v23.3: تحميل المكتبة عند الحاجة
      const loaded = await this.loadXlsxStyleLib();
      if (!loaded) {
        alert(this.t('alert.excel.libFailed'));
        e.target.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const data = new Uint8Array(ev.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: null });
          this.processBulkRows(rows);
        } catch (err) { alert(this.t('alert.excel.readError', '', { error: err.message })); }
      };
      reader.readAsArrayBuffer(file);
      e.target.value = '';
    },
    processBulkRows(rows) {
      const dataRows = rows.slice(1).filter(r => r && r.some(c => c !== null && c !== ''));
      if (dataRows.length === 0) { alert(this.t('alert.bulk.emptyFile')); return; }
      const branchMap = new Map();
      const branchNameConflicts = [];
      dataRows.forEach(row => {
        const branchCode = String(row[0] ?? '').trim();
        const branchName = String(row[1] ?? '').trim();
        const staffName = String(row[2] ?? '').trim();
        const staffCode = String(row[3] ?? '').trim();
        const jobTitle = String(row[4] ?? '').trim();
        if (!branchCode && !branchName) return;
        const key = branchCode || branchName;
        if (!branchMap.has(key)) branchMap.set(key, { code: branchCode, name: branchName, staffRows: [] });
        else {
          const existing = branchMap.get(key);
          if (existing.name && branchName && existing.name !== branchName) {
            const conflictMsg = `كود ${branchCode}: اسمان مختلفان — "${existing.name}" و "${branchName}" (سيتم استخدام الأول)`;
            if (!branchNameConflicts.includes(conflictMsg)) branchNameConflicts.push(conflictMsg);
          }
        }
        if (staffName && staffCode) {
          let finalJobTitle = 'بائع';
          if (jobTitle) finalJobTitle = this.normalizeJobTitle(jobTitle);
          branchMap.get(key).staffRows.push({ name: staffName, code: staffCode, jobTitle: finalJobTitle });
        }
      });
      const newBranches = [];
      const existingBranches = [];
      const newStaff = [];
      const duplicateStaff = [];
      branchMap.forEach(branch => {
        const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
        let existingBranch = null;
        for (const b of this.branches) {
          if (branch.code && norm(b.code) === norm(branch.code)) { existingBranch = b; break; }
          if (branch.name && norm(b.name) === norm(branch.name)) { existingBranch = b; break; }
        }
        if (existingBranch) {
          existingBranches.push({
            code: existingBranch.code, name: existingBranch.name,
            staffCount: branch.staffRows.length, existingBranchId: existingBranch.id,
          });
        } else {
          newBranches.push({ code: branch.code, name: branch.name, staffCount: branch.staffRows.length });
        }
        const targetBranchId = existingBranch ? existingBranch.id : null;
        branch.staffRows.forEach(sr => {
          let isDuplicate = false;
          let reason = '';
          const duplicateByCode = this.staff.find(s => norm(s.code) === norm(sr.code));
          if (duplicateByCode) { isDuplicate = true; reason = `الرقم الوظيفي ${sr.code} موجود (${duplicateByCode.name} — ${this.branchName(duplicateByCode.branchId)})`; }
          if (!isDuplicate && targetBranchId) {
            const duplicateByName = this.staff.find(s => s.branchId === targetBranchId && norm(s.name) === norm(sr.name));
            if (duplicateByName) { isDuplicate = true; reason = `الاسم موجود في نفس الفرع`; }
          }
          if (isDuplicate) duplicateStaff.push({ name: sr.name, code: sr.code, branchName: branch.name, reason });
          else newStaff.push({
            name: sr.name, code: sr.code, jobTitle: sr.jobTitle,
            branchName: branch.name, branchCode: branch.code,
            branchKey: branch.code || branch.name,
            isExistingBranch: !!existingBranch,
            existingBranchId: existingBranch?.id || null,
          });
        });
      });
      this.bulkPreview = { loaded: true, newBranches, existingBranches, newStaff, duplicateStaff, branchNameConflicts };
    },
    normalizeJobTitle(input) {
      if (!input) return 'بائع';
      const cleaned = String(input).trim().replace(/\s+/g, ' ');
      if (this.jobTitles.includes(cleaned)) return cleaned;
      const lower = cleaned.toLowerCase();
      for (const jt of this.jobTitles) {
        const jtLower = jt.toLowerCase();
        if (jtLower.includes(lower) || lower.includes(jtLower)) return jt;
      }
      const synonyms = {
        'مدير': 'مدير معرض', 'manager': 'مدير معرض', 'branch manager': 'مدير معرض',
        'نائب': 'نائب مدير معرض', 'assistant': 'نائب مدير معرض', 'assistant manager': 'نائب مدير معرض',
        'مشرف': 'مشرف منطقة', 'supervisor': 'مشرف منطقة', 'area manager': 'مشرف منطقة', 'area': 'مشرف منطقة',
        'بائع': 'بائع', 'salesman': 'بائع', 'seller': 'بائع', 'sales': 'بائع',
        'cashier': 'بائع', 'كاشير': 'بائع',
      };
      for (const [key, value] of Object.entries(synonyms)) {
        if (lower.includes(key)) return value;
      }
      return cleaned;
    },
    isJobTitleValid(title) {
      if (!title) return false;
      return this.jobTitles.includes(title);
    },
    confirmBulkImport() {
      if (!this.canManageBranches || !this.canManageStaff) {
        this.showToast(this.t('branches.noPermission', 'غير مصرح لك باستيراد الفروع والموظفين ⛔'), 'error');
        return;
      }
      if (!this.bulkPreview.loaded) return;
      const { newBranches, newStaff, existingBranches } = this.bulkPreview;
      if (newBranches.length === 0 && newStaff.length === 0) { alert(this.t('alert.bulk.nothingToImport')); return; }
      const invalidJobs = newStaff.filter(s => !this.isJobTitleValid(s.jobTitle));
      if (invalidJobs.length > 0) {
        if (!confirm(this.t('confirm.bulk.invalidJobs', '', { count: invalidJobs.length }))) return;
      }
      if (!confirm(this.t('confirm.bulk.final', '', { branches: newBranches.length, staff: newStaff.length }))) return;
      let addedBranches = 0, addedStaff = 0;
      const branchCodeToId = new Map();
      existingBranches.forEach(eb => {
        const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
        this.branches.forEach(b => {
          if (norm(b.code) === norm(eb.code)) {
            branchCodeToId.set(eb.code, b.id);
            branchCodeToId.set(eb.name, b.id);
          }
        });
      });
      newBranches.forEach(nb => {
        const newBranch = { id: this.uid(), name: nb.name || `فرع ${nb.code}`, code: nb.code || `BR-${Date.now()}` };
        this.branches.push(newBranch);
        branchCodeToId.set(nb.code, newBranch.id);
        branchCodeToId.set(nb.name, newBranch.id);
        addedBranches++;
      });
      newStaff.forEach(sr => {
        let targetBranchId = sr.existingBranchId;
        if (!targetBranchId) targetBranchId = branchCodeToId.get(sr.branchCode) || branchCodeToId.get(sr.branchKey);
        if (!targetBranchId) { console.warn('لم يتم العثور على الفرع:', sr.branchName); return; }
        const jobTitle = this.isJobTitleValid(sr.jobTitle) ? sr.jobTitle : 'بائع';
        this.staff.push({ id: this.uid(), name: sr.name, code: sr.code, branchId: targetBranchId, jobTitle });
        addedStaff++;
      });
      this.logActivity(this.t('log.import.bulk'), `${addedBranches} فرع + ${addedStaff} موظف`);
      this.showToast(this.t('toast.bulk.success', '', { branches: addedBranches, staff: addedStaff }), 'success');
      this.bulkPreview = { loaded: false, newBranches: [], existingBranches: [], newStaff: [], duplicateStaff: [], branchNameConflicts: [] };
      this.showBulkImportModal = false;
      this.schedulePersist();
    },

    // ================================================================
    //  ⭐ v22: أنماط Excel الجاهزة
    // ================================================================
    getExcelStyles() {
      return {
        title: {
          font: { bold: true, sz: 18, color: { rgb: 'FFFFFF' }, name: 'Calibri' },
          fill: { fgColor: { rgb: '1E3A5F' } },
          alignment: { horizontal: 'center', vertical: 'center' },
        },
        subtitle: {
          font: { bold: true, sz: 13, color: { rgb: '0B1220' }, name: 'Calibri' },
          fill: { fgColor: { rgb: 'D4A84B' } },
          alignment: { horizontal: 'center', vertical: 'center' },
        },
        header: {
          font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' }, name: 'Calibri' },
          fill: { fgColor: { rgb: '1E3A5F' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'D4A84B' } },
            bottom: { style: 'thin', color: { rgb: 'D4A84B' } },
            left: { style: 'thin', color: { rgb: 'D4A84B' } },
            right: { style: 'thin', color: { rgb: 'D4A84B' } },
          },
        },
        cell: {
          font: { sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'CCCCCC' } },
            bottom: { style: 'thin', color: { rgb: 'CCCCCC' } },
            left: { style: 'thin', color: { rgb: 'CCCCCC' } },
            right: { style: 'thin', color: { rgb: 'CCCCCC' } },
          },
        },
        cellRight: {
          font: { sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
          alignment: { horizontal: 'right', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'CCCCCC' } },
            bottom: { style: 'thin', color: { rgb: 'CCCCCC' } },
            left: { style: 'thin', color: { rgb: 'CCCCCC' } },
            right: { style: 'thin', color: { rgb: 'CCCCCC' } },
          },
        },
        excellent: {
          font: { bold: true, sz: 11, color: { rgb: '065F46' }, name: 'Calibri' },
          fill: { fgColor: { rgb: 'D1FAE5' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: '10B981' } },
            bottom: { style: 'thin', color: { rgb: '10B981' } },
            left: { style: 'thin', color: { rgb: '10B981' } },
            right: { style: 'thin', color: { rgb: '10B981' } },
          },
        },
        good: {
          font: { bold: true, sz: 11, color: { rgb: '92400E' }, name: 'Calibri' },
          fill: { fgColor: { rgb: 'FEF3C7' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'F59E0B' } },
            bottom: { style: 'thin', color: { rgb: 'F59E0B' } },
            left: { style: 'thin', color: { rgb: 'F59E0B' } },
            right: { style: 'thin', color: { rgb: 'F59E0B' } },
          },
        },
        poor: {
          font: { bold: true, sz: 11, color: { rgb: '991B1B' }, name: 'Calibri' },
          fill: { fgColor: { rgb: 'FEE2E2' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'thin', color: { rgb: 'EF4444' } },
            bottom: { style: 'thin', color: { rgb: 'EF4444' } },
            left: { style: 'thin', color: { rgb: 'EF4444' } },
            right: { style: 'thin', color: { rgb: 'EF4444' } },
          },
        },
        total: {
          font: { bold: true, sz: 12, color: { rgb: 'FFFFFF' }, name: 'Calibri' },
          fill: { fgColor: { rgb: '1E3A5F' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: {
            top: { style: 'medium', color: { rgb: 'D4A84B' } },
            bottom: { style: 'medium', color: { rgb: 'D4A84B' } },
            left: { style: 'thin', color: { rgb: 'D4A84B' } },
            right: { style: 'thin', color: { rgb: 'D4A84B' } },
          },
        },
        number: {
          font: { sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
          alignment: { horizontal: 'center', vertical: 'center' },
          numFmt: '#,##0',
          border: {
            top: { style: 'thin', color: { rgb: 'CCCCCC' } },
            bottom: { style: 'thin', color: { rgb: 'CCCCCC' } },
            left: { style: 'thin', color: { rgb: 'CCCCCC' } },
            right: { style: 'thin', color: { rgb: 'CCCCCC' } },
          },
        },
      };
    },
    getPctStyle(pct) {
      const styles = this.getExcelStyles();
      if (pct >= 100) return styles.excellent;
      if (pct >= 70) return styles.good;
      return styles.poor;
    },

    // ================================================================
    //  ⭐ v24.3.0: تحميل Lazy لمكتبة Excel (xlsx-js-style)
    // ================================================================
    async loadXlsxStyleLib() {
      return await lazyLoadLibrary('xlsx');
    },

    // ⭐ v23.2-FIX: حفظ Excel بموثوقية على الجوال (بديل XLSX.writeFile)
    saveXlsxWorkbook(wb, filename) {
      try {
        const wbout = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob(
          [wbout],
          { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
        );
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.rel = 'noopener';
        a.style.position = 'fixed';
        a.style.left = '-9999px';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          try { document.body.removeChild(a); } catch (e) {}
          URL.revokeObjectURL(url);
        }, 2000);
        return true;
      } catch (e) {
        console.error('[Excel] saveXlsxWorkbook failed:', e);
        this.showToast('❌ فشل حفظ الملف: ' + (e.message || e), 'error');
        return false;
      }
    },

    // ═══════════════════════════════════════════════════════════════
    //  ⭐ v24.3.0: تحميل Lazy لمكتبات توليد ومشاركة الصور
    // ═══════════════════════════════════════════════════════════════
    async loadHtmlToImage() {
      return await lazyLoadLibrary('htmlToImage');
    },

    async loadHtml2Canvas() {
      return await lazyLoadLibrary('html2canvas');
    },

    _isMobileDevice() {
      try {
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        const touchMac = typeof navigator !== 'undefined' && /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
        const mobileUa = /Android|Huawei|HarmonyOS|HMSCore|HONOR|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua) || touchMac;
        const narrow = typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth <= 768;
        return mobileUa || narrow;
      } catch (e) {
        return false;
      }
    },

    _isMobileShareDevice() {
      return this._isMobileDevice();
    },

    _isIOSDevice() {
      try {
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
        return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);
      } catch (e) {
        return false;
      }
    },

    _isStandalonePWA() {
      try {
        return (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
          || (typeof navigator !== 'undefined' && navigator.standalone === true);
      } catch (e) {
        return false;
      }
    },

    _isIOSorStandalonePWA() {
      try {
        return this._isIOSDevice() || this._isStandalonePWA();
      } catch (e) {
        return false;
      }
    },

    _buildReportFilenames() {
      const safeDate = String(this.selectedDate || 'today')
        .replace(/[^A-Za-z0-9-]/g, '') || 'today';
      return {
        png: `SAMX-Daily-Report-${safeDate}.png`,
        jpg: `SAMX-Daily-Report-${safeDate}.jpg`,
      };
    },

    _dataUrlToBlob(dataUrl, fallbackMime = 'image/jpeg') {
      try {
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(';base64,')) return null;
        const parts = dataUrl.split(',');
        const header = parts[0] || '';
        const b64 = parts[1] || '';
        if (!b64) return null;
        const mimeMatch = header.match(/^data:([^;]+);base64$/i);
        const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: mime });
      } catch (e) {
        console.warn('[Share] _dataUrlToBlob failed:', e);
        return null;
      }
    },

    // ⭐ v25.3.17: فحص اتصال فعلي سريع بالخادم (يتجاوز قيمة navigator.onLine العالقة أحياناً على متصفح هواوي)
    async _checkServerReachable(timeoutMs = 2500) {
      if (typeof fetch !== 'function') {
        const fallback = Boolean(this.onlineStatus);
        this.previewServerReachable = fallback;
        return fallback;
      }
      let controller = null;
      let timer = null;
      try {
        if (typeof AbortController !== 'undefined') {
          controller = new AbortController();
          timer = setTimeout(() => {
            try { controller.abort(); } catch (e) {}
          }, Math.max(400, Number(timeoutMs) || 2500));
        }
        const fetchOpts = { method: 'GET', cache: 'no-store' };
        if (controller) fetchOpts.signal = controller.signal;
        const res = await fetch('/api/health', fetchOpts);
        const ok = Boolean(res && res.ok);
        this.previewServerReachable = ok;
        if (ok) this.onlineStatus = true;
        return ok;
      } catch (e) {
        this.previewServerReachable = false;
        return false;
      } finally {
        if (timer) clearTimeout(timer);
      }
    },

    // ⭐ v25.3.13: إرسال الصورة عبر نموذج POST مخفي إلى /api/export-image (يتجاوز حجب blob/SW في DownloadManager على هواوي)
    _submitServerImageDownload(dataUrl, filename) {
      if (!dataUrl || typeof dataUrl !== 'string') return false;
      if (!dataUrl.startsWith('data:image/jpeg;base64,') && !dataUrl.startsWith('data:image/png;base64,')) {
        return false;
      }
      if (!this.hasValidCloudToken()) return false;
      try {
        const iframeName = 'samx_download_iframe';
        let iframe = document.querySelector(`iframe[name="${iframeName}"]`);
        if (!iframe) {
          iframe = document.createElement('iframe');
          iframe.name = iframeName;
          iframe.setAttribute('aria-hidden', 'true');
          iframe.style.display = 'none';
          document.body.appendChild(iframe);
        }

        const form = document.createElement('form');
        form.method = 'POST';
        form.action = '/api/export-image';
        form.target = iframeName;
        form.enctype = 'application/x-www-form-urlencoded';
        form.style.display = 'none';

        const fields = {
          token: this.authToken,
          imageData: dataUrl,
          filename: filename || 'SAMX-Daily-Report.jpg',
        };
        for (const [k, v] of Object.entries(fields)) {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          input.value = String(v || '');
          form.appendChild(input);
        }

        document.body.appendChild(form);
        form.submit();
        setTimeout(() => {
          try {
            if (form.parentNode) form.parentNode.removeChild(form);
          } catch (e) {}
        }, 2000);
        return true;
      } catch (e) {
        console.error('[Download] _submitServerImageDownload failed:', e);
        return false;
      }
    },

    async _cacheExportInServiceWorker(blob, filename) {
      try {
        if (!blob || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
        let controller = navigator.serviceWorker.controller;
        if (!controller && navigator.serviceWorker.ready) {
          const reg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => setTimeout(() => resolve(null), 900)),
          ]);
          controller = reg && reg.active ? reg.active : navigator.serviceWorker.controller;
        }
        if (!controller || typeof MessageChannel === 'undefined') return null;

        const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        return await new Promise((resolve) => {
          const channel = new MessageChannel();
          const timer = setTimeout(() => resolve(null), 1500);
          channel.port1.onmessage = (evt) => {
            clearTimeout(timer);
            const data = evt?.data;
            if (data && data.ok && data.url) {
              resolve(data.url);
            } else {
              resolve(null);
            }
          };
          try {
            controller.postMessage(
              { type: 'CACHE_EXPORT_FILE', id, blob, filename },
              [channel.port2]
            );
          } catch (e) {
            clearTimeout(timer);
            resolve(null);
          }
        });
      } catch (e) {
        return null;
      }
    },

    _getShareCacheKey() {
      const o = this.shareOptions || {};
      const br = this.selectedBranch ? this.selectedBranch.id : '';
      return [
        'v25.3.11-navy',
        br,
        this.selectedDate || '',
        this.currentLang || 'ar',
        this.settings?.currencyFormat || 'symbol',
        this.settings?.paceTolerance ?? 3,
        this.branchSales || 0,
        this.branchInvoices || 0,
        this.branchPieces || 0,
        this.dayData?.baseTarget || 0,
        this.dayData?.heroesTarget || 0,
        this.dayData?.championsTarget || 0,
        this.staffTargetTotal || 0,
        this.branchMonthlyTargetTotal || 0,
        this.branchMtdSalesTotal || 0,
        this.presentCount || 0,
        this.activeCompanyName || '',
        this.activeLogo || '',
        o.showNames ? 1 : 0,
        o.showAbsolute ? 1 : 0,
        o.showInvoices ? 1 : 0,
        o.showPieces ? 1 : 0,
        o.showUPT ? 1 : 0,
        o.showATV ? 1 : 0,
        o.showMonthlyProgress ? 1 : 0,
        o.sortBy || 'best',
        o.mode || 'full',
      ].join('|');
    },

    _cacheShareAsset(asset, cacheKey) {
      if (!asset || !asset.blob) return;
      this._cachedShareBlob = asset.blob;
      this._cachedShareDataUrl = asset.dataUrl || '';
      this._cachedShareJpegBlob = asset.jpegBlob || null;
      this._cachedShareJpegDataUrl = asset.jpegDataUrl || '';
      this._cachedShareFile = asset.file || null;
      this._cachedShareJpegFile = asset.jpegFile || null;
      this._cachedShareKey = cacheKey || this._getShareCacheKey();
    },

    _getCachedShareAsset(cacheKey) {
      if (this._cachedShareKey !== cacheKey || !this._cachedShareBlob) return null;
      const previewDataUrl = (this._cachedShareJpegDataUrl && this._cachedShareJpegDataUrl.startsWith('data:image/jpeg;base64,'))
        ? this._cachedShareJpegDataUrl
        : (this._cachedShareDataUrl || '');
      return {
        blob: this._cachedShareBlob,
        dataUrl: this._cachedShareDataUrl || '',
        jpegBlob: this._cachedShareJpegBlob || null,
        jpegDataUrl: this._cachedShareJpegDataUrl || '',
        previewDataUrl,
        file: this._cachedShareFile || null,
        jpegFile: this._cachedShareJpegFile || null,
      };
    },

    _invalidateShareCache() {
      this._cachedShareBlob = null;
      this._cachedShareDataUrl = null;
      this._cachedShareJpegBlob = null;
      this._cachedShareJpegDataUrl = '';
      this._cachedShareFile = null;
      this._cachedShareJpegFile = null;
      this._cachedShareKey = '';
      this._sharePrewarmSeq = (this._sharePrewarmSeq || 0) + 1;
    },

    openShareModal() {
      this._shareCapabilitiesVersion = (this._shareCapabilitiesVersion || 0) + 1;
      this.showShareModal = true;
      nextTick(() => {
        if (this.showShareModal) {
          this.loadHtml2Canvas()
            .catch(() => null)
            .finally(() => {
              if (this.showShareModal) {
                this.prewarmShareImage();
              }
            });
        }
      });
    },

    closeShareModal() {
      this.showShareModal = false;
      if (this._sharePrewarmDebounce) {
        clearTimeout(this._sharePrewarmDebounce);
        this._sharePrewarmDebounce = null;
      }
    },

    scheduleSharePrewarm() {
      if (!this.showShareModal) return;
      if (this._sharePrewarmDebounce) clearTimeout(this._sharePrewarmDebounce);
      this._sharePrewarmDebounce = setTimeout(() => {
        this._sharePrewarmDebounce = null;
        if (this.showShareModal) {
          this.prewarmShareImage();
        }
      }, 220);
    },

    async prewarmShareImage() {
      if (!this.selectedBranch || !this.showShareModal) return null;
      const targetKey = this._getShareCacheKey();
      const existing = this._getCachedShareAsset(targetKey);
      if (existing) {
        return { ...existing, key: targetKey };
      }
      if (this._sharePrewarmPromise) return this._sharePrewarmPromise;

      const seq = ++this._sharePrewarmSeq;
      this.sharePrewarming = true;
      this._sharePrewarmPromise = (async () => {
        try {
          const asset = await this._getOrCreateImageBlob();
          if (!asset || !asset.blob) {
            console.warn('[Share] Pre-warm produced empty image asset');
            return null;
          }
          if (seq === this._sharePrewarmSeq && targetKey === this._getShareCacheKey()) {
            this._cacheShareAsset(asset, targetKey);
          }
          return asset;
        } catch (e) {
          console.warn('[Share] Pre-warm failed (non-blocking):', e);
          return null;
        } finally {
          this.sharePrewarming = false;
          this._sharePrewarmPromise = null;
        }
      })();
      return await this._sharePrewarmPromise;
    },

    async _canvasToPngBlob(canvas) {
      if (!canvas) return null;
      let blob = null;
      try {
        if (typeof canvas.toBlob === 'function') {
          blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), 'image/png'));
        }
      } catch (e) {
        console.warn('[Share] canvas.toBlob failed, attempting dataURL fallback:', e);
      }
      if (blob && blob.size > 0) return blob;

      try {
        if (typeof canvas.toDataURL === 'function') {
          const dataUrl = canvas.toDataURL('image/png');
          const fallbackBlob = this._dataUrlToBlob(dataUrl, 'image/png');
          if (fallbackBlob && fallbackBlob.size > 0) return fallbackBlob;
        }
      } catch (e2) {
        console.error('[Share] dataURL->Blob fallback failed:', e2);
      }
      return null;
    },

    _openImagePreviewWithAsset(asset, filename, source = 'daily') {
      if (!asset) return false;
      if (this._previewObjectUrl) {
        try { (window.URL || window.webkitURL).revokeObjectURL(this._previewObjectUrl); } catch (e) {}
        this._previewObjectUrl = '';
      }
      // ⭐ v25.3.13: استخدام data:image/jpeg;base64,... دائماً للمعاينة (وليس blob:) لدعم الضغط المطوّل على هواوي و iOS
      let url = '';
      if (asset.previewDataUrl && asset.previewDataUrl.startsWith('data:image/')) {
        url = asset.previewDataUrl;
      } else if (asset.jpegDataUrl && asset.jpegDataUrl.startsWith('data:image/jpeg;base64,')) {
        url = asset.jpegDataUrl;
      } else if (asset.dataUrl && asset.dataUrl.startsWith('data:image/')) {
        url = asset.dataUrl;
      }
      if (!url) return false;

      const names = this._buildReportFilenames();
      this._shareCapabilitiesVersion = (this._shareCapabilitiesVersion || 0) + 1;
      this.previewImageBlob = asset.blob || null;
      this.previewImageJpegBlob = asset.jpegBlob || (asset.jpegDataUrl ? this._dataUrlToBlob(asset.jpegDataUrl, 'image/jpeg') : null);
      this.previewImageJpegDataUrl = (asset.jpegDataUrl && asset.jpegDataUrl.startsWith('data:image/jpeg;base64,'))
        ? asset.jpegDataUrl
        : (url.startsWith('data:image/jpeg;base64,') ? url : '');
      this.previewImageUrl = url;
      this.previewImageFilename = filename || names.png;
      this.previewImageSource = source || 'daily';
      this.showShareModal = false;
      this.showImagePreview = true;

      // ⭐ v25.3.17: إعادة التمرير لأعلى الصورة لإظهار كامل الترويسة دون قص + فحص الاتصال الفعلي على الجوال
      nextTick(() => {
        const bodyEl = this.$refs.imagePreviewBody || document.querySelector('.image-preview-body');
        if (bodyEl) {
          bodyEl.scrollTop = 0;
          requestAnimationFrame(() => {
            if (bodyEl) bodyEl.scrollTop = 0;
          });
        }
      });
      if (this._isMobileDevice()) {
        this._checkServerReachable(2500).catch(() => false);
      }
      return true;
    },

    // ⭐ v25.3.17: فتح معاينة بطاقة اليوم مباشرة من شريط الإجراءات العائم (أو نافذة المشاركة)
    async openDailyCardPreview() {
      if (!this.selectedBranch) {
        this.showToast(this.t('toast.share.noBranch', '⚠️ اختر فرعاً أولاً'), 'warning');
        return;
      }
      if (this.previewLoading || this.shareGenerating) return;
      this.previewLoading = true;
      this.vibrate(10);
      try {
        const cacheKey = this._getShareCacheKey();
        const names = this._buildReportFilenames();
        let asset = this._getCachedShareAsset(cacheKey);
        if (!asset) {
          if (this._sharePrewarmPromise) {
            try { await this._sharePrewarmPromise; } catch (e) {}
          }
          asset = this._getCachedShareAsset(cacheKey);
          if (!asset) {
            asset = await this._getOrCreateImageBlob();
            if (asset && asset.blob) {
              this._cacheShareAsset(asset, cacheKey);
            }
          }
        }
        if (!asset || (!asset.previewDataUrl && !asset.jpegDataUrl && !asset.dataUrl)) {
          this.showToast(this.t('toast.share.imageFailed', '❌ تعذر إنشاء صورة التقرير — يرجى المحاولة مرة أخرى'), 'error');
          return;
        }
        this._openImagePreviewWithAsset(asset, names.png);
      } catch (e) {
        console.error('[Preview] openDailyCardPreview failed:', e);
        this.showToast(this.t('toast.share.imageFailed', '❌ تعذر إنشاء صورة التقرير — يرجى المحاولة مرة أخرى'), 'error');
      } finally {
        this.previewLoading = false;
      }
    },

    _buildCandidateShareFiles(assetOrFile) {
      const names = this._buildReportFilenames();
      if (typeof File === 'undefined') return [];
      if (assetOrFile instanceof File) return [assetOrFile];
      const files = [];
      if (assetOrFile?.jpegFile instanceof File) {
        files.push(assetOrFile.jpegFile);
      } else if (assetOrFile?.jpegBlob) {
        try {
          files.push(new File([assetOrFile.jpegBlob], names.jpg, { type: 'image/jpeg', lastModified: Date.now() }));
        } catch (e) {}
      }
      if (assetOrFile?.file instanceof File) {
        files.push(assetOrFile.file);
      } else if (assetOrFile?.blob) {
        try {
          files.push(new File([assetOrFile.blob], names.png, { type: 'image/png', lastModified: Date.now() }));
        } catch (e) {}
      }
      return files;
    },

    _buildNativeSharePayload(assetOrFile, shareText) {
      const title = this.selectedBranch?.name
        ? this.t('toast.share.title', `تقرير ${this.selectedBranch.name}`, { branch: this.selectedBranch.name })
        : 'SAMX';
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return null;
      const candidates = this._buildCandidateShareFiles(assetOrFile);
      if (candidates.length === 0) return null;

      const isMobile = this._isMobileDevice();
      let selectedFile = null;

      if (typeof navigator.canShare === 'function') {
        for (const candidate of candidates) {
          try {
            if (navigator.canShare({ files: [candidate] })) {
              selectedFile = candidate;
              break;
            }
          } catch (e) {}
        }
        if (!selectedFile) {
          console.warn('[Share] navigator.canShare({ files }) returned false for all formats (JPEG & PNG)');
          return null;
        }
        if (isMobile) {
          return { payload: { files: [selectedFile] }, file: selectedFile, title };
        }
        const payload = { files: [selectedFile], title };
        try {
          if (shareText && navigator.canShare({ files: [selectedFile], text: shareText })) {
            payload.text = shareText;
          }
        } catch (e) {}
        return { payload, file: selectedFile, title };
      }

      selectedFile = candidates[0];
      return {
        payload: isMobile ? { files: [selectedFile] } : { files: [selectedFile], title },
        file: selectedFile,
        title,
      };
    },

    async _tryNativeShare(assetOrFile, shareText) {
      const built = this._buildNativeSharePayload(assetOrFile, shareText);
      if (!built || !built.payload) return false;
      const { payload: sharePayload, file, title } = built;
      const isMobile = this._isMobileDevice();
      try {
        await navigator.share(sharePayload);
        return true;
      } catch (e) {
        if (e && (e.name === 'AbortError' || String(e).includes('abort') || String(e).includes('cancel'))) {
          throw e;
        }
        const retryPayload = isMobile
          ? (sharePayload.title === undefined ? { files: [file], title } : null)
          : ((sharePayload.text !== undefined || sharePayload.title !== undefined) ? { files: [file] } : null);
        if (retryPayload) {
          try {
            await navigator.share(retryPayload);
            return true;
          } catch (e2) {
            if (e2 && (e2.name === 'AbortError' || String(e2).includes('abort') || String(e2).includes('cancel'))) {
              throw e2;
            }
            throw e2;
          }
        }
        throw e;
      }
    },

    _triggerLocalAnchorDownload(blob, dataUrl, filename) {
      let fileUrl = '';
      let isBlobUrl = false;
      if (blob && (window.URL || window.webkitURL)) {
        try {
          fileUrl = (window.URL || window.webkitURL).createObjectURL(blob);
          isBlobUrl = true;
        } catch (e) {
          console.warn('[Download] createObjectURL failed:', e);
        }
      }
      if (!fileUrl && dataUrl) {
        fileUrl = dataUrl;
      }
      if (!fileUrl) return false;

      const link = document.createElement('a');
      if (typeof link.download === 'undefined') {
        if (isBlobUrl) {
          try { (window.URL || window.webkitURL).revokeObjectURL(fileUrl); } catch (e) {}
        }
        return false;
      }
      link.download = filename;
      link.href = fileUrl;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        try {
          if (link.parentNode) link.parentNode.removeChild(link);
        } catch (e) {}
        if (isBlobUrl && fileUrl) {
          try { (window.URL || window.webkitURL).revokeObjectURL(fileUrl); } catch (e) {}
        }
      }, 60000);
      return true;
    },

    // ⭐ v25.3.13: تنزيل ذكي متعدد المسارات (HTTPS Server Bridge لهواوي/أندرويد عند الاتصال + معاينة محلية بدون إنترنت + سطح المكتب كما هو)
    async _downloadAsset(asset, filename) {
      const names = this._buildReportFilenames();
      const pngFilename = filename || names.png;
      const jpgFilename = pngFilename.replace(/\.png$/i, '.jpg');
      const isMobile = this._isMobileDevice();
      const isIOS = this._isIOSDevice();
      const isNonIosMobile = isMobile && !isIOS;

      if (isNonIosMobile) {
        const exportDataUrl = (asset?.jpegDataUrl && asset.jpegDataUrl.startsWith('data:image/jpeg;base64,'))
          ? asset.jpegDataUrl
          : ((asset?.previewDataUrl && asset.previewDataUrl.startsWith('data:image/'))
            ? asset.previewDataUrl
            : (asset?.dataUrl || ''));

        // ⭐ v25.3.17: تجاوز navigator.onLine غير الموثوق على هواوي بفحص فعلي سريع عبر /api/health
        if (this.hasValidCloudToken() && exportDataUrl) {
          const reachable = await this._checkServerReachable(2500);
          if (reachable) {
            const targetName = exportDataUrl.startsWith('data:image/jpeg;base64,') ? jpgFilename : pngFilename;
            const submitted = this._submitServerImageDownload(exportDataUrl, targetName);
            if (submitted) {
              return { ok: true, mode: 'server' };
            }
          }
        }

        // 2. وضع بدون إنترنت حقيقي أو بدون جلسة سحابية: فتح المعاينة بصورة data:image/jpeg;base64
        return { ok: true, mode: 'offline_fallback' };
      }

      // سطح المكتب: تنزيل PNG المباشر عبر blob: بدون أي تغيير
      const blob = asset?.blob || (asset?.canvas ? await this._canvasToPngBlob(asset.canvas) : null);
      const dataUrl = asset?.dataUrl || (asset?.canvas && typeof asset.canvas.toDataURL === 'function' ? asset.canvas.toDataURL('image/png') : '');
      const ok = this._triggerLocalAnchorDownload(blob, dataUrl, pngFilename);
      if (!ok) {
        return { ok: false, mode: 'unsupported' };
      }
      return { ok: true, mode: 'desktop' };
    },

    // ⭐ v23.45: توليد صورة بطاقة اليوم بدقة تكيفية آمنة للجوال (1.5x -> 1x) وتلافي أخطاء الذاكرة والخطوط
    async generateSummaryImage() {
      let targetEl = null;
      if (this.showShareModal) {
        targetEl = document.querySelector('.share-preview-wrap .daily-summary-card');
      }
      if (!targetEl) {
        targetEl = document.querySelector('.daily-summary-wrapper .daily-summary-card') ||
                   document.querySelector('.daily-summary-card');
      }
      if (!targetEl && this.$refs.dailySummaryCard) {
        targetEl = Array.isArray(this.$refs.dailySummaryCard) ? this.$refs.dailySummaryCard[0] : this.$refs.dailySummaryCard;
      }

      if (!targetEl) {
        console.error('[Share] dailySummaryCard DOM element not found');
        return null;
      }

      try {
        if (typeof window.html2canvas !== 'function') {
          await this.loadHtml2Canvas();
        }
      } catch (e) {
        console.error('[Share] html2canvas load error:', e);
      }

      const exportWidth = 1080; // ⭐ v25.4.9: أبعاد واتساب المثالية 4:5 (1080×1350) بدقة أصلية 1:1
      const exportHeight = 1350;
      const exportBg = '#f5f7fa';
      const exportContainer = document.createElement('div');
      exportContainer.style.position = 'fixed';
      exportContainer.style.top = '0';
      exportContainer.style.left = '-12000px';
      exportContainer.style.width = `${exportWidth}px`;
      exportContainer.style.height = `${exportHeight}px`;
      exportContainer.style.zIndex = '-1';
      exportContainer.style.pointerEvents = 'none';
      exportContainer.style.overflow = 'hidden';
      exportContainer.style.opacity = '1';
      exportContainer.style.background = exportBg;

      const clone = targetEl.cloneNode(true);
      clone.classList.add('is-export-card');
      clone.style.display = 'flex';
      clone.style.flexDirection = 'column';
      clone.style.width = `${exportWidth}px`;
      clone.style.minWidth = `${exportWidth}px`;
      clone.style.maxWidth = `${exportWidth}px`;
      clone.style.height = `${exportHeight}px`;
      clone.style.minHeight = `${exportHeight}px`;
      clone.style.maxHeight = `${exportHeight}px`;
      clone.style.overflow = 'hidden';
      clone.style.margin = '0';
      clone.style.borderRadius = '0';
      clone.style.boxShadow = 'none';
      clone.style.transform = 'none';
      clone.style.transition = 'none';
      clone.style.boxSizing = 'border-box';
      clone.style.background = exportBg;
      clone.style.color = '#0f172a';
      clone.style.letterSpacing = '0px';
      clone.setAttribute('dir', this.currentLang === 'en' ? 'ltr' : 'rtl');

      // استبدال الشعار بـ PNG DataURL (مع مهلة أمان) لمنع أخطاء SVG/CORS على سفاري الجوال — دون أي إطار أو فلتر
      const logoImg = clone.querySelector('.summary-logo img');
      if (logoImg) {
        try {
          const logoData = await getLogoDataURL(this.activeLogo);
          if (logoData) {
            logoImg.src = logoData;
          }
        } catch (e) {
          console.warn('[Share] Logo rasterization warning:', e);
        }
      }

      exportContainer.appendChild(clone);
      document.body.appendChild(exportContainer);

      let canvas = null;

      try {
        // انتظار جاهزية الخطوط (بحد أقصى 1200ms) + دورتي رسم قبل الالتقاط
        if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
          try {
            await Promise.race([
              document.fonts.ready,
              new Promise((resolve) => setTimeout(resolve, 1200)),
            ]);
          } catch (e) {}
        }
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        if (typeof window.html2canvas === 'function') {
          try {
            const candidate = await window.html2canvas(clone, {
              scale: 1,
              width: exportWidth,
              height: exportHeight,
              useCORS: true,
              allowTaint: false,
              backgroundColor: exportBg,
              logging: false,
              scrollX: 0,
              scrollY: 0,
              windowWidth: exportWidth,
              windowHeight: exportHeight,
            });
            if (candidate && candidate.width > 0 && candidate.height > 0) {
              canvas = candidate;
            }
          } catch (e) {
            console.warn('[Share] html2canvas failed at 1080x1350 scale 1:', e);
          }
        } else {
          console.warn('[Share] html2canvas unavailable, falling back to html-to-image');
        }

        // المحاولة الاحتياطية عبر html-to-image بأبعاد مطابقة تماماً 1080×1350
        if (!canvas || !canvas.width || !canvas.height) {
          try {
            if (!window.htmlToImage || typeof window.htmlToImage.toPng !== 'function') {
              await this.loadHtmlToImage();
            }
            if (window.htmlToImage && typeof window.htmlToImage.toPng === 'function') {
              const dataUrl = await window.htmlToImage.toPng(clone, {
                width: exportWidth,
                height: exportHeight,
                windowWidth: exportWidth,
                windowHeight: exportHeight,
                pixelRatio: 1,
                backgroundColor: exportBg,
                cacheBust: false,
              });
              if (dataUrl) {
                const loadedCanvas = await new Promise((resolve, reject) => {
                  const img = new Image();
                  img.onload = () => {
                    const cvs = document.createElement('canvas');
                    cvs.width = exportWidth;
                    cvs.height = exportHeight;
                    const ctx = cvs.getContext('2d');
                    ctx.fillStyle = exportBg;
                    ctx.fillRect(0, 0, exportWidth, exportHeight);
                    ctx.drawImage(img, 0, 0, exportWidth, exportHeight);
                    resolve(cvs);
                  };
                  img.onerror = reject;
                  img.src = dataUrl;
                });
                if (loadedCanvas && loadedCanvas.width > 0 && loadedCanvas.height > 0) {
                  canvas = loadedCanvas;
                }
              }
            }
          } catch (e2) {
            console.error('[Share] html-to-image fallback failed completely:', e2);
          }
        }
      } finally {
        if (exportContainer && exportContainer.parentNode) {
          exportContainer.parentNode.removeChild(exportContainer);
        }
      }

      if (canvas && canvas.width > 0 && canvas.height > 0) {
        return canvas;
      }

      console.error('[Share] Failed to produce a valid non-empty canvas from all renderers');
      return null;
    },

    // ⭐ v25.3.13: كائن الصورة المزدوج (PNG لسطح المكتب + JPEG 0.94 للجوال وهواوي + previewDataUrl أصلي)
    async _getOrCreateImageBlob() {
      const canvas = await this.generateSummaryImage();
      if (!canvas) return null;

      const names = this._buildReportFilenames();
      let dataUrl = '';
      let jpegDataUrl = '';
      try { dataUrl = canvas.toDataURL('image/png'); } catch (e) {
        console.warn('[Share] canvas.toDataURL(png) warning:', e);
      }
      try { jpegDataUrl = canvas.toDataURL('image/jpeg', 0.94); } catch (e) {
        console.warn('[Share] canvas.toDataURL(jpeg) warning:', e);
      }

      const blob = await this._canvasToPngBlob(canvas);
      if (!blob) {
        console.error('[Share] Failed to convert canvas to PNG blob');
        return null;
      }

      let jpegBlob = this._dataUrlToBlob(jpegDataUrl, 'image/jpeg');
      if (!jpegBlob && typeof canvas.toBlob === 'function') {
        try {
          jpegBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b || null), 'image/jpeg', 0.94));
        } catch (e) {}
      }

      const previewDataUrl = (jpegDataUrl && jpegDataUrl.startsWith('data:image/jpeg;base64,'))
        ? jpegDataUrl
        : dataUrl;

      let file = null;
      let jpegFile = null;
      if (typeof File !== 'undefined') {
        try { file = new File([blob], names.png, { type: 'image/png', lastModified: Date.now() }); } catch (e) {}
        if (jpegBlob) {
          try { jpegFile = new File([jpegBlob], names.jpg, { type: 'image/jpeg', lastModified: Date.now() }); } catch (e) {}
        }
      }

      return { blob, file, dataUrl, jpegBlob, jpegFile, jpegDataUrl, previewDataUrl, canvas };
    },

    // ⭐ v25.3.13: توليد وتنزيل ذكي (نقطة HTTPS لهواوي/أندرويد، معاينة iOS ووضع بدون إنترنت، PNG مباشر لسطح المكتب)
    async generateAndDownload() {
      if (!this.selectedBranch) {
        this.showToast(this.t('toast.share.noBranch', '⚠️ اختر فرعاً أولاً'), 'warning');
        return;
      }
      if (this.shareGenerating) {
        console.log('[Download] already generating');
        return;
      }
      this.shareGenerating = true;
      this.vibrate(15);

      const safetyTimer = setTimeout(() => {
        if (this.shareGenerating) {
          this.shareGenerating = false;
          console.error('[Download] Timed out after 15000ms while generating report image');
          this.showToast(this.t('toast.share.timeout', '⚠️ استغرق توليد الصورة وقتاً طويلاً — يرجى المحاولة مرة أخرى'), 'error');
        }
      }, 15000);

      try {
        const cacheKey = this._getShareCacheKey();
        const names = this._buildReportFilenames();
        const filename = names.png;
        let asset = this._getCachedShareAsset(cacheKey);

        if (!asset) {
          if (this._sharePrewarmPromise) {
            try { await this._sharePrewarmPromise; } catch (e) {}
          }
          asset = this._getCachedShareAsset(cacheKey);
          if (!asset) {
            asset = await this._getOrCreateImageBlob();
            if (asset && asset.blob) {
              this._cacheShareAsset(asset, cacheKey);
            }
          }
        }

        if (!asset || !asset.blob) {
          console.error('[Download] generateAndDownload received null image asset');
          this.showToast(this.t('toast.share.imageFailed', '❌ تعذر إنشاء صورة التقرير — يرجى المحاولة مرة أخرى'), 'error');
          return;
        }

        if (this._isIOSDevice()) {
          const opened = this._openImagePreviewWithAsset(asset, filename);
          if (opened) {
            this.showToast(this.t('toast.share.previewOpened', '📷 تم تجهيز الصورة — اضغط مطوّلاً لحفظها في المعرض أو اختر «مشاركة»'), 'info');
            this.vibrate([10, 30, 10]);
            return;
          }
        }

        const result = await this._downloadAsset(asset, filename);
        if (!result || !result.ok) {
          if (this._openImagePreviewWithAsset(asset, filename)) {
            this.showToast(this.t('toast.share.previewOpened', '📷 تم تجهيز الصورة — اضغط مطوّلاً لحفظها في المعرض أو اختر «مشاركة»'), 'info');
            return;
          }
          throw new Error('Direct download unsupported');
        }

        if (result.mode === 'server') {
          this.showToast(
            this.t('toast.share.huaweiDownloaded', '✅ تم إرسال الصورة للتنزيل — تجدها في مجلد التنزيلات (Downloads) أو في المعرض ← الألبومات ← أخرى ← التنزيلات'),
            'success'
          );
          this.vibrate([10, 30, 10]);
          return;
        }

        if (result.mode === 'offline_fallback') {
          this._openImagePreviewWithAsset(asset, filename);
          this.showToast(
            this.t('toast.share.offlineDownloadFallback', '📷 تم فتح معاينة الصورة (وضع بدون إنترنت) — اضغط مطوّلاً على الصورة أو اختر «فتح بحجم كامل» لحفظها'),
            'info'
          );
          this.vibrate([10, 30, 10]);
          return;
        }

        this.showToast(this.t('toast.share.imageDownloaded', '✅ تم تنزيل صورة التقرير بنجاح'), 'success');
        this.vibrate([10, 30, 10]);
      } catch (e) {
        console.error('[Download] generateAndDownload failed:', e);
        this.showToast(this.t('toast.share.imageCreateFailed', '❌ فشل تنزيل الصورة: ') + (e?.message || ''), 'error');
      } finally {
        clearTimeout(safetyTimer);
        this.shareGenerating = false;
      }
    },

    // ⭐ v25.3.13: مشاركة مباشرة من Modal المعاينة (0-await مع أولوية JPEG ثم PNG)
    async shareImageDirect(target = 'native') {
      const shareText = this.previewImageSource === 'periodReport'
        ? this.buildPeriodReportText()
        : (this.buildShareText ? this.buildShareText() : '');
      const asset = {
        blob: this.previewImageBlob,
        jpegBlob: this.previewImageJpegBlob,
        dataUrl: this.previewImageUrl,
        jpegDataUrl: this.previewImageJpegDataUrl,
        previewDataUrl: this.previewImageUrl,
      };

      if (!asset.blob && !asset.jpegBlob) {
        console.error('[Share] shareImageDirect called without preview image blob');
        this.showToast(this.t('toast.share.imageCreateFailed', '❌ لا توجد صورة جاهزة للمشاركة'), 'error');
        return;
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const shared = await this._tryNativeShare(asset, shareText);
          if (shared) {
            this.showToast(this.t('toast.share.success', '✅ تمت المشاركة بنجاح'), 'success');
            return;
          }
        } catch (e) {
          if (e && (e.name === 'AbortError' || String(e).includes('abort') || String(e).includes('cancel'))) return;
          console.error('[Share] preview shareImageDirect failed:', e);
          this.showToast(this.t('toast.share.nativeBlockedFallback', '📱 تعذرت المشاركة المباشرة — يمكنك حفظ الصورة بالضغط المطوّل أو زر «حفظ»'), 'warning');
          return;
        }
      }

      if (this._isIOSDevice()) {
        this.showToast(this.t('toast.share.iosSaveHint', '💡 لحفظ الصورة على جهازك: اضغط مطوّلاً على الصورة أعلاه واختر «إضافة إلى الصور»'), 'info');
        return;
      }

      this.showToast(this.t('toast.share.nativeBlockedFallback', '📱 تعذرت المشاركة المباشرة — يمكنك حفظ الصورة بالضغط المطوّل أو زر «حفظ»'), 'info');
    },

    // ⭐ v25.3.13: تنزيل مباشر من Modal المعاينة عبر نفس التوجيه الذكي (HTTPS Server Bridge على هواوي/أندرويد)
    async downloadSummaryImage() {
      const names = this._buildReportFilenames();
      const filename = this.previewImageFilename || names.png;
      if (this._isIOSDevice()) {
        this.showToast(this.t('toast.share.iosSaveHint', '💡 لحفظ الصورة على جهازك: اضغط مطوّلاً على الصورة أعلاه واختر «إضافة إلى الصور»'), 'info');
        return;
      }

      if (this.previewImageBlob || this.previewImageJpegBlob || this.previewImageUrl) {
        try {
          const asset = {
            blob: this.previewImageBlob,
            jpegBlob: this.previewImageJpegBlob,
            jpegDataUrl: this.previewImageJpegDataUrl || (this.previewImageUrl.startsWith('data:image/jpeg;base64,') ? this.previewImageUrl : ''),
            previewDataUrl: this.previewImageUrl,
            dataUrl: this.previewImageUrl,
          };
          const result = await this._downloadAsset(asset, filename);
          if (result && result.ok) {
            if (result.mode === 'server') {
              this.showToast(
                this.t('toast.share.huaweiDownloaded', '✅ تم إرسال الصورة للتنزيل — تجدها في مجلد التنزيلات (Downloads) أو في المعرض ← الألبومات ← أخرى ← التنزيلات'),
                'success'
              );
            } else if (result.mode === 'offline_fallback') {
              this.showToast(
                this.t('toast.share.offlineDownloadFallback', '📷 تم فتح معاينة الصورة (وضع بدون إنترنت) — اضغط مطوّلاً على الصورة أو اختر «فتح بحجم كامل» لحفظها'),
                'info'
              );
            } else {
              this.showToast(this.t('toast.share.imageDownloaded', '✅ تم تنزيل صورة التقرير بنجاح'), 'success');
            }
            this.vibrate([10, 30, 10]);
            return;
          }
        } catch (e) {
          console.error('[Download] downloadSummaryImage failed:', e);
          this.showToast(this.t('toast.share.imageFailed', '❌ تعذر حفظ الصورة على هذا المتصفح'), 'error');
          return;
        }
      }
      await this.generateAndDownload();
    },

    // ⭐ v25.3.13: فتح الصورة بحجم كامل في صفحة مستقلة (تضمن نجاح الضغط المطوّل والحفظ في المعرض حتى بدون إنترنت)
    openPreviewImageStandalone() {
      const dataUrl = String(this.previewImageUrl || '').trim();
      if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=\r\n]+$/.test(dataUrl)) {
        this.showToast(this.t('toast.share.noPreviewImage', '⚠️ لا توجد صورة جاهزة للعرض'), 'warning');
        return;
      }
      try {
        const escHtml = (s) => String(s || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
        const dir = this.currentLang === 'en' ? 'ltr' : 'rtl';
        const title = escHtml(this.t('modal.imagePreview.standaloneTitle', 'بطاقة التقرير اليومي — SAMX'));
        const hint = escHtml(this.t('modal.imagePreview.standaloneHint', 'اضغط مطوّلاً على الصورة واختر «حفظ الصورة» في معرض الجهاز'));
        const backLabel = escHtml(this.t('modal.imagePreview.standaloneBack', 'عودة'));
        const safeSrc = dataUrl.replace(/[\r\n]/g, '');

        const html = `<!DOCTYPE html>
<html lang="${dir === 'ltr' ? 'en' : 'ar'}" dir="${dir}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${title}</title>
<style>
  html, body { margin: 0; padding: 0; background: #060d1b; color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; min-height: 100%; }
  .bar { position: sticky; top: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; background: rgba(11, 18, 32, 0.94); border-bottom: 1px solid rgba(255,255,255,0.1); }
  .hint { font-size: 13px; line-height: 1.45; color: #cbd5e1; }
  .btn { flex-shrink: 0; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(212,168,75,0.5); background: rgba(212,168,75,0.16); color: #f8fafc; font-weight: 700; font-size: 13px; cursor: pointer; }
  .wrap { display: flex; justify-content: center; padding: 14px; }
  img { max-width: 100%; height: auto; border-radius: 10px; display: block; -webkit-touch-callout: default !important; user-select: auto !important; -webkit-user-select: auto !important; touch-action: auto !important; }
</style>
</head>
<body>
  <div class="bar">
    <div class="hint">${hint}</div>
    <button class="btn" onclick="window.close(); if (history.length > 1) history.back();">${backLabel}</button>
  </div>
  <div class="wrap">
    <img src="${safeSrc}" alt="${title}">
  </div>
</body>
</html>`;

        const htmlBlob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const blobUrl = (window.URL || window.webkitURL).createObjectURL(htmlBlob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          try { if (link.parentNode) link.parentNode.removeChild(link); } catch (e) {}
        }, 1000);
        setTimeout(() => {
          try { (window.URL || window.webkitURL).revokeObjectURL(blobUrl); } catch (e) {}
        }, 120000);
        this.showToast(this.t('toast.share.standaloneOpened', '🖼️ تم فتح الصورة بحجم كامل — اضغط مطوّلاً عليها لحفظها في المعرض'), 'info');
      } catch (e) {
        console.error('[Preview] openPreviewImageStandalone failed:', e);
        this.showToast(this.t('toast.share.imageFailed', '❌ تعذر فتح الصورة بحجم كامل'), 'error');
      }
    },

    // ⭐ v23.11.8: إغلاق Modal المعاينة
    closeImagePreview() {
      this.showImagePreview = false;
      setTimeout(() => {
        if (this._previewObjectUrl) {
          try { (window.URL || window.webkitURL).revokeObjectURL(this._previewObjectUrl); } catch (e) {}
          this._previewObjectUrl = '';
        }
        this.previewImageBlob = null;
        this.previewImageJpegBlob = null;
        this.previewImageJpegDataUrl = '';
        this.previewImageUrl = '';
        this.previewImageFilename = '';
      }, 300);
    },
    buildShareText() {
      const branch = this.selectedBranch;
      const d = this.dayData;
      const lines = [];
      lines.push(this.t('share.text.reportTitle', '', { company: this.activeCompanyName }));
      if (branch) lines.push(this.t('share.text.branch', '', { branch: branch.name }));
      lines.push(this.t('share.text.dateLine', '', {
        date: this.selectedDate,
        day: this.dayNameOfSelectedDate,
      }));
      lines.push('');
      lines.push(this.t('share.text.totalSales', '', { amount: this.formatNum(this.branchSales) }));
      lines.push(this.t('share.text.baseTarget', '', {
        amount: this.formatNum(d.baseTarget),
        pct: this.basePct.toFixed(1),
      }));
      lines.push(this.t('share.text.heroesTarget', '', {
        amount: this.formatNum(d.heroesTarget),
        pct: this.heroesPct.toFixed(1),
      }));
      lines.push(this.t('share.text.championsTarget', '', {
        amount: this.formatNum(d.championsTarget),
        pct: this.championsPct.toFixed(1),
      }));
      if (this.shareOptions.showInvoices) lines.push(this.t('share.text.invoices', '', { count: this.formatNum(this.branchInvoices) }));
      if (this.shareOptions.showPieces)   lines.push(this.t('share.text.pieces', '', { count: this.formatNum(this.branchPieces) }));
      if (this.shareOptions.showUPT)      lines.push(this.t('share.text.upt', '', { value: this.branchUPT.toFixed(2) }));
      if (this.shareOptions.showATV)      lines.push(this.t('share.text.atv', '', { value: this.formatNum(this.branchATV) }));

      if (this.shareOptions.showNames && this.summaryStaffSorted.length > 0) {
        const sortKey =
          this.shareOptions.sortBy === 'best'       ? 'share.text.sortBy.best' :
          this.shareOptions.sortBy === 'attendance' ? 'share.text.sortBy.attendance' :
                                                      'share.text.sortBy.alphabetical';
        const sortLabel = this.t(sortKey);
        lines.push('');
        lines.push('━━━━━━━━━━━━━━━━━');
        lines.push(this.t('share.text.staffListHeader', '', { sort: sortLabel }));
        this.summaryStaffSorted.forEach((s, i) => {
  const pct = s.pct.toFixed(0);
  const icon = pct >= 100 ? '✅' : pct >= 70 ? '⚠️' : '🚨';
  if (this.shareOptions.mode === 'brief') {
    lines.push(this.t('share.text.staffBrief', '', { n: i + 1, name: s.name, pct, icon }));
  } else if (this.shareOptions.showAbsolute) {
    // ⭐ v23.9-FIX: اختيار المفتاح الصحيح مباشرة بدل replace() الهشّ
    lines.push(this.t('share.text.staffFull', '', {
      n: i + 1, name: s.name,
      sales: this.formatNum(s.sales),
      pct, icon,
    }));
  } else {
    lines.push(this.t('share.text.staffFullNoSales', '', { n: i + 1, name: s.name, pct, icon }));
  }
});
      }

      lines.push('');
      lines.push(this.summarySmartMessage());
      return lines.join('\n');
    },

    async copySummaryText() {
      const text = this.buildShareText();
      if (!text) {
        this.showToast(this.t('toast.share.noDataCopy'), 'warning');
        return;
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          this.showToast(this.t('toast.share.copied'), 'success');
          return;
        }
      } catch (e) {
        console.warn('[Copy] clipboard API failed:', e);
      }
      this.fallbackCopy(text);
    },

    // ⭐ v25.3.13: مشاركة البطاقة كصورة: المسار السريع 0-await + أولوية JPEG (لتوافق هواوي وواتساب) ثم PNG + معاينة فورية
    async shareAsImage() {
      if (!this.selectedBranch) {
        this.showToast(this.t('toast.share.noBranch', '⚠️ الرجاء اختيار الفرع أولاً'), 'warning');
        return;
      }
      if (this.shareGenerating) return;

      const names = this._buildReportFilenames();
      const filename = names.png;
      const shareText = this.buildShareText ? this.buildShareText() : '';
      const cacheKey = this._getShareCacheKey();

      // المسار السريع (0-await): الصورة مولّدة مسبقاً ومطابقة لأحدث الخيارات
      const cachedAsset = this._getCachedShareAsset(cacheKey);
      if (cachedAsset) {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          try {
            const shared = await this._tryNativeShare(cachedAsset, shareText);
            if (shared) {
              this.showToast(this.t('toast.share.success', '✅ تمت المشاركة بنجاح'), 'success');
              return;
            }
          } catch (e) {
            if (e && (e.name === 'AbortError' || String(e).includes('abort') || String(e).includes('cancel'))) {
              return;
            }
            console.error('[Share] Fast-path navigator.share failed, opening Image Preview fallback:', e);
            if (this._openImagePreviewWithAsset(cachedAsset, filename)) {
              this.showToast(this.t('toast.share.nativeBlockedFallback', '📱 تعذرت المشاركة المباشرة — اضغط «مشاركة» أو احفظ الصورة من المعاينة'), 'warning');
              return;
            }
          }
        }

        if (this._openImagePreviewWithAsset(cachedAsset, filename)) {
          this.showToast(this.t('toast.share.previewOpened', '📷 تم تجهيز الصورة — اضغط «مشاركة» أو احفظها من المعاينة'), 'info');
          return;
        }
      }

      // المسار البارد: لم يكتمل التوليد المسبق بعد -> نولّد الآن ثم نحاول المشاركة أو نفتح نافذة المعاينة فوراً
      this.shareGenerating = true;
      this.vibrate(15);

      const safetyTimer = setTimeout(() => {
        if (this.shareGenerating) {
          this.shareGenerating = false;
          console.error('[Share] shareAsImage timed out after 15000ms');
          this.showToast(this.t('toast.share.timeout', '⚠️ استغرق توليد الصورة وقتاً طويلاً — يرجى المحاولة مرة أخرى'), 'error');
        }
      }, 15000);

      try {
        let asset = null;
        if (this._sharePrewarmPromise) {
          try { await this._sharePrewarmPromise; } catch (e) {}
        }
        asset = this._getCachedShareAsset(cacheKey);
        if (!asset) {
          asset = await this._getOrCreateImageBlob();
        }
        if (!asset || !asset.blob) {
          console.error('[Share] shareAsImage failed: generated asset is null');
          this.showToast(this.t('toast.share.imageFailed', '❌ تعذر إنشاء صورة التقرير — يرجى المحاولة مرة أخرى'), 'error');
          return;
        }

        this._cacheShareAsset(asset, cacheKey);

        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          try {
            const shared = await this._tryNativeShare(asset, shareText);
            if (shared) {
              this.showToast(this.t('toast.share.success', '✅ تمت المشاركة بنجاح'), 'success');
              return;
            }
          } catch (e) {
            if (e && (e.name === 'AbortError' || String(e).includes('abort') || String(e).includes('cancel'))) {
              return;
            }
            console.warn('[Share] Cold-path navigator.share blocked/expired, opening Image Preview fallback:', e);
          }
        }

        if (this._openImagePreviewWithAsset(asset, filename)) {
          this.showToast(this.t('toast.share.previewOpened', '📷 تم تجهيز الصورة — اضغط «مشاركة» أو احفظها بالضغط المطوّل'), 'info');
          this.vibrate([10, 30, 10]);
          return;
        }

        const dlResult = await this._downloadAsset(asset, filename);
        if (dlResult && dlResult.mode === 'server') {
          this.showToast(
            this.t('toast.share.huaweiDownloaded', '✅ تم إرسال الصورة للتنزيل — تجدها في مجلد التنزيلات (Downloads) أو في المعرض ← الألبومات ← أخرى ← التنزيلات'),
            'success'
          );
        } else {
          this.showToast(this.t('toast.share.imageDownloaded', '✅ تم تنزيل صورة التقرير بنجاح'), 'success');
        }
        this.vibrate([10, 30, 10]);
      } catch (err) {
        console.error('[Share] shareAsImage error:', err);
        this.showToast(this.t('toast.share.imageCreateFailed', '❌ فشلت العملية: ') + (err?.message || ''), 'error');
      } finally {
        clearTimeout(safetyTimer);
        this.shareGenerating = false;
      }
    },
    // ================================================================
    //  ⭐ v21: مشاركة التوقع
    // ================================================================
    shareForecast() {
      const f = this.monthlyForecast;
      if (!f.available) return;
      const branch = this.branches.find(b => b.id === this.monthlyBranchId);
      const branchName = branch ? branch.name : '';
      const text =
        this.t('share.forecast.title') + '\n\n' +
        this.t('share.forecast.branch', '', { branch: branchName }) + '\n' +
        this.t('share.forecast.month', '', { month: this.monthlyMonth }) + '\n\n' +
        this.t('share.forecast.currentSales', '', { amount: this.formatNum(f.totalSales) }) + '\n' +
        this.t('share.forecast.avgDaily', '', { amount: this.formatNum(f.avgDaily) }) + '\n' +
        this.t('share.forecast.daysRemaining', '', { count: f.daysRemaining }) + '\n\n' +
        this.t('share.forecast.expectedSales', '', { amount: this.formatNum(f.forecastSales) }) + '\n' +
        this.t('share.forecast.target', '', { amount: this.formatNum(f.target) }) + '\n' +
        this.t('share.forecast.expectedPct', '', { pct: f.forecastPct.toFixed(1) }) + '\n\n' +
        `${f.statusIcon} ${f.statusLabel}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text)
          .then(() => this.showToast(this.t('toast.share.forecastCopied'), 'success'))
          .catch(() => this.fallbackCopy(text));
      } else {
        this.fallbackCopy(text);
      }
    },
    fallbackCopy(text) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        this.showToast(this.t('toast.share.copied'), 'success');
      } catch (e) {
        alert(this.t('toast.share.notCopied', '', { text }));
      }
      document.body.removeChild(textarea);
    },
      // ================================================================
    //  Charts
    // ================================================================
    // ⭐ v23.3: قراءة ألوان الثيم الحالية للاستخدام في Chart.js
    getChartThemeColors() {
      const styles = getComputedStyle(document.documentElement);
      const primary = styles.getPropertyValue('--theme-primary').trim() || '#d4a84b';
      const secondary = styles.getPropertyValue('--theme-secondary').trim() || '#e6c074';
      const isLight = !this.darkMode || document.documentElement.classList.contains('light');
      return {
        primary,
        secondary,
        textColor: isLight ? '#0f172a' : '#cbd5e1',
        gridColor: isLight ? 'rgba(15,23,42,.08)' : 'rgba(255,255,255,.06)',
        tooltipBg: isLight ? '#ffffff' : '#0f172a',
        tooltipText: isLight ? '#0f172a' : '#f1f5f9',
        tooltipBorder: isLight ? '#cbd5e1' : '#334155',
        targetColor: isLight ? '#1d4ed8' : '#3b82f6',
        heroesColor: isLight ? '#b45309' : '#f59e0b',
        championsColor: isLight ? '#7c3aed' : '#a78bfa',
        primaryAlpha: (a) => {
          // تحويل primary إلى rgba
          const hex = primary.replace('#', '');
          const r = parseInt(hex.substring(0, 2), 16);
          const g = parseInt(hex.substring(2, 4), 16);
          const b = parseInt(hex.substring(4, 6), 16);
          return `rgba(${r},${g},${b},${a})`;
        },
      };
    },

    refreshCharts() {
      nextTick(() => {
        if (this.currentView === 'dashboard' || this.currentView === 'kpi') this.renderStaffChart();
        else this.safeDestroyChart('staffChartInstance');

        if (this.currentView === 'analytics') this.renderTrendChart();
        else this.safeDestroyChart('trendChartInstance');

        if (this.currentView === 'monthly') this.renderMonthlyChart();
        else this.safeDestroyChart('monthlyChartInstance');

        if (this.currentView === 'yoy') this.renderYoYChart();
        else this.safeDestroyChart('yoyChartInstance');
      });
    },

    // ⭐ v23.49: تحديث مخطط الموظفين مع Debounce 200ms لمنع TypeError
    scheduleStaffChartRefresh() {
      clearTimeout(this._staffChartRefreshTimer);
      this._staffChartRefreshTimer = setTimeout(() => {
        if ((this.currentView === 'dashboard' && this.dashboardTab === 'daily') || this.currentView === 'kpi') {
          this.renderStaffChart();
        }
      }, 200);
    },

    renderStaffChart() {
      try {
        if (this.currentView === 'dashboard' && this.dashboardTab !== 'daily') {
          return;
        }
        if (!this.hasStaffChartData) {
          this.safeDestroyChart('staffChartInstance');
          return;
        }
        const canvas = this.$refs.staffChart;
        if (!canvas || !document.body.contains(canvas)) {
          return;
        }

        const presentStaff = (this.staffRowsComputed || []).filter(s => s.present);
        if (presentStaff.length === 0) {
          this.safeDestroyChart('staffChartInstance');
          return;
        }

        const sorted = [...presentStaff].sort((a, b) => (Number(b.sales) || 0) - (Number(a.sales) || 0));
        const names = sorted.map(s => s.name);
        const sales = sorted.map(s => Number(s.sales) || 0);
        const pcts  = sorted.map(s => Number(s.pct) || 0);

        const colors = pcts.map(p =>
          p >= 100 ? 'rgba(16,185,129,0.85)' :
          p >= 70  ? 'rgba(245,158,11,0.85)' :
                     'rgba(244,63,94,0.85)'
        );
        const borders = pcts.map(p =>
          p >= 100 ? '#10b981' :
          p >= 70  ? '#f59e0b' :
                     '#ef4444'
        );

        const type = this.staffChartType || 'bar';
        const isBar = type === 'bar';
        const t = this.getChartThemeColors();

        if (canvas.parentElement) {
          canvas.parentElement.style.height = isBar
            ? Math.max(200, sorted.length * 45 + 80) + 'px'
            : '260px';
        }

        if (this.staffChartInstance && this.staffChartInstance.canvas === canvas && document.body.contains(canvas)) {
          this.staffChartInstance.data.labels = names;
          this.staffChartInstance.data.datasets[0].data = sales;
          this.staffChartInstance.data.datasets[0].backgroundColor = colors;
          this.staffChartInstance.data.datasets[0].borderColor = borders;
          this.staffChartInstance.$sorted = sorted;
          this.staffChartInstance.$pcts = pcts;
          try {
            this.staffChartInstance.resize();
            this.staffChartInstance.update('none');
            return;
          } catch (e) {
            console.warn('[Chart] update failed, recreating:', e);
            this.safeDestroyChart('staffChartInstance');
          }
        } else if (this.staffChartInstance) {
          this.safeDestroyChart('staffChartInstance');
        }

        const chart = new Chart(canvas, {
          type: type,
          data: {
            labels: names,
            datasets: [{
              label: 'المبيعات',
              data: sales,
              backgroundColor: colors,
              borderColor: borders,
              borderWidth: isBar ? 1.5 : 3,
              borderRadius: isBar ? 6 : 0,
            }],
          },
          options: {
            indexAxis: isBar ? 'y' : 'x',
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 250 },
            plugins: {
              legend: {
                display: !isBar,
                position: 'bottom',
                labels: { color: t.textColor, font: { family: 'Cairo', size: 11 } },
              },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    if (!items.length) return '';
                    const s = chart.$sorted?.[items[0].dataIndex];
                    return s ? s.name : '';
                  },
                  label: (ctx) => {
                    const i = ctx.dataIndex;
                    const s = chart.$sorted?.[i];
                    const p = chart.$pcts?.[i] || 0;
                    return [
                      ' 💰 ' + this.formatNum(s?.sales || 0),
                      ' 🎯 ' + this.formatNum(s?.target || 0),
                      ' 📊 ' + p.toFixed(1) + '%',
                    ];
                  },
                },
              },
            },
            scales: isBar ? {
              x: { beginAtZero: true, ticks: { color: t.textColor }, grid: { color: 'rgba(255,255,255,0.05)' } },
              y: { ticks: { color: t.textColor, font: { family: 'Cairo', size: 11 } }, grid: { display: false } },
            } : {
              x: { display: false },
              y: { display: false },
            },
          },
        });
        chart.$sorted = sorted;
        chart.$pcts = pcts;
        this.staffChartInstance = typeof markRaw === 'function' ? markRaw(chart) : chart;

        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (this.staffChartInstance && this.staffChartInstance.canvas && document.body.contains(this.staffChartInstance.canvas)) {
              try { this.staffChartInstance.resize(); } catch (e) {}
            }
          });
        }

        if (window.ResizeObserver && canvas.parentElement) {
          if (this._staffResizeObserver) {
            try { this._staffResizeObserver.disconnect(); } catch(e) {}
          }
          this._staffResizeObserver = new ResizeObserver(() => {
            if (this.staffChartInstance && this.staffChartInstance.canvas && document.body.contains(this.staffChartInstance.canvas)) {
              try { this.staffChartInstance.resize(); } catch(e) {}
            }
          });
          this._staffResizeObserver.observe(canvas.parentElement);
        }
      } catch (e) {
        console.error('[Chart] renderStaffChart failed:', e);
      }
    },

    renderTrendChart() {
      try {
        const canvas = this.$refs.trendChart;
        if (!canvas || !this.analyticsBranchId || !document.body.contains(canvas)) {
          this.safeDestroyChart('trendChartInstance');
          return;
        }
        this.safeDestroyChart('trendChartInstance');
        const t = this.getChartThemeColors();
        const series = this.analyticsSeries || [];
        const totalSales = (this.analyticsSummary && this.analyticsSummary.totalSales) || 0;
        const totalTarget = this.analyticsTotalTarget || 0;
        const salesLabel = this.t('charts.trend.salesLabel', { value: this.formatNum(totalSales), currency: this.currencySymbol });
        const targetLabel = this.t('charts.trend.targetLabel', { value: this.formatNum(totalTarget), currency: this.currencySymbol });
        const chart = new Chart(canvas, {
          type: 'line',
          data: {
            labels: series.map(x => x.date.slice(5)),
            datasets: [
              { label: salesLabel, data: series.map(x => x.sales), borderColor: t.primary, backgroundColor: t.primaryAlpha(0.15), fill: true, tension: .35, borderWidth: 2 },
              { label: targetLabel, data: series.map(x => x.target), borderColor: t.targetColor, borderDash: [6, 4], borderWidth: 2 },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: t.textColor, font: { family: 'Cairo' } } } },
            scales: {
              x: { ticks: { color: t.textColor, font: { family: 'Cairo', size: 10 } }, grid: { color: t.gridColor } },
              y: { ticks: { color: t.textColor, font: { family: 'Cairo', size: 10 } }, grid: { color: t.gridColor } },
            },
          },
        });
        this.trendChartInstance = typeof markRaw === 'function' ? markRaw(chart) : chart;
      } catch (e) {
        console.error('[Chart] renderTrendChart failed:', e);
      }
    },

    renderMonthlyChart() {
      try {
        const canvas = this.$refs.monthlyChart;
        if (!canvas || !this.monthlyBranchId || !document.body.contains(canvas)) {
          this.safeDestroyChart('monthlyChartInstance');
          return;
        }
        this.safeDestroyChart('monthlyChartInstance');
        const t = this.getChartThemeColors();
        const days = this.monthlyDays || [];
        let cumBase = 0, cumHeroes = 0, cumChampions = 0;
        const baseLine = days.map(d => { cumBase += (d.baseTarget || 0); return Math.round(cumBase); });
        const heroesLine = days.map(d => { cumHeroes += (d.heroesTarget || 0); return Math.round(cumHeroes); });
        const championsLine = days.map(d => { cumChampions += (d.championsTarget || 0); return Math.round(cumChampions); });
        
        const chart = new Chart(canvas, {
          type: 'line',
          data: {
            labels: days.map(d => d.date.slice(8)),
            datasets: [
              {
                label: this.t('report.col.sales'),
                data: days.map(d => Math.round(d.cumulative)),
                borderColor: t.primary,
                backgroundColor: t.primaryAlpha(0.12),
                fill: true,
                tension: 0.35,
                borderWidth: 2.5,
                pointRadius: 2,
                pointHoverRadius: 5,
                pointBackgroundColor: t.primary,
              },
              {
                label: this.t('dashboard.target.baseLabel'),
                data: baseLine,
                borderColor: t.targetColor,
                borderDash: [6, 4],
                borderWidth: 2.5,
                pointRadius: 2,
                pointHoverRadius: 5,
                pointBackgroundColor: t.targetColor,
              },
              {
                label: this.t('dashboard.target.heroesLabel'),
                data: heroesLine,
                borderColor: t.heroesColor,
                borderDash: [3, 3],
                borderWidth: 2.5,
                pointRadius: 2,
                pointHoverRadius: 5,
                pointBackgroundColor: t.heroesColor,
              },
              {
                label: this.t('dashboard.target.championsLabel'),
                data: championsLine,
                borderColor: t.championsColor,
                borderDash: [8, 4, 2, 4],
                borderWidth: 2.5,
                pointRadius: 2,
                pointHoverRadius: 5,
                pointBackgroundColor: t.championsColor,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
              mode: 'index',
              intersect: false,
            },
            plugins: {
              legend: {
                display: true,
                position: 'top',
                align: 'center',
                labels: {
                  color: t.textColor,
                  font: { family: 'Cairo', size: 12, weight: '700' },
                  boxWidth: 10,
                  boxHeight: 10,
                  usePointStyle: true,
                  pointStyle: 'circle',
                  padding: 14,
                },
              },
              tooltip: {
                backgroundColor: this.darkMode ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
                titleColor: this.darkMode ? '#f8fafc' : '#0f172a',
                bodyColor: this.darkMode ? '#e2e8f0' : '#334155',
                titleFont: { family: 'Cairo', size: 12 },
                bodyFont: { family: 'Cairo', size: 12 },
                padding: 10,
                borderColor: this.darkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.12)',
                borderWidth: 1,
                callbacks: {
                  label: (ctx) => {
                    const val = ctx.parsed.y !== null ? Math.round(ctx.parsed.y).toLocaleString('en-US') : 0;
                    return ` ${ctx.dataset.label}: ${val} ${this.currencySymbol || 'ر.س'}`;
                  }
                }
              }
            },
            scales: {
              x: {
                ticks: {
                  color: t.textColor,
                  font: { family: 'sans-serif', size: 10 },
                  callback: function(val, index) {
                    const lbl = this.getLabelForValue(val);
                    return String(lbl).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
                  }
                },
                grid: { color: t.gridColor },
              },
              y: {
                grace: '10%',
                beginAtZero: true,
                ticks: {
                  color: t.textColor,
                  font: { family: 'sans-serif', size: 10 },
                  callback: (val) => {
                    const num = Math.round(val);
                    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
                    if (num >= 1000) return Math.round(num / 1000) + 'k';
                    return num.toString();
                  }
                },
                grid: { color: t.gridColor },
              },
            },
          },
        });
        this.monthlyChartInstance = typeof markRaw === 'function' ? markRaw(chart) : chart;
      } catch (e) {
        console.error('[Chart] renderMonthlyChart failed:', e);
      }
    },

    renderYoYChart() {
      try {
        const canvas = this.$refs.yoyChart || document.getElementById('yoyChart');
        if (!canvas || !this.yoyBranchId || !document.body.contains(canvas)) {
          this.safeDestroyChart('yoyChartInstance');
          return;
        }
        this.safeDestroyChart('yoyChartInstance');

        const t = this.getChartThemeColors();
        const arr = this.yoyActiveRows || [];
        const years = this.yoyNormalizedYears;
        const palette = [
          t.primary || '#d4a84b',
          t.targetColor || '#64748b',
          '#3b82f6',
          '#10b981',
        ];
        const datasets = years.map((y, idx) => ({
          label: `${y}`,
          data: arr.map(r => r.valuesByYear?.[y] || 0),
          backgroundColor: palette[idx % palette.length],
          borderRadius: 6,
          maxBarThickness: years.length >= 4 ? 14 : (years.length === 3 ? 18 : 26),
        }));

        const chart = new Chart(canvas, {
          type: 'bar',
          data: {
            labels: arr.map(r => r.periodTitle || r.monthName),
            datasets,
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
              legend: { labels: { color: t.textColor, font: { family: 'Cairo' } } },
              tooltip: {
                backgroundColor: t.tooltipBg,
                titleColor: t.tooltipText,
                bodyColor: t.tooltipText,
                borderColor: t.tooltipBorder,
                borderWidth: 1,
              },
            },
            scales: {
              x: { ticks: { color: t.textColor, font: { family: 'Cairo', size: 10 } }, grid: { color: t.gridColor } },
              y: { ticks: { color: t.textColor, font: { family: 'Cairo', size: 10 } }, grid: { color: t.gridColor } },
            },
          },
        });
        this.yoyChartInstance = typeof markRaw === 'function' ? markRaw(chart) : chart;
        console.log('[Chart] ✅ YoY chart created');
      } catch (e) {
        console.error('[Chart] renderYoYChart failed:', e);
      }
    },
    ensureYoYDefaults() {
      this.ensureYoYBranchSelected();
      const nowYear = new Date().getFullYear();
      if (!Array.isArray(this.yoySelectedYears) || this.yoySelectedYears.length < YOY_MIN_YEARS) {
        this.yoySelectedYears = [nowYear, nowYear - 1];
        this.yoyYear = nowYear;
        this.yoyBaseYear = nowYear - 1;
      } else {
        const normalized = normalizeYoYSelectedYears(this.yoySelectedYears, nowYear);
        if (normalized.join(',') !== this.yoySelectedYears.join(',')) {
          this.yoySelectedYears = normalized;
        }
        this.yoyYear = normalized[0];
        this.yoyBaseYear = resolveYoYBaseYear(normalized, this.yoyBaseYear);
      }
      if (this.yoyViewMode !== 'monthly' && this.yoyViewMode !== 'quarterly') {
        this.yoyViewMode = 'monthly';
      }
    },
    ensureYoYBranchSelected() {
      const allowed = this.allowedBranches || [];
      if (!allowed.length) return;
      if (this.yoyBranchId === YOY_ALL_BRANCHES_ID && allowed.length > 1) return;
      if (!this.yoyBranchId || !allowed.some(b => b.id === this.yoyBranchId)) {
        this.yoyBranchId = (this.selectedBranchId && allowed.some(b => b.id === this.selectedBranchId))
          ? this.selectedBranchId
          : allowed[0].id;
      }
    },
    isYoYYearSelected(year) {
      return this.yoyNormalizedYears.includes(Number(year));
    },
    toggleYoYYear(year) {
      const y = Number(year);
      if (!Number.isInteger(y)) return;
      const current = [...this.yoyNormalizedYears];
      const exists = current.includes(y);
      if (exists) {
        if (current.length <= YOY_MIN_YEARS) {
          this.showToast(this.t('yoy.filter.minYears'), 'info');
          return;
        }
        const next = current.filter(item => item !== y).sort((a, b) => b - a);
        this.yoySelectedYears = next;
        this.yoyYear = next[0];
        this.yoyBaseYear = resolveYoYBaseYear(next, this.yoyBaseYear);
      } else {
        if (current.length >= YOY_MAX_YEARS) {
          this.showToast(this.t('yoy.filter.maxYears'), 'warning');
          return;
        }
        const next = [...current, y].sort((a, b) => b - a);
        this.yoySelectedYears = next;
        this.yoyYear = next[0];
        this.yoyBaseYear = resolveYoYBaseYear(next, this.yoyBaseYear);
      }
    },
    resetYoYYearsDefault() {
      const nowYear = new Date().getFullYear();
      this.yoySelectedYears = [nowYear, nowYear - 1];
      this.yoyYear = nowYear;
      this.yoyBaseYear = nowYear - 1;
    },
    setYoYBaseYear(year) {
      this.yoyBaseYear = resolveYoYBaseYear(this.yoyNormalizedYears, year);
    },
    setYoYViewMode(mode) {
      this.yoyViewMode = mode === 'quarterly' ? 'quarterly' : 'monthly';
    },
    getYoYMonthKey(year, month, branchId) {
      return `${Number(year)}-${String(Number(month)).padStart(2, '0')}|${String(branchId || '').trim()}`;
    },
    getYoYManualValue(year, month, branchId) {
      if (!branchId || branchId === YOY_ALL_BRANCHES_ID || !this.yoyManualTotals) return null;
      const key = this.getYoYMonthKey(year, month, branchId);
      if (!Object.prototype.hasOwnProperty.call(this.yoyManualTotals, key)) return null;
      const val = this.yoyManualTotals[key];
      if (val === null || val === undefined || val === '') return null;
      const num = Number(val);
      return (Number.isFinite(num) && num >= 0) ? num : null;
    },
    hasYoYManualTotal(year, month, branchId) {
      const val = this.getYoYManualValue(year, month, branchId);
      return val !== null && val > 0;
    },
    getMonthDailySnapshot(year, month, branchId) {
      const targetYear = Number(year);
      const targetMonth = Number(month);
      const targetBranch = String(branchId || '').trim();
      if (!targetYear || !targetMonth || !targetBranch || !this.daily || typeof this.daily !== 'object') {
        return { total: 0, recordedDays: 0 };
      }
      const prefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}-`;
      const byDate = Object.create(null);
      for (const [k, rec] of Object.entries(this.daily)) {
        if (!rec || typeof rec !== 'object') continue;
        const parsed = parseDailyKey(k);
        if (!parsed) continue;
        if (parsed.branchId !== targetBranch) continue;
        if (!parsed.normDate.startsWith(prefix)) continue;
        byDate[parsed.normDate] = byDate[parsed.normDate]
          ? _mergeTwoDailyRecords(byDate[parsed.normDate], rec)
          : rec;
      }
      let total = 0;
      const dates = Object.keys(byDate);
      for (const dk of dates) {
        total += this.calcDayRecordSales(byDate[dk]);
      }
      return { total, recordedDays: dates.length };
    },
    getMonthCalculatedSales(year, month, branchId) {
      const targetYear = Number(year);
      const targetMonth = Number(month);
      const targetBranch = String(branchId || '').trim();
      if (!targetYear || !targetMonth || !targetBranch || !this.daily || typeof this.daily !== 'object') return 0;
      const prefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}-`;
      const byDate = Object.create(null);
      for (const [k, rec] of Object.entries(this.daily)) {
        if (!rec || typeof rec !== 'object') continue;
        const parsed = parseDailyKey(k);
        if (!parsed) continue;
        if (parsed.branchId !== targetBranch) continue;
        if (!parsed.normDate.startsWith(prefix)) continue;
        byDate[parsed.normDate] = byDate[parsed.normDate]
          ? _mergeTwoDailyRecords(byDate[parsed.normDate], rec)
          : rec;
      }
      let total = 0;
      for (const rec of Object.values(byDate)) {
        total += this.calcDayRecordSales(rec);
      }
      return total;
    },
    getMonthSales(year, month, branchId) {
      if (!branchId) return 0;
      const calculated = this.getMonthCalculatedSales(year, month, branchId);
      const manual = this.getYoYManualValue(year, month, branchId);
      if (manual !== null) {
        if (manual === 0 && calculated > 0) return calculated;
        return manual;
      }
      return calculated;
    },
    openYoYAdjustModal(year) {
      if (!this.canEditYoY || !this.yoyBranchId || this.isYoYAllBranches) return;
      const targetYear = Number(year) || this.yoyEffectiveBaseYear || this.yoyPrimaryYear;
      this.yoyAdjustYear = targetYear;
      this.loadYoYAdjustDraft(targetYear);
      this.showYoYAdjustModal = true;
    },
    closeYoYAdjustModal() {
      this.showYoYAdjustModal = false;
    },
    loadYoYAdjustDraft(year) {
      const y = Number(year) || this.yoyEffectiveBaseYear;
      this.yoyAdjustYear = y;
      const draft = {};
      if (this.yoyBranchId && !this.isYoYAllBranches) {
        for (let m = 1; m <= 12; m++) {
          const val = this.getYoYManualValue(y, m, this.yoyBranchId);
          draft[m] = (val !== null && val > 0) ? String(val) : '';
        }
      }
      this.yoyAdjustDraft = draft;
    },
    saveYoYAdjustments() {
      if (!this.canEditYoY || !this.yoyBranchId || this.isYoYAllBranches) return;
      const y = Number(this.yoyAdjustYear);
      const branchId = String(this.yoyBranchId).trim();
      const nextManual = { ...(this.yoyManualTotals || {}) };
      let changedCount = 0;

      for (let m = 1; m <= 12; m++) {
        const raw = this.yoyAdjustDraft[m];
        const parsed = this.parseYoYInputNumber(raw);
        if (!parsed.valid) {
          this.showToast(this.t('yoy.adjust.invalidMonth', '', { month: this.t('months.' + m) }), 'warning');
          return;
        }
        const key = this.getYoYMonthKey(y, m, branchId);
        const existing = this.getYoYManualValue(y, m, branchId);
        if (parsed.empty) {
          if (Object.prototype.hasOwnProperty.call(nextManual, key) && nextManual[key] !== null) {
            nextManual[key] = null;
            changedCount++;
          }
        } else if (existing === null || Math.abs(parsed.value - existing) > 0.001) {
          nextManual[key] = parsed.value;
          changedCount++;
        }
      }

      if (changedCount === 0) {
        this.showToast(this.t('yoy.adjust.noChanges'), 'info');
        this.showYoYAdjustModal = false;
        return;
      }

      this.yoyManualTotals = nextManual;
      this.persist();
      nextTick(() => this.renderYoYChart());
      const branchObj = (this.branches || []).find(b => b.id === branchId);
      const branchName = branchObj ? branchObj.name : branchId;
      this.logActivity(this.t('log.yoy.edit'), `${branchName} | ${y} (${changedCount})`);
      this.showToast(this.t('yoy.adjust.savedCount', '', { count: changedCount }), 'success');
      this.showYoYAdjustModal = false;
    },
    resetYoYManualTotal(year, monthNum) {
      this.cancelYoYEdit();
      if (!this.canEditYoY || !this.yoyBranchId || this.isYoYAllBranches) return;
      const y = Number(year);
      const m = Number(monthNum);
      const branchId = this.yoyBranchId;
      const key = this.getYoYMonthKey(y, m, branchId);
      if (!this.yoyManualTotals || !Object.prototype.hasOwnProperty.call(this.yoyManualTotals, key)) return;
      this.yoyManualTotals = { ...(this.yoyManualTotals || {}), [key]: null };
      if (this.showYoYAdjustModal && Number(this.yoyAdjustYear) === y) {
        this.yoyAdjustDraft = { ...(this.yoyAdjustDraft || {}), [m]: '' };
      }
      this.persist();
      nextTick(() => this.renderYoYChart());
      const branchObj = (this.branches || []).find(b => b.id === branchId);
      const branchName = branchObj ? branchObj.name : branchId;
      const monthLabel = `${y}-${String(m).padStart(2, '0')}`;
      this.logActivity(this.t('log.yoy.edit'), `${branchName} | ${monthLabel} (reset)`);
      this.showToast(this.t('yoy.compare.cleared'), 'info');
    },
    toggleYoYAnalytics() {
      this.yoyAnalyticsExpanded = !this.yoyAnalyticsExpanded;
    },
    setYoYWhatIf(val) {
      const n = Number(val);
      if (!Number.isFinite(n)) return;
      this.yoyWhatIfPct = Math.min(YOY_WHATIF_MAX, Math.max(YOY_WHATIF_MIN, Math.round(n)));
    },
    resetYoYWhatIf() {
      this.yoyWhatIfPct = 0;
    },
    getYoYNote(year, month, branchId) {
      if (!branchId || branchId === YOY_ALL_BRANCHES_ID || !this.yoyNotes) return '';
      const key = this.getYoYMonthKey(year, month, branchId);
      if (!Object.prototype.hasOwnProperty.call(this.yoyNotes, key)) return '';
      const raw = this.yoyNotes[key];
      if (raw === null || raw === undefined) return '';
      return sanitizeYoYNoteText(raw);
    },
    openYoYNoteModal(monthNum, year) {
      if (!this.yoyBranchId) return;
      const m = Math.min(12, Math.max(1, Number(monthNum) || 1));
      const y = Number(year) || this.yoyPrimaryYear;
      this.yoyNoteMonthNum = m;
      this.yoyNoteYear = y;
      this.loadYoYNoteDraft(y);
      this.showYoYNoteModal = true;
    },
    closeYoYNoteModal() {
      this.showYoYNoteModal = false;
    },
    loadYoYNoteDraft(year) {
      const y = Number(year) || this.yoyPrimaryYear;
      this.yoyNoteYear = y;
      this.yoyNoteDraft = (!this.isYoYAllBranches && this.yoyBranchId)
        ? this.getYoYNote(y, this.yoyNoteMonthNum, this.yoyBranchId)
        : '';
    },
    saveYoYNote() {
      if (!this.canEditYoY || !this.yoyBranchId || this.isYoYAllBranches) return;
      const y = Number(this.yoyNoteYear) || this.yoyPrimaryYear;
      const m = Number(this.yoyNoteMonthNum) || 1;
      const key = this.getYoYMonthKey(y, m, this.yoyBranchId);
      const clean = sanitizeYoYNoteText(this.yoyNoteDraft);
      if (!clean) {
        this.clearYoYNote();
        return;
      }
      this.yoyNotes = { ...(this.yoyNotes || {}), [key]: clean };
      this.persist();
      this.logActivity(this.t('log.yoy.note'), `${this.yoyBranchDisplayName} | ${y}-${String(m).padStart(2, '0')}`);
      this.showToast(this.t('yoy.notes.saved'), 'success');
      this.showYoYNoteModal = false;
    },
    clearYoYNote() {
      if (!this.canEditYoY || !this.yoyBranchId || this.isYoYAllBranches) return;
      const y = Number(this.yoyNoteYear) || this.yoyPrimaryYear;
      const m = Number(this.yoyNoteMonthNum) || 1;
      const key = this.getYoYMonthKey(y, m, this.yoyBranchId);
      if (!this.yoyNotes || !Object.prototype.hasOwnProperty.call(this.yoyNotes, key)) {
        this.yoyNoteDraft = '';
        this.showYoYNoteModal = false;
        return;
      }
      this.yoyNotes = { ...(this.yoyNotes || {}), [key]: null };
      this.yoyNoteDraft = '';
      this.persist();
      this.logActivity(this.t('log.yoy.note'), `${this.yoyBranchDisplayName} | ${y}-${String(m).padStart(2, '0')} (clear)`);
      this.showToast(this.t('yoy.notes.cleared'), 'info');
      this.showYoYNoteModal = false;
    },
    openYoYReportModal() {
      if (!this.yoyBranchId) return;
      this.showYoYReportModal = true;
    },
    closeYoYReportModal() {
      this.showYoYReportModal = false;
    },
    async copyYoYWhatsAppSummary() {
      const text = this.yoyWhatsAppText;
      if (!text) return;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        this.showToast(this.t('yoy.report.copied'), 'success');
      } catch (err) {
        this.showToast(this.t('yoy.report.copyFailed'), 'warning');
      }
    },
    printYoYReportPdf() {
      if (!this.yoyBranchId) return;
      this.vibrate(10);
      this.isPrintingYoYReport = true;
      document.body.classList.add('printing-yoy-report');
      const cleanup = () => {
        this.isPrintingYoYReport = false;
        document.body.classList.remove('printing-yoy-report');
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup, { once: true });
      nextTick(() => {
        setTimeout(() => {
          try {
            window.print();
          } catch (e) {
            console.warn('[YoYReport] window.print failed:', e);
            cleanup();
          }
        }, 120);
      });
    },
    parseYoYInputNumber(rawVal) {
      const normalized = normalizeDigits(String(rawVal ?? ''))
        .replace(/[\u066C,\s]/g, '')
        .replace(/\u066B/g, '.')
        .trim();
      if (normalized === '') {
        return { empty: true, valid: true, value: null };
      }
      if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
        return { empty: false, valid: false, value: NaN };
      }
      const num = Number(normalized);
      if (!Number.isFinite(num) || num < 0 || num > 1e11) {
        return { empty: false, valid: false, value: NaN };
      }
      return { empty: false, valid: true, value: Math.round(num * 100) / 100 };
    },
    isYoYEditing(year, monthNum) {
      return !!(
        this.yoyEditingCell &&
        Number(this.yoyEditingCell.year) === Number(year) &&
        Number(this.yoyEditingCell.monthNum) === Number(monthNum)
      );
    },
    startYoYEdit(year, monthNum, currentVal) {
      if (!this.canEditYoY || !this.yoyBranchId) return;
      if (this.isYoYEditing(year, monthNum)) return;
      // إذا كان هناك حقل آخر مفتوح، اعتمد تعديله أولاً
      if (this.yoyEditingCell && this.yoyEditingCell.year !== null) {
        this.commitYoYEdit();
      }
      const numericCurrent = Number.isFinite(Number(currentVal)) ? Number(currentVal) : 0;
      this._yoyEditFinished = false;
      this.yoyEditingCell = { year: Number(year), monthNum: Number(monthNum) };
      this.yoyEditOriginalValue = numericCurrent;
      this.yoyEditingValue = String(numericCurrent);
      nextTick(() => {
        const refEl = this.$refs.yoyInlineInput;
        const inputEl = Array.isArray(refEl) ? refEl[0] : refEl;
        if (inputEl && typeof inputEl.focus === 'function') {
          inputEl.focus();
          try {
            inputEl.select();
            if (typeof inputEl.setSelectionRange === 'function') {
              inputEl.setSelectionRange(0, String(inputEl.value || '').length);
            }
          } catch (e) {}
        }
      });
    },
    commitYoYEdit() {
      if (this._yoyEditFinished) return;
      if (!this.yoyEditingCell || this.yoyEditingCell.year === null || this.yoyEditingCell.monthNum === null) return;
      this._yoyEditFinished = true;

      const year = Number(this.yoyEditingCell.year);
      const monthNum = Number(this.yoyEditingCell.monthNum);
      const branchId = this.yoyBranchId;
      const rawInput = this.yoyEditingValue;

      this.yoyEditingCell = { year: null, monthNum: null };
      this.yoyEditingValue = '';

      if (!this.canEditYoY || !branchId) return;

      const parsed = this.parseYoYInputNumber(rawInput);
      if (!parsed.valid) {
        this.showToast(this.t('yoy.compare.invalidNumber'), 'warning');
        return;
      }

      const key = this.getYoYMonthKey(year, monthNum, branchId);
      const branchObj = (this.branches || []).find(b => b.id === branchId);
      const branchName = branchObj ? branchObj.name : branchId;
      const monthLabel = `${year}-${String(monthNum).padStart(2, '0')}`;

      if (parsed.empty) {
        if (this.getYoYManualValue(year, monthNum, branchId) !== null) {
          this.yoyManualTotals = { ...(this.yoyManualTotals || {}), [key]: null };
          this.persist();
          nextTick(() => this.renderYoYChart());
          this.logActivity(this.t('log.yoy.edit'), `${branchName} | ${monthLabel} (reset)`);
          this.showToast(this.t('yoy.compare.cleared'), 'info');
        }
        return;
      }

      if (parsed.value === this.yoyEditOriginalValue && this.hasYoYManualTotal(year, monthNum, branchId)) {
        return;
      }
      if (parsed.value === this.yoyEditOriginalValue && !this.hasYoYManualTotal(year, monthNum, branchId)) {
        return;
      }

      this.yoyManualTotals = { ...(this.yoyManualTotals || {}), [key]: parsed.value };
      this.persist();
      nextTick(() => this.renderYoYChart());
      this.logActivity(this.t('log.yoy.edit'), `${branchName} | ${monthLabel} = ${parsed.value}`);
      this.showToast(this.t('yoy.compare.saved'), 'success');
    },
    cancelYoYEdit() {
      this._yoyEditFinished = true;
      this.yoyEditingCell = { year: null, monthNum: null };
      this.yoyEditingValue = '';
      this.yoyEditOriginalValue = 0;
    },

    // ================================================================
    //  ⭐ v24.3.0: تحميل Lazy لمكتبات PDF (jsPDF + AutoTable)
    // ================================================================
    async loadPdfLibs() {
      return await lazyLoadLibrary('pdf');
    },
    async setupArabicPDF() {
      await this.loadPdfLibs();
      if (!window.jspdf || !window.jspdf.jsPDF) {
        this.showToast(this.t('toast.pdf.libFailed'), 'warning');
        return null;
      }
      const fontB64 = await loadArabicFont();
      if (!fontB64) return null;
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      doc.addFileToVFS('Amiri-Regular.ttf', fontB64);
      doc.addFont('Amiri-Regular.ttf', 'Amiri', 'normal');
      doc.setFont('Amiri');
      return doc;
    },
    // ⭐ v23: يستخدم الشعار النشط (المخصص)
    async addLogoToPDF(doc) {
      const logo = await getLogoDataURL(this.activeLogo);
      if (logo) { try { doc.addImage(logo, 'PNG', 105 - 25, 8, 50, 15); } catch (e) {} }
    },
    async exportMonthlyPDF() {
      if (!this.monthlyBranchId) return;
      const b = this.branches.find(x => x.id === this.monthlyBranchId);
      this.showToast(this.t('toast.pdf.preparing'), 'success');
      const doc = await this.setupArabicPDF();
      if (!doc) return;
      await this.addLogoToPDF(doc);
      doc.setFontSize(16);
      doc.text(this.t('pdf.monthly.title', '', { company: this.activeCompanyName }), 105, 32, { align: 'center' });
      doc.setFontSize(11);
      doc.text(this.t('pdf.monthly.branchMonth', '', { name: b.name, month: this.monthlyMonth }), 105, 40, { align: 'center' });
      const s = this.monthlySummary;
      let y = 52;
      doc.setFontSize(10);
      const kpis = [
        [this.t('report.kpi.baseTarget'), this.formatNum(this.monthlyBaseTarget)],
        [this.t('report.kpi.heroesTarget'), this.formatNum(this.monthlyHeroesTarget)],
        [this.t('report.kpi.championsTarget'), this.formatNum(this.monthlyChampionsTarget)],
        [this.t('report.kpi.totalSales'), this.formatNum(s.totalSales)],
        [this.t('report.col.basePct'), s.basePct.toFixed(1) + '%'],
        [this.t('report.col.heroesPct'), s.heroesPct.toFixed(1) + '%'],
        [this.t('report.col.championsPct'), s.championsPct.toFixed(1) + '%'],
      ];
      kpis.forEach(([k, v]) => { doc.text(`${k}: ${v}`, 190, y, { align: 'right' }); y += 6; });
      const rows = this.monthlyDays.map(d => [d.date.slice(5), d.dayName, this.formatNum(d.sales),
        this.formatNum(d.baseTarget), this.formatNum(d.heroesTarget), this.formatNum(d.championsTarget),
        d.basePct.toFixed(0) + '%', d.heroesPct.toFixed(0) + '%', d.championsPct.toFixed(0) + '%', this.formatNum(d.cumulative)]);
      doc.autoTable({
        startY: y + 3,
        head: [[this.t('report.col.date'), this.t('report.col.day'), this.t('report.col.sales'), this.t('report.col.base'), this.t('report.col.heroes'), this.t('report.col.champions'), this.t('report.col.basePctShort'), this.t('report.col.heroesPctShort'), this.t('report.col.championsPctShort'), this.t('report.col.cumulative')]],
        body: rows, theme: 'grid',
        styles: { font: 'Amiri', fontSize: 7.5, halign: 'right', cellPadding: 1.1 },
        headStyles: { fillColor: [30, 58, 95], textColor: [230, 192, 116], font: 'Amiri' },
        rtl: true,
      });
      doc.save(`${this.activeCompanyName}_Monthly_${b.code}_${this.monthlyMonth}.pdf`);
      this.showToast(this.t('toast.pdf.exported'), 'success');
    },
    // ================================================================
    //  ⭐ v22/v23: تصدير Excel احترافي - التقرير اليومي
    //  الإصلاح: استخدام window.XLSX (بدل XLSXStyle)
    // ================================================================
    async exportDailyExcel() {
      if (!this.selectedBranch) return;
      this.showToast(this.t('toast.excel.preparing'), 'success');
      const loaded = await this.loadXlsxStyleLib();
      if (!loaded) {
        this.showToast(this.t('toast.excel.libFailed'), 'warning');
        this.exportDailyCSV();
        return;
      }
      try {
        const XLSX = window.XLSX;
        const styles = this.getExcelStyles();
        const branch = this.selectedBranch;
        const dayName = this.dayNameOfSelectedDate;

        const wsData = [];
        const merges = [];
        const rowHeights = [];

        wsData.push(['']);
        rowHeights.push({ hpt: 8 });

        wsData.push(['', '', this.t('excel.daily.title', '', { branch: branch.name }), '', '', '', '', '', '', '', '']);
        merges.push({ s: { r: 1, c: 2 }, e: { r: 1, c: 6 } });
        rowHeights.push({ hpt: 32 });

        wsData.push(['', '', `${this.t('excel.code')}: ${branch.code}`, `${this.t('excel.date')}: ${this.selectedDate}`, `${this.t('excel.day')}: ${dayName}`, '', '', '', '', '', '']);
        merges.push({ s: { r: 2, c: 2 }, e: { r: 2, c: 3 } });
        merges.push({ s: { r: 2, c: 4 }, e: { r: 2, c: 6 } });
        rowHeights.push({ hpt: 24 });

        wsData.push(['']);
        rowHeights.push({ hpt: 8 });

        wsData.push(['', this.t('excel.daily.kpi.totalSales'), this.branchSales, '', this.t('excel.daily.kpi.baseTarget'), this.dayData.baseTarget || 0, this.basePct / 100, '', '', '', '']);
        wsData.push(['', this.t('excel.daily.kpi.heroesTarget'), this.dayData.heroesTarget || 0, '', this.t('excel.daily.kpi.heroesPct'), this.heroesPct / 100, '', '', '', '', '']);
        wsData.push(['', this.t('excel.daily.kpi.championsTarget'), this.dayData.championsTarget || 0, '', this.t('excel.daily.kpi.championsPct'), this.championsPct / 100, '', '', '', '', '']);
        wsData.push(['', this.t('excel.daily.kpi.invoices'), this.branchInvoices, '', this.t('excel.daily.kpi.pieces'), this.branchPieces, '', '', '', '', '']);
        wsData.push(['', this.t('excel.daily.kpi.upt'), this.branchUPT, '', this.t('excel.daily.kpi.atv'), this.branchATV, '', '', '', '', '']);
        wsData.push(['', this.t('excel.daily.kpi.attendance'), `${this.presentCount} / ${this.branchStaff.length}`, '', '', '', '', '', '', '', '']);
        rowHeights.push({ hpt: 22 }, { hpt: 22 }, { hpt: 22 }, { hpt: 22 }, { hpt: 22 }, { hpt: 22 });

        wsData.push(['']);
        rowHeights.push({ hpt: 12 });

        const headerRowIdx = wsData.length;
        wsData.push([
          this.t('excel.daily.col.num'),
          this.t('excel.daily.col.employee'),
          this.t('excel.daily.col.jobTitle'),
          this.t('excel.daily.col.attendance'),
          this.t('excel.daily.col.target'),
          this.t('excel.daily.col.heroesTarget'),
          this.t('excel.daily.col.championsTarget'),
          this.t('excel.daily.col.sales'),
          this.t('excel.daily.col.basePct'),
          this.t('excel.daily.col.heroesPct'),
          this.t('excel.daily.col.championsPct'),
        ]);
        rowHeights.push({ hpt: 28 });

        let totalTarget = 0, totalHeroes = 0, totalChampions = 0, totalSales = 0, presentCount = 0;
        this.staffRowsComputed.forEach((s, idx) => {
          if (s.present) {
            totalTarget += s.target;
            totalHeroes += s.heroesTarget;
            totalChampions += s.championsTarget;
            presentCount++;
          }
          totalSales += s.sales;
          wsData.push([
            idx + 1, s.name, s.jobTitle || '-', s.present ? this.t('excel.daily.row.present') : this.t('excel.daily.row.absent'),
            s.target || 0, s.heroesTarget || 0, s.championsTarget || 0, s.sales || 0,
            s.pct / 100, s.heroesPct / 100, s.championsPct / 100,
          ]);
          rowHeights.push({ hpt: 20 });
        });

        const totalRowIdx = wsData.length;
        wsData.push([
          '', this.t('excel.daily.col.total'), this.t('excel.daily.col.presentCount', '', { count: presentCount }), '',
          totalTarget, totalHeroes, totalChampions, totalSales,
          totalTarget > 0 ? totalSales / totalTarget : 0,
          totalHeroes > 0 ? totalSales / totalHeroes : 0,
          totalChampions > 0 ? totalSales / totalChampions : 0,
        ]);
        rowHeights.push({ hpt: 26 });

        const ws = XLSX.utils.aoa_to_sheet(wsData);
        ws['!merges'] = merges;
        ws['!cols'] = [
          { wch: 5 }, { wch: 22 }, { wch: 18 }, { wch: 10 },
          { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
        ];
        ws['!rows'] = rowHeights;

        const range = XLSX.utils.decode_range(ws['!ref']);
        for (let R = range.s.r; R <= range.e.r; R++) {
          for (let C = range.s.c; C <= range.e.c; C++) {
            const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws[cellAddr]) ws[cellAddr] = { v: '', t: 's' };

            if (R === 1 && C >= 2 && C <= 6) {
              ws[cellAddr].s = styles.title;
            } else if (R === 2 && C >= 2 && C <= 6) {
              ws[cellAddr].s = {
                font: { sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
                alignment: { horizontal: 'center', vertical: 'center' },
                fill: { fgColor: { rgb: 'F3F4F6' } },
              };
            } else if (R >= 4 && R <= 9) {
              ws[cellAddr].s = {
                font: { bold: true, sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
                alignment: { horizontal: 'center', vertical: 'center' },
                fill: { fgColor: { rgb: R % 2 === 0 ? 'FEF9E7' : 'FFFFFF' } },
                border: {
                  top: { style: 'thin', color: { rgb: 'D4A84B' } },
                  bottom: { style: 'thin', color: { rgb: 'D4A84B' } },
                  left: { style: 'thin', color: { rgb: 'D4A84B' } },
                  right: { style: 'thin', color: { rgb: 'D4A84B' } },
                },
              };
              if (R === 4) {
                if (C === 2 || C === 5) ws[cellAddr].z = '#,##0 "⃁"';
                else if (C === 6) ws[cellAddr].z = '0.0%';
              } else if (R === 5 || R === 6) {
                if (C === 2) ws[cellAddr].z = '#,##0 "⃁"';
                else if (C === 5) ws[cellAddr].z = '0.0%';
              } else if (R === 7) {
                if (C === 2 || C === 5) ws[cellAddr].z = '#,##0';
              } else if (R === 8) {
                if (C === 2) ws[cellAddr].z = '0.00';
                else if (C === 5) ws[cellAddr].z = '#,##0 "⃁"';
              }
            } else if (R === headerRowIdx) {
              ws[cellAddr].s = styles.header;
            } else if (R > headerRowIdx && R < totalRowIdx) {
              const col = C;
              if (col === 8 || col === 9 || col === 10) {
                const pct = (ws[cellAddr].v || 0) * 100;
                ws[cellAddr].s = this.getPctStyle(pct);
                ws[cellAddr].z = '0.0%';
              } else if (col >= 4 && col <= 7) {
                ws[cellAddr].s = styles.number;
                ws[cellAddr].z = '#,##0 "⃁"';
              } else {
                ws[cellAddr].s = col === 1 || col === 2 ? styles.cellRight : styles.cell;
              }
            } else if (R === totalRowIdx) {
              ws[cellAddr].s = styles.total;
              if (C === 8 || C === 9 || C === 10) ws[cellAddr].z = '0.0%';
              else if (C >= 4 && C <= 7) ws[cellAddr].z = '#,##0 "⃁"';
            }
          }
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, this.t('excel.daily.sheetName'));
        this.saveXlsxWorkbook(wb, `${this.activeCompanyName}_${branch.code}_${this.selectedDate}.xlsx`);
        this.showToast(this.t('toast.excel.exported'), 'success');
        this.logActivity(this.t('log.excel.daily'), `${branch.name}`);
      } catch (e) {
        console.error('[Excel] Daily export failed:', e);
        this.showToast(this.t('toast.excel.failed'), 'error');
      }
    },

    exportDailyCSV() {
      if (!this.selectedBranch) return;
      const b = this.selectedBranch;
      const lines = [this.t('csv.daily.title', '', { branch: b.name, date: this.selectedDate }), ''];
      lines.push([this.t('report.col.employee'), this.t('report.col.jobTitle'), this.t('report.col.attendance'), this.t('report.col.target'), this.t('report.col.heroesTarget'), this.t('report.col.championsTarget'), this.t('report.col.sales'), this.t('report.col.basePct'), this.t('report.col.heroesPct'), this.t('report.col.championsPct')].join(','));
      this.staffRowsComputed.forEach(s => lines.push([
        s.name, s.jobTitle || '-', s.present ? this.t('report.present') : this.t('report.absent'),
        s.target || 0, s.heroesTarget || 0, s.championsTarget || 0, s.sales || 0,
        s.pct.toFixed(0) + '%', s.heroesPct.toFixed(0) + '%', s.championsPct.toFixed(0) + '%',
      ].join(',')));
      lines.push('');
      lines.push(`${this.t('csv.totalSalesLine')},${this.branchSales}`);
      lines.push(`${this.t('csv.baseLine')},${this.dayData.baseTarget}`);
      lines.push(`${this.t('csv.heroesLine')},${this.dayData.heroesTarget}`);
      lines.push(`${this.t('csv.championsLine')},${this.dayData.championsTarget || 0}`);
      lines.push(`${this.t('csv.basePctLine')},${this.basePct.toFixed(1)}%`);
      lines.push(`${this.t('csv.heroesPctLine')},${this.heroesPct.toFixed(1)}%`);
      lines.push(`${this.t('csv.championsPctLine')},${this.championsPct.toFixed(1)}%`);
      lines.push(`${this.t('csv.invoicesLine')},${this.branchInvoices}`);
      lines.push(`${this.t('csv.piecesLine')},${this.branchPieces}`);
      lines.push(`${this.t('csv.uptLine')},${this.branchUPT.toFixed(2)}`);
      lines.push(`${this.t('csv.atvLine')},${this.branchATV.toFixed(2)}`);
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeCompanyName}_${b.code}_${this.selectedDate}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.csv.exported'), 'success');
    },
    // ================================================================
    //  ⭐ v22/v23: تصدير Excel احترافي - التقرير الشهري
    // ================================================================
    async exportMonthlyExcel() {
      if (!this.monthlyBranchId) return;
      this.showToast(this.t('toast.excel.preparingMulti'), 'success');
      const loaded = await this.loadXlsxStyleLib();
      if (!loaded) {
        this.showToast(this.t('toast.excel.libFailed'), 'warning');
        this.exportMonthlyCSV();
        return;
      }
      try {
        const XLSX = window.XLSX;
        const styles = this.getExcelStyles();
        const branch = this.branches.find(x => x.id === this.monthlyBranchId);
        const month = this.monthlyMonth;
        const wb = XLSX.utils.book_new();

        // الشيت 1: ملخص
        const summaryData = [];
        const summaryMerges = [];
        summaryData.push(['']);
        summaryData.push(['', '', this.t('excel.monthly.title', '', { month, branch: branch.name }), '', '', '']);
        summaryMerges.push({ s: { r: 1, c: 2 }, e: { r: 1, c: 4 } });
        summaryData.push(['']);
        summaryData.push(['', this.t('excel.monthly.kpi.totalSales'), this.monthlySummary.totalSales, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.baseTarget'), this.monthlyBaseTarget, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.heroesTarget'), this.monthlyHeroesTarget, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.championsTarget'), this.monthlyChampionsTarget, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.basePct'), this.monthlySummary.basePct / 100, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.heroesPct'), this.monthlySummary.heroesPct / 100, '', '', '']);
        summaryData.push(['', this.t('excel.monthly.kpi.championsPct'), this.monthlySummary.championsPct / 100, '', '', '']);
        const daysEnteredRowIdx = summaryData.length;
        summaryData.push(['', this.t('excel.monthly.kpi.daysEntered'), `${this.monthlyDaysWithSales} / ${this.monthlyDays.length}`, '', '', '']);
        const f = this.monthlyForecast;
        if (f.available) {
          summaryData.push(['']);
          summaryData.push(['', this.t('excel.monthly.forecast.title'), '', '', '', '']);
          summaryData.push(['', this.t('excel.monthly.forecast.expected'), f.forecastSales, '', '', '']);
          summaryData.push(['', this.t('excel.monthly.forecast.expectedPct'), f.forecastPct / 100, '', '', '']);
          summaryData.push(['', this.t('excel.monthly.forecast.requiredDaily'), f.requiredDaily, '', '', '']);
        }
        const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
        wsSummary['!merges'] = summaryMerges;
        wsSummary['!cols'] = [{ wch: 5 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }];

        const summaryRange = XLSX.utils.decode_range(wsSummary['!ref']);
        for (let R = 0; R <= summaryRange.e.r; R++) {
          for (let C = 0; C <= summaryRange.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!wsSummary[addr]) wsSummary[addr] = { v: '', t: 's' };
            if (R === 1 && C >= 2 && C <= 4) {
              wsSummary[addr].s = styles.title;
            } else if (R === 3 || R === daysEnteredRowIdx) {
              if (C === 1) {
                wsSummary[addr].s = {
                  font: { bold: true, sz: 13, color: { rgb: 'FFFFFF' }, name: 'Calibri' },
                  fill: { fgColor: { rgb: 'D4A84B' } },
                  alignment: { horizontal: 'right', vertical: 'center' },
                };
              } else if (C === 2) {
                wsSummary[addr].s = {
                  font: { bold: true, sz: 16, color: { rgb: '0B1220' }, name: 'Calibri' },
                  fill: { fgColor: { rgb: 'FEF3C7' } },
                  alignment: { horizontal: 'center', vertical: 'center' },
                  numFmt: '#,##0',
                };
              }
            } else if (R > 1 && R < summaryData.length) {
              if (C === 1) {
                wsSummary[addr].s = {
                  font: { bold: true, sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
                  alignment: { horizontal: 'right', vertical: 'center' },
                  fill: { fgColor: { rgb: 'F9FAFB' } },
                };
              } else if (C === 2) {
                wsSummary[addr].s = {
                  font: { sz: 12, color: { rgb: '1E3A5F' }, name: 'Calibri', bold: true },
                  alignment: { horizontal: 'center', vertical: 'center' },
                  numFmt: (R === 7 || R === 8 || R === 9) ? '0.0%' : '#,##0.00',
                };
              }
            }
          }
        }
        XLSX.utils.book_append_sheet(wb, wsSummary, this.t('excel.monthly.summarySheet'));
        // الشيت 2: تفصيل يوم بيوم
        const daysData = [];
        daysData.push(['']);
        daysData.push(['', this.t('excel.monthly.days.title'), '', '', '', '', '', '', '', '']);
        daysData.push(['']);
        daysData.push([
          this.t('excel.monthly.days.col.date'),
          this.t('excel.monthly.days.col.day'),
          this.t('excel.monthly.days.col.baseTarget'),
          this.t('excel.monthly.days.col.heroesTarget'),
          this.t('excel.monthly.days.col.championsTarget'),
          this.t('excel.monthly.days.col.sales'),
          this.t('excel.monthly.days.col.basePct'),
          this.t('excel.monthly.days.col.heroesPct'),
          this.t('excel.monthly.days.col.championsPct'),
          this.t('excel.monthly.days.col.cumulative'),
        ]);
        let cumulative = 0;
        this.monthlyDays.forEach(d => {
          cumulative += d.sales;
          daysData.push([
            d.date, d.dayName, d.baseTarget || 0, d.heroesTarget || 0, d.championsTarget || 0, d.sales || 0,
            d.baseTarget > 0 ? d.sales / d.baseTarget : 0,
            d.heroesTarget > 0 ? d.sales / d.heroesTarget : 0,
            d.championsTarget > 0 ? d.sales / d.championsTarget : 0,
            cumulative,
          ]);
        });
        const wsDays = XLSX.utils.aoa_to_sheet(daysData);
        wsDays['!cols'] = [
          { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 },
          { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
        ];
        wsDays['!merges'] = [{ s: { r: 1, c: 1 }, e: { r: 1, c: 8 } }];

        const daysRange = XLSX.utils.decode_range(wsDays['!ref']);
        for (let R = 0; R <= daysRange.e.r; R++) {
          for (let C = 0; C <= daysRange.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!wsDays[addr]) wsDays[addr] = { v: '', t: 's' };
            if (R === 1) wsDays[addr].s = styles.subtitle;
            else if (R === 3) wsDays[addr].s = styles.header;
            else if (R > 3) {
              if (C === 6 || C === 7 || C === 8) {
                const pct = (wsDays[addr].v || 0) * 100;
                wsDays[addr].s = this.getPctStyle(pct);
                wsDays[addr].z = '0.0%';
              } else if (C === 2 || C === 3 || C === 4 || C === 5 || C === 9) wsDays[addr].s = styles.number;
              else wsDays[addr].s = styles.cell;
            }
          }
        }

        XLSX.utils.book_append_sheet(wb, wsDays, this.t('excel.monthly.daysSheet'));

        this.saveXlsxWorkbook(wb, `${this.activeCompanyName}_Monthly_${branch.code}_${month}.xlsx`);
        this.showToast(this.t('toast.excel.exportedSheets', '', { count: wb.SheetNames.length }), 'success');
        this.logActivity(this.t('log.excel.monthly'), `${branch.name} - ${month}`);
      } catch (e) {
        console.error('[Excel] Monthly export failed:', e);
        this.showToast(this.t('toast.excel.failed'), 'error');
      }
    },
    exportMonthlyCSV() {
      if (!this.monthlyBranchId) return;
      const b = this.branches.find(x => x.id === this.monthlyBranchId);
      const lines = [this.t('csv.monthly.title', '', { branch: b.name, month: this.monthlyMonth }), ''];
      lines.push(`${this.t('report.kpi.baseTarget')},${this.monthlyBaseTarget}`);
      lines.push(`${this.t('report.kpi.heroesTarget')},${this.monthlyHeroesTarget}`);
      lines.push(`${this.t('report.kpi.championsTarget')},${this.monthlyChampionsTarget}`);
      lines.push(`${this.t('report.kpi.totalSales')},${this.monthlySummary.totalSales}`, '');
      lines.push([this.t('report.col.date'), this.t('report.col.day'), this.t('report.col.sales'), this.t('report.col.base'), this.t('report.col.heroes'), this.t('report.col.champions'), this.t('report.col.basePct'), this.t('report.col.heroesPct'), this.t('report.col.championsPct'), this.t('report.col.cumulative')].join(','));
      this.monthlyDays.forEach(d => lines.push([
        d.date, d.dayName, d.sales, d.baseTarget, d.heroesTarget, d.championsTarget,
        d.basePct.toFixed(0) + '%', d.heroesPct.toFixed(0) + '%', d.championsPct.toFixed(0) + '%', d.cumulative,
      ].join(',')));
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.activeCompanyName}_Monthly_${b.code}_${this.monthlyMonth}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.csv.exported'), 'success');
    },
    // ================================================================
    //  ⭐ v22/v23: تصدير ترتيب الفروع Excel
    // ================================================================
    async exportLeaderboardExcel() {
      this.showToast(this.t('toast.excel.preparing'), 'success');
      const loaded = await this.loadXlsxStyleLib();
      if (!loaded) { this.showToast(this.t('toast.excel.libFailedShort'), 'warning'); return; }
      try {
        const XLSX = window.XLSX;
        const styles = this.getExcelStyles();
        const data = [];
        data.push(['']);
        data.push(['', this.t('excel.leaderboard.title'), '', '', '', '', '', '', '']);
        data.push(['', `${this.t('excel.date')}: ${this.selectedDate}`, '', '', '', '', '', '', '']);
        data.push(['']);
        data.push([
          this.t('excel.leaderboard.col.num'),
          this.t('excel.leaderboard.col.branch'),
          this.t('excel.leaderboard.col.sales'),
          this.t('excel.leaderboard.col.target'),
          this.t('excel.leaderboard.col.heroesTarget'),
          this.t('excel.leaderboard.col.championsTarget'),
          this.t('excel.leaderboard.col.basePct'),
          this.t('excel.leaderboard.col.heroesPct'),
          this.t('excel.leaderboard.col.championsPct'),
        ]);
        this.branchLeaderboard.forEach((row, idx) => {
          data.push([
            idx + 1, row.name, row.sales, row.baseTarget, row.heroesTarget, row.championsTarget,
            row.basePct / 100, row.heroesPct / 100, row.championsPct / 100,
          ]);
        });
        const ws = XLSX.utils.aoa_to_sheet(data);
        ws['!cols'] = [{ wch: 5 }, { wch: 25 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
        ws['!merges'] = [
          { s: { r: 1, c: 1 }, e: { r: 1, c: 5 } },
          { s: { r: 2, c: 1 }, e: { r: 2, c: 5 } },
        ];
        const range = XLSX.utils.decode_range(ws['!ref']);
        for (let R = 0; R <= range.e.r; R++) {
          for (let C = 0; C <= range.e.c; C++) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            if (!ws[addr]) ws[addr] = { v: '', t: 's' };
            if (R === 1 && C >= 1 && C <= 5) ws[addr].s = styles.title;
            else if (R === 2 && C >= 1 && C <= 5) {
              ws[addr].s = {
                font: { sz: 11, color: { rgb: '0B1220' }, name: 'Calibri' },
                alignment: { horizontal: 'center', vertical: 'center' },
                fill: { fgColor: { rgb: 'F3F4F6' } },
              };
            } else if (R === 4) ws[addr].s = styles.header;
            else if (R > 4) {
              if (C === 6 || C === 7 || C === 8) {
                const pct = (ws[addr].v || 0) * 100;
                ws[addr].s = this.getPctStyle(pct);
                ws[addr].z = '0.0%';
              } else if (C >= 2 && C <= 5) ws[addr].s = styles.number;
              else if (C === 1) ws[addr].s = styles.cellRight;
              else ws[addr].s = styles.cell;
            }
          }
        }
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, this.t('excel.leaderboard.sheetName'));
        this.saveXlsxWorkbook(wb, `${this.activeCompanyName}_Leaderboard_${this.selectedDate}.xlsx`);
        this.showToast(this.t('toast.excel.leaderboardExported'), 'success');
      } catch (e) {
        console.error('[Excel] Leaderboard export failed:', e);
        this.showToast(this.t('toast.excel.failed'), 'error');
      }
    },

    exportYoYCSV() {
      if (!this.yoyBranchId) return;
      const years = this.yoyNormalizedYears;
      const primaryYear = this.yoyPrimaryYear;
      const baseYear = this.yoyEffectiveBaseYear;
      const b = this.isYoYAllBranches ? null : this.branches.find(x => x.id === this.yoyBranchId);
      const branchLabel = b ? b.name : this.t('csv.yoy.allBranches');
      const branchCode = b ? b.code : 'ALL';
      const periodCol = this.yoyViewMode === 'quarterly' ? this.t('csv.yoy.colQuarter') : this.t('csv.yoy.colMonth');
      const lines = [this.t('csv.yoy.title', '', { branch: branchLabel, current: primaryYear, previous: baseYear }), ''];
      lines.push([periodCol, ...years.map(String), this.t('csv.yoy.colDiff'), this.t('csv.yoy.colGrowth')].join(','));
      this.yoyActiveRows.forEach(row => lines.push([
        row.periodTitle,
        ...years.map(y => row.valuesByYear?.[y] || 0),
        row.diff,
        row.hasBase ? row.growth.toFixed(1) : '',
      ].join(',')));
      lines.push('');
      for (const y of years) {
        lines.push(`${this.t('csv.yoy.totalCurrent', '', { year: y })},${this.yoyYearTotals[y] || 0}`);
      }
      lines.push(`${this.t('csv.yoy.growthLine')},${this.yoyTotalPrevious > 0 ? this.yoyGrowth.toFixed(1) + '%' : ''}`);
      if (this.yoyYtdComparison) {
        const ytd = this.yoyYtdComparison;
        lines.push('');
        lines.push(this.t('csv.yoy.ytdLine', '', { date: ytd.dateLabel }));
        lines.push(`${ytd.currentYear},${ytd.currentTotal}`);
        lines.push(`${ytd.baseYear},${ytd.baseTotal}`);
        lines.push(`${this.t('csv.yoy.growthLine')},${ytd.hasBase ? ytd.growth.toFixed(1) + '%' : ''}`);
      }
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `YoY_${branchCode}_${years.join('-')}_${this.yoyViewMode}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.csv.exported'), 'success');
    },
    // ================================================================
    //  Backup
    // ================================================================
    exportBackup() {
      const data = {
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        branches: this.branches, staff: this.staff, daily: this.daily,
        monthlyTargets: this.monthlyTargets,
        monthlyHeroesTargets: this.monthlyHeroesTargets,
        monthlyChampionsTargets: this.monthlyChampionsTargets,
        yoyManualTotals: this.yoyManualTotals,
        yoyNotes: this.yoyNotes,
        attendance: this.attendance, activityLog: this.activityLog,
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `samx_backup_${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.backup.exported'), 'success');
      this.logActivity(this.t('log.backup.export'), 'JSON');
    },
    importBackup(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = ev => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!data.branches) throw new Error('invalid file');
          if (!confirm(this.t('confirm.importBackup'))) return;
          this.saveAutoBackup();
          this.branches = data.branches || [];
          this.staff = data.staff || [];
          this.daily = data.daily || {};
          this.monthlyTargets = data.monthlyTargets || {};
          this.monthlyHeroesTargets = data.monthlyHeroesTargets || {};
          this.monthlyChampionsTargets = data.monthlyChampionsTargets || {};
          this.yoyManualTotals = data.yoyManualTotals || {};
          this.yoyNotes = data.yoyNotes || {};
          this.attendance = data.attendance || {};
          this.normalizeAllDailyRecords();
          this.persist();
          this.showToast(this.t('toast.backup.imported'), 'success');
          this.showBackupModal = false;
          this.logActivity(this.t('log.backup.import'), `${this.branches.length} فرع، ${this.staff.length} موظف`);
        } catch (err) { alert('خطأ: ' + err.message); }
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    async clearAll() {
      if (!this.currentUser || this.currentUser.role !== 'admin') {
        this.showToast(this.t('backup.clearAdminOnly'), 'error');
        return;
      }
      const ok1 = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('confirm.clearAllData'),
        tone: 'danger',
        confirmText: this.t('confirmModal.confirmBtn'),
      });
      if (!ok1) return;
      const ok2 = await this.openConfirmModal({
        title: this.t('confirmModal.titleDanger'),
        message: this.t('confirm.clearAllDataFinal'),
        tone: 'danger',
        confirmText: this.t('confirmModal.deleteBtn'),
      });
      if (!ok2) return;
      this.saveAutoBackup();
      this.branches = [];
      this.staff = [];
      this.daily = {};
      this.monthlyTargets = {};
      this.monthlyHeroesTargets = {};
      this.monthlyChampionsTargets = {};
      this.yoyManualTotals = {};
      this.yoyNotes = {};
      this.attendance = {};
      this.persist();
      this.getDB().then(sdb => {
        if (sdb && sdb.clearAllDatabase) sdb.clearAllDatabase();
      }).catch(() => {});
      this.showToast(this.t('toast.backup.cleared'), 'success');
      this.showBackupModal = false;
      this.logActivity(this.t('log.clearAll'), '');
    },

    // ================================================================
    //  Setup Wizard
    // ================================================================
    checkSetupWizard() {
      try {
        // ⭐ v23.23 (الخيار 1): إيقاف الظهور الإجباري التلقائي للمعالج عند فتح التطبيق
        // لتمكين المستخدمين من تسجيل الدخول والمزامنة السحابية فوراً دون اعتراض على الجوالات
        // مع بقاء كافة إعدادات الهوية والمنشأة والفروع متاحة ومحفوظة 100% في صفحة الإعدادات
        this.setupWizard.isFirstRun = false;
        this.setupWizard.active = false;
        const setupDone = localStorage.getItem('samx_setup_done');
        if (setupDone !== 'true') {
          localStorage.setItem('samx_setup_done', 'true');
        }
      } catch (e) {
        console.warn('[SetupWizard] Check failed:', e);
      }
    },
    openSetupWizard() {
      this.setupWizard.active = true;
      this.setupWizard.step = 0;
      this.setupWizardForm.companyName = this.branding.companyName || '';
      this.setupWizardForm.companyDesc = this.branding.companyDesc || '';
      this.setupWizardForm.logoDataURL = this.branding.logoDataURL || null;
      this.setupWizardForm.sector = this.branding.sectorTemplate || 'general';
      this.setupWizardForm.branchCode = 'BR-001';
      this.setupWizardForm.branchName = '';
    },
    nextSetupStep() {
      if (!this.canProceedSetup) { this.showToast(this.t('toast.setup.incomplete'), 'warning'); return; }
      if (this.setupWizard.step < 4) this.setupWizard.step++;
    },
    prevSetupStep() {
      if (this.setupWizard.step > 0) this.setupWizard.step--;
    },
    skipSetupStep() {
      if (this.setupWizard.step === 1 && !this.setupWizardForm.companyName.trim()) this.setupWizardForm.companyName = 'شركتي';
      if (this.setupWizard.step === 3 && (!this.setupWizardForm.branchCode.trim() || !this.setupWizardForm.branchName.trim())) {
        this.setupWizardForm.branchCode = 'BR-001';
        this.setupWizardForm.branchName = 'الفرع الرئيسي';
      }
      if (this.setupWizard.step < 4) this.setupWizard.step++;
    },
    handleSetupLogoUpload(event) {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 500 * 1024) {
        alert(this.t('alert.logo.sizeTooLarge'));
        event.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = e => {
        this.setupWizardForm.logoDataURL = e.target.result;
        this.showToast(this.t('toast.setup.logoUploaded'), 'success');
      };
      reader.readAsDataURL(file);
      event.target.value = '';
    },
    removeSetupLogo() { this.setupWizardForm.logoDataURL = null; },
    selectSetupSector(sectorId) { this.setupWizardForm.sector = sectorId; },
    completeSetupWizard() {
      try {
        this.branding.companyName = this.setupWizardForm.companyName.trim() || 'شركتي';
        this.branding.companyDesc = this.setupWizardForm.companyDesc.trim() || 'إدارة المبيعات';
        this.branding.copyrightText = `© ${new Date().getFullYear()} ${this.branding.companyName}`;
        this.branding.logoDataURL = this.setupWizardForm.logoDataURL;
        this.branding.sectorTemplate = this.setupWizardForm.sector;

        const template = this.sectorTemplates.find(t => t.id === this.setupWizardForm.sector);
        if (template && template.labels) this.branding.labels = { ...template.labels };

        this.persistBranding();

        if (this.setupWizardForm.branchName.trim()) {
          const exists = this.branches.some(b =>
            b.code.toLowerCase() === this.setupWizardForm.branchCode.trim().toLowerCase()
          );
          if (!exists) {
            this.branches.push({
              id: this.uid(),
              name: this.setupWizardForm.branchName.trim(),
              code: this.setupWizardForm.branchCode.trim(),
            });
            this.logActivity(this.t('log.setup.branchAdded'), this.setupWizardForm.branchName);
          }
        }

        this.setDefaultSelections();
        this.schedulePersist();
        localStorage.setItem('samx_setup_done', 'true');
        this.setupWizard.isFirstRun = false;
        this.setupWizard.active = false;
        this.showToast(this.t('toast.setup.completed'), 'success');
        this.logActivity(this.t('log.setup.completed'), this.branding.companyName);
      } catch (e) {
        console.error('[SetupWizard] Complete failed:', e);
        alert(this.t('alert.setup.completeError', '', { error: e.message }));
      }
    },
    restartSetupWizard() {
      if (!confirm(this.t('confirm.restartWizard'))) return;
      this.openSetupWizard();
    },

    // ================================================================
    //  White-Label: التخصيص
    // ================================================================
    loadBranding() {
      try {
        const stored = localStorage.getItem('samx_branding');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === 'object') {
            this.branding = {
              ...this.branding,
              ...parsed,
              labels: { ...this.branding.labels, ...(parsed.labels || {}) },
            };
          }
        }
      } catch (e) { console.error('[Branding] Load failed:', e); }
      this.brandingForm = {
        companyName: this.branding.companyName,
        companyDesc: this.branding.companyDesc,
        copyrightText: this.branding.copyrightText,
      };
    },
    persistBranding() {
      try { localStorage.setItem('samx_branding', JSON.stringify(this.branding)); }
      catch (e) { console.error('[Branding] Save failed:', e); }
      this.updateDocumentTitle();
      this.triggerCloudSyncDebounced();
    },
    saveBranding() {
      if (this.brandingForm.companyName) this.branding.companyName = this.brandingForm.companyName.trim();
      if (this.brandingForm.companyDesc) this.branding.companyDesc = this.brandingForm.companyDesc.trim();
      if (this.brandingForm.copyrightText) this.branding.copyrightText = this.brandingForm.copyrightText.trim();
      this.persistBranding();
      this.showToast(this.t('toast.branding.saved'), 'success');
      this.logActivity(this.t('log.branding.edit'), this.t('log.branding.edited'));
    },
    triggerLogoUpload() {
      if (this.$refs.logoInput) this.$refs.logoInput.click();
    },
    handleLogoUpload(event) {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 500 * 1024) {
        alert(this.t('alert.logo.sizeTooLarge'));
        event.target.value = '';
        return;
      }
      const validTypes = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
      if (!validTypes.includes(file.type)) {
        alert(this.t('alert.logo.unsupportedFormat'));
        event.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = e => {
        this.branding.logoDataURL = e.target.result;
        this.persistBranding();
        this.showToast(this.t('toast.branding.logoUploaded'), 'success');
        this.logActivity(this.t('log.branding.logoUpdate'), file.name);
      };
      reader.readAsDataURL(file);
      event.target.value = '';
    },
    async removeCustomLogo() {
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleWarning'),
        message: this.t('confirm.removeLogo'),
        tone: 'danger',
        confirmText: this.t('confirmModal.deleteBtn'),
      });
      if (!ok) return;
      this.branding.logoDataURL = null;
      this.persistBranding();
      this.showToast(this.t('toast.branding.logoRemoved'), 'success');
      this.logActivity(this.t('log.branding.logoDelete'), '');
    },
    async applySectorTemplate(template) {
      if (template.id === 'custom') {
        this.branding.sectorTemplate = 'custom';
        this.showToast(this.t('toast.branding.customMode'), 'success');
        return;
      }
      if (!template.labels) return;
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.titleInfo'),
        message: this.t('confirm.applySectorTemplate', '', { name: this.t('sector.' + template.id + '.name', template.name) }),
        tone: 'warning',
        confirmText: this.t('confirmModal.confirmBtn'),
      });
      if (!ok) return;
      this.branding.labels = { ...template.labels };
      this.branding.sectorTemplate = template.id;
      this.persistBranding();
      this.showToast(this.t('toast.branding.templateApplied', '', { name: this.t('sector.' + template.id + '.name', template.name) }), 'success');
      this.logActivity(this.t('log.template.apply'), template.name);
    },
    updateLabel(key, value) {
      if (!value || !value.trim()) return;
      this.branding.labels[key] = value.trim();
      this.branding.sectorTemplate = 'custom';
      clearTimeout(this._brandingSaveDebounce);
      this._brandingSaveDebounce = setTimeout(() => { this.persistBranding(); }, 800);
    },
    exportBranding() {
      const data = { version: APP_VERSION, exportedAt: new Date().toISOString(), branding: this.branding };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `samx-branding-${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.showToast(this.t('toast.branding.exported'), 'success');
    },
    importBranding(event) {
      const file = event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async e => {
        try {
          const data = JSON.parse(e.target.result);
          if (!data.branding) throw new Error('invalid file');
          const ok = await this.openConfirmModal({
            title: this.t('confirmModal.titleWarning'),
            message: this.t('confirm.importBranding'),
            tone: 'warning',
            confirmText: this.t('confirmModal.confirmBtn'),
          });
          if (!ok) return;
          this.branding = {
            ...this.branding,
            ...data.branding,
            labels: { ...this.branding.labels, ...(data.branding.labels || {}) },
          };
          this.brandingForm = {
            companyName: this.branding.companyName,
            companyDesc: this.branding.companyDesc,
            copyrightText: this.branding.copyrightText,
          };
          this.persistBranding();
          this.showToast(this.t('toast.branding.imported'), 'success');
        } catch (err) { alert('خطأ: ' + err.message); }
      };
      reader.readAsText(file);
      event.target.value = '';
    },
    async resetBranding() {
      const ok = await this.openConfirmModal({
        title: this.t('confirmModal.resetTitle'),
        message: this.t('confirm.resetBranding'),
        tone: 'danger',
        confirmText: this.t('confirmModal.resetBtn'),
      });
      if (!ok) return;
      this.branding = {
        companyName: 'SAMX',
        companyDesc: 'إدارة المبيعات',
        copyrightText: '© 2026 SAMX',
        logoDataURL: null,
        labels: {
          branch: 'فرع', branchPlural: 'فروع',
          staff: 'موظف', staffPlural: 'موظفين',
          sales: 'مبيعات', invoice: 'فاتورة', invoicePlural: 'فواتير',
          piece: 'قطعة', piecePlural: 'قطع',
          target: 'تارجت', manager: 'مدير',
        },
        sectorTemplate: 'general',
      };
      this.brandingForm = { companyName: 'SAMX', companyDesc: 'إدارة المبيعات', copyrightText: '© 2026 SAMX' };
      this.persistBranding();
      this.showToast(this.t('toast.branding.reset'), 'success');
      this.logActivity(this.t('log.branding.reset'), '');
    },

    // ================================================================
    //  البحث الشامل
    // ================================================================
    openSearch() {
      this.showSearchModal = true;
      this.searchQuery = '';
      this.searchResults = [];
      this.searchSelectedIndex = 0;
      nextTick(() => { if (this.$refs.searchInput) this.$refs.searchInput.focus(); });
    },
    closeSearch() {
      this.showSearchModal = false;
      this.searchQuery = '';
      this.searchResults = [];
    },
    performSearch() {
      const q = (this.searchQuery || '').trim().toLowerCase();
      if (!q) { this.searchResults = []; return; }
      const results = [];
      this.allowedBranches.forEach(b => {
        if (b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q)) {
          const staffCount = this.staff.filter(s => s.branchId === b.id).length;
          results.push({
            id: b.id, type: 'branch', icon: '🏬',
            title: b.name, subtitle: this.t('search.subtitle.branch', '', { code: b.code, count: staffCount }),
            action: 'branch',
          });
        }
      });
      this.staff.forEach(s => {
        if (s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)) {
          if (this.currentUser.role === 'branch_manager' && s.branchId !== this.currentUser.branchId) return;
          const branch = this.branches.find(b => b.id === s.branchId);
          results.push({
            id: s.id, type: 'staff', icon: '👤',
            title: s.name,
            subtitle: this.t('search.subtitle.staff', '', { job: s.jobTitle || '—', branch: branch?.name || '—', code: s.code }),
            action: 'staff', branchId: s.branchId,
          });
        }
      });
      if (this.currentUser && this.currentUser.role === 'admin') {
        this.safeUsersList.forEach(u => {
          if (u.fullName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)) {
            results.push({
              id: u.id, type: 'user', icon: '🔐',
              title: u.fullName,
              subtitle: this.t('search.subtitle.user', '', { username: u.username, role: this.roleLabel(u.role) }),
              action: 'user',
            });
          }
        });
      }
      this.searchResults = results.slice(0, 30);
      this.searchSelectedIndex = 0;
    },
    navigateSearch(delta) {
      if (this.searchResults.length === 0) return;
      this.searchSelectedIndex = (this.searchSelectedIndex + delta + this.searchResults.length) % this.searchResults.length;
    },
    selectSearchResult() {
      const r = this.searchResults[this.searchSelectedIndex];
      if (r) this.goToSearchResult(r);
    },
    goToSearchResult(result) {
      if (result.action === 'branch') {
        this.selectedBranchId = result.id;
        this.monthlyBranchId = result.id;
        this.analyticsBranchId = result.id;
        this.yoyBranchId = result.id;
        if (this.canManageBranches) {
          this.openView('branches');
        } else {
          this.openView('dashboard');
        }
      } else if (result.action === 'staff') {
        this.selectedBranchId = result.branchId;
        this.monthlyBranchId = result.branchId;
        if (this.canManageStaff) {
          this.openView('staff');
        } else {
          this.openView('dashboard');
        }
      } else if (result.action === 'user') {
        if (this.currentUser && this.currentUser.role === 'admin') {
          this.openView('users');
        } else {
          this.closeSearch();
          this.showToast(this.t('users.noPermission', 'غير مصرح لك بالوصول لإدارة المستخدمين ⛔'), 'warning');
          return;
        }
      }
      this.closeSearch();
      this.showToast(this.t('toast.search.navigated', '', { title: result.title }), 'success');
    },
    // ================================================================
    //  صور الموظفين
    // ================================================================
    getStaffPhoto(staffId) { return this.staffPhotos[staffId] || null; },
    loadStaffPhotos() {
      try {
        const stored = localStorage.getItem('samx_staff_photos');
        this.staffPhotos = stored ? JSON.parse(stored) : {};
      } catch (e) { this.staffPhotos = {}; }
    },
    persistStaffPhotos() {
      try { localStorage.setItem('samx_staff_photos', JSON.stringify(this.staffPhotos)); }
      catch (e) { console.error('Failed to save photos:', e); }
    },
    uploadStaffPhoto(staffId, event) {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 500 * 1024) {
        alert(this.t('alert.photo.sizeTooLarge'));
        event.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = e => {
        this.staffPhotos[staffId] = e.target.result;
        this.persistStaffPhotos();
        this.showToast(this.t('toast.photo.uploaded'), 'success');
      };
      reader.readAsDataURL(file);
      // ⭐ v23: إعادة تعيين input لتمكين رفع نفس الصورة مرة أخرى
      event.target.value = '';
    },

    // ================================================================
    //  الثيمات الجاهزة
    // ================================================================
    applyThemePreset(preset) {
      this.settings.primaryColor = preset.primary;
      this.settings.themeMode = preset.mode;
      this.settings.lightTheme = preset.lightTheme || 'classic';
      const colorObj = this.colorPalette.find(c => c.id === preset.primary);
      if (colorObj) {
        document.documentElement.style.setProperty('--theme-primary', colorObj.primary);
        document.documentElement.style.setProperty('--theme-secondary', colorObj.secondary);
        document.documentElement.style.setProperty('--theme-primary-rgb', colorObj.rgb);
      }
      this.applyThemeMode();
      this.saveSettingsToStorage();
      this.showToast(this.t('toast.theme.applied', '', { name: this.t('theme.' + preset.id + '.name', preset.name) }), 'success');
    },

    // ================================================================
    //  ⭐ v23.36: وضع ملء الشاشة (Fullscreen Mode)
    // ================================================================
    toggleFullscreen() {
      try {
        const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
        if (!isFull) {
          const docEl = document.documentElement;
          const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.mozRequestFullScreen || docEl.msRequestFullscreen;
          if (req) {
            const res = req.call(docEl);
            if (res && res.catch) res.catch(() => {});
          }
        } else {
          const exit = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
          if (exit) {
            const res = exit.call(document);
            if (res && res.catch) res.catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[Fullscreen] toggle error:', err);
      }
    },

    updateFullscreenState() {
      this.isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
    },

    // ================================================================
    //  ⭐ v25.3.0: WebAuthn / Biometrics Passkey Authentication
    // ================================================================
    async checkBiometricsSupport() {
      if (typeof window === 'undefined' || !window.PublicKeyCredential) {
        this.biometricsSupported = false;
        return false;
      }
      try {
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
          const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
          this.biometricsSupported = !!available;
          return !!available;
        }
        this.biometricsSupported = true;
        return true;
      } catch (e) {
        console.warn('[Biometrics] Support check error:', e);
        this.biometricsSupported = false;
        return false;
      }
    },

    loadBiometricBinding() {
      try {
        const raw = localStorage.getItem('samx_biometric_binding');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.credentialId && (parsed.userId || parsed.username)) {
            this.biometricBinding = parsed;
            return parsed;
          }
        }
      } catch (e) {
        console.warn('[Biometrics] Error loading local binding:', e);
      }
      this.biometricBinding = null;
      return null;
    },

    async enableBiometricsOnDevice() {
      if (!this.currentUser) {
        this.showToast(this.t('biometrics.toast.loginFirst'), 'warning');
        return;
      }
      if (!this.biometricsSupported) {
        this.showToast(this.t('biometrics.toast.unsupportedDevice'), 'error');
        return;
      }

      this.isBiometricLoading = true;
      try {
        const uId = String(this.currentUser.id || this.currentUser.username);
        const uName = String(this.currentUser.username || 'user');
        const uDisplayName = String(this.currentUser.fullName || this.currentUser.name || this.currentUser.username || 'SAMX User');

        let rpId = window.location.hostname;
        if (!rpId || rpId === '127.0.0.1') rpId = 'localhost';

        const publicKey = {
          challenge: randomChallenge(32),
          rp: {
            name: this.activeCompanyName || 'SAMX Enterprise',
            id: rpId,
          },
          user: {
            id: new TextEncoder().encode(uId),
            name: uName,
            displayName: uDisplayName,
          },
          pubKeyCredParams: [
            { alg: -7, type: 'public-key' },
            { alg: -257, type: 'public-key' }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          timeout: 60000,
          attestation: 'none',
        };

        const credential = await navigator.credentials.create({ publicKey });
        if (!credential || !credential.rawId) {
          throw new Error('Credential creation returned empty response');
        }

        // تجديد التوكن السحابي بمدة 30 يوماً قبل ربط البصمة إن كان متاحاً ومتصلاً بالإنترنت
        if (this.hasValidCloudToken() && (typeof navigator === 'undefined' || navigator.onLine)) {
          await this.refreshCloudToken({ rememberMe: true });
        }

        const credentialId = bufferToBase64Url(credential.rawId);
        const binding = {
          credentialId,
          userId: this.currentUser.id,
          username: this.currentUser.username,
          userName: uDisplayName,
          userRole: this.currentUser.role,
          authToken: this.hasValidCloudToken() ? this.authToken : '',
          authTokenExpiresAt: this.hasValidCloudToken() ? (Number(this.authTokenExpiresAt) || 0) : 0,
          boundAt: Date.now(),
          boundAtFormatted: typeof this.formatDateTime === 'function' ? this.formatDateTime() : new Date().toLocaleString('ar-SA'),
        };

        // Persist strictly to local device storage — NEVER synced to cloud
        localStorage.setItem('samx_biometric_binding', JSON.stringify(binding));
        this.biometricBinding = binding;

        this.logActivity(
          '👆 تفعيل البصمة',
          `تم ربط الدخول بالبصمة/الوجه لهذا الجهاز بنجاح بحساب (${binding.userName})`,
          { category: 'security', level: 'success', username: binding.username, role: binding.userRole }
        );

        this.vibrate([20, 40, 20]);
        if (binding.authToken) {
          this.showToast(
            this.t('biometrics.toast.linked', { name: binding.userName }),
            'success'
          );
        } else {
          this.showToast(
            'تم ربط البصمة محلياً فقط — يرجى تجديد الدخول السحابي لربط المزامنة',
            'warning'
          );
        }
      } catch (err) {
        console.warn('[Biometrics] Registration error:', err);
        if (err.name === 'NotAllowedError') {
          this.showToast(this.t('biometrics.toast.cancelled'), 'info');
        } else {
          this.showToast(this.t('biometrics.toast.linkFailed', { error: err.message || this.t('cloud.unknownError') }), 'error');
        }
      } finally {
        this.isBiometricLoading = false;
      }
    },

    disableBiometricsOnDevice() {
      if (!this.biometricBinding) return;
      const boundName = this.biometricBinding.userName || this.biometricBinding.username;
      const confirmMsg = this.t('biometrics.confirm.unlink', { name: boundName });

      if (!confirm(confirmMsg)) return;

      const prevName = boundName;
      localStorage.removeItem('samx_biometric_binding');
      this.biometricBinding = null;

      this.logActivity(
        '🔓 إلغاء ربط البصمة',
        `تم إلغاء ربط البصمة من هذا الجهاز لحساب (${prevName})`,
        { category: 'security', level: 'warning' }
      );

      this.showToast(this.t('biometrics.toast.unlinked'), 'info');
    },

    async triggerBiometricAuth(isAutoPrompt = false) {
      if (!this.biometricBinding || !this.biometricBinding.credentialId) return;
      if (this.currentUser || this.loggingIn) return;
      if (isAutoPrompt && this._skipAutoBiometricOnce) return;
      this._skipAutoBiometricOnce = false;

      // Cleanly abort any prior pending authentication
      if (this._biometricAbortController) {
        try { this._biometricAbortController.abort(); } catch (e) {}
      }
      this._biometricAbortController = new AbortController();
      const signal = this._biometricAbortController.signal;

      this.isBiometricActive = true;
      this.biometricHint = this.t('biometrics.hint.touch');

      try {
        let rpId = window.location.hostname;
        if (!rpId || rpId === '127.0.0.1') rpId = 'localhost';

        const credIdBuffer = base64UrlToBuffer(this.biometricBinding.credentialId);
        const publicKey = {
          challenge: randomChallenge(32),
          rpId,
          allowCredentials: [{
            id: credIdBuffer,
            type: 'public-key',
            transports: ['internal'],
          }],
          userVerification: 'required',
          timeout: 60000,
        };

        const assertion = await navigator.credentials.get({ publicKey, signal });
        if (!assertion) {
          throw new Error('Biometric assertion cancelled');
        }

        // Credentials verified by device hardware! Now restore user profile & token cleanly
        await this.initUsers();
        const boundUsername = normalizeDigits(String(this.biometricBinding.username || '').trim()).toLowerCase();
        let targetUser = this.users.find(u => u.id === this.biometricBinding.userId)
          || this.users.find(u => normalizeDigits((u.username || '').trim()).toLowerCase() === boundUsername)
          || getOfflineProfile(boundUsername);

        if (!targetUser) {
          if (window.SAMX_SEED?.data?.users) {
            targetUser = window.SAMX_SEED.data.users.find(u => normalizeDigits((u.username || '').trim()).toLowerCase() === boundUsername);
            if (targetUser && !this.users.some(u => normalizeDigits((u.username || '').trim()).toLowerCase() === boundUsername)) {
              this.users.push(stripSensitiveUserObj(targetUser));
              try { localStorage.setItem('samx_users', JSON.stringify(this.users)); } catch (e) {}
            }
          }
        }

        if (!targetUser) {
          this.biometricHint = this.t('biometrics.hint.notFound');
          return;
        }

        this.currentUser = {
          id: targetUser.id,
          username: targetUser.username,
          fullName: targetUser.fullName,
          role: targetUser.role,
          branchId: targetUser.branchId || '',
          permissions: { ...(targetUser.permissions || ROLE_PERMISSIONS[targetUser.role] || DEFAULT_PERMISSIONS) }
        };
        delete this.currentUser.passwordHash;

        this._isLoggingOut = false;
        this.rememberMe = true;
        try { localStorage.setItem('samx_session', JSON.stringify(this.currentUser)); } catch (e) {}

        this.getDB().then(sdb => {
          if (sdb && sdb.saveSettings) {
            sdb.saveSettings({ ...this.settings, activeSession: this.currentUser }, 'app_session');
          }
        }).catch(() => {});

        // التحقق من التوكن المرتبط بالبصمة أو التوكن المخزن محلياً
        const hasValidBoundToken = Boolean(
          this.biometricBinding.authToken &&
          this.biometricBinding.authTokenExpiresAt &&
          Number(this.biometricBinding.authTokenExpiresAt) > Date.now()
        );
        if (hasValidBoundToken) {
          this.saveCloudToken(this.biometricBinding.authToken, this.biometricBinding.authTokenExpiresAt, true);
        } else {
          this.loadStoredCloudToken();
        }

        const isOnlineNow = (typeof navigator === 'undefined' || navigator.onLine);
        let cloudTokenReady = this.hasValidCloudToken();
        if (cloudTokenReady && isOnlineNow) {
          const refreshRes = await this.refreshCloudToken({ rememberMe: true });
          if (refreshRes && refreshRes.ok) {
            cloudTokenReady = true;
          } else if (refreshRes && refreshRes.unauthorized) {
            cloudTokenReady = false;
          }
        }

        if (!cloudTokenReady) {
          this.clearCloudToken();
          this.clearBiometricBoundToken();
          this.cloudSyncStatus = isOnlineNow ? 'reauth' : 'offline';
          this.cloudSyncError = isOnlineNow ? 'جلسة محلية — أعد الدخول للمزامنة' : 'لا يوجد اتصال بالإنترنت';
        }

        this.isBiometricActive = false;
        this.biometricHint = '';
        this.load();
        this.setDefaultSelections();
        this.currentView = 'welcome';
        nextTick(() => this.refreshCharts());

        this.vibrate([20, 30, 20]);
        this.logActivity('👆 دخول بالبصمة', `${targetUser.fullName} (${targetUser.username}) عبر البصمة/الوجه`, {
          category: 'security',
          level: 'success',
          username: targetUser.username,
          role: targetUser.role
        });

        if (cloudTokenReady && isOnlineNow) {
          this.showToast(this.t('toast.login.welcome', '', { name: targetUser.fullName }), 'success');
          this.startSyncRetryLoop();
          await this.syncFromCloud(false);
          if (this.pendingSyncCount > 0 && this._cloudPulledOnce) {
            await this.syncToCloud({ immediate: true, reason: 'biometricFlush', allowAutoPull: false, notifyOnError: true });
          }
        } else if (isOnlineNow) {
          this.showToast('جلسة محلية — أعد الدخول للمزامنة مع السحابة', 'warning');
          this.openCloudReauthModal();
        } else {
          this.showToast(this.t('toast.login.welcome', '', { name: targetUser.fullName }), 'success');
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return;
        }
        console.warn('[Biometrics] Auth handled quietly:', err?.name || err);
        // Suppress all raw technical English errors (HTTPS, RP ID, NotAllowed, SecurityError)
        this.isBiometricActive = false;
        this.biometricHint = this.t('biometrics.hint.fallback');
      } finally {
        this.isBiometricActive = false;
        this._biometricAbortController = null;
      }
    },

    async unlockWithBiometrics() {
      if (!this.biometricBinding || !this.biometricBinding.credentialId) {
        this.showToast(this.t('biometrics.toast.noPasskey'), 'warning');
        return;
      }

      this.lockError = '';
      try {
        let rpId = window.location.hostname;
        if (!rpId || rpId === '127.0.0.1') rpId = 'localhost';

        const credIdBuffer = base64UrlToBuffer(this.biometricBinding.credentialId);
        const publicKey = {
          challenge: randomChallenge(32),
          rpId,
          allowCredentials: [{
            id: credIdBuffer,
            type: 'public-key',
            transports: ['internal'],
          }],
          userVerification: 'required',
          timeout: 60000,
        };

        const assertion = await navigator.credentials.get({ publicKey });
        if (!assertion) {
          throw new Error('Biometric unlock failed');
        }

        this.isLocked = false;
        this.lockPassword = '';
        this.lockError = '';
        this.vibrate([10, 30, 10]);
        this.showToast(this.t('biometrics.toast.unlocked'), 'success');

        this.logActivity(
          '👆 فتح القفل بالبصمة',
          `تم إلغاء القفل بالبصمة/الوجه للمستخدم (${this.currentUser ? this.currentUser.fullName : ''})`,
          { category: 'security', level: 'info' }
        );
      } catch (err) {
        console.warn('[Biometrics] Unlock error:', err);
        if (err.name === 'NotAllowedError') {
          this.lockError = this.t('biometrics.lockErr.cancelled');
        } else {
          this.lockError = this.t('biometrics.lockErr.failed');
        }
      }
    },
  },

  async mounted() {
    try {
      const loading = document.getElementById('loading-screen');
      if (loading) loading.style.display = 'none';

      // ⭐ v25.3.0 / v25.4.8: فحص دعم البصمة وتحميل الربط المحلي للجهاز (قبل restoreSession حتى تتوفر بيانات الربط)
      this.loadBiometricBinding();
      const bioSupportPromise = this.checkBiometricsSupport();

      // ⭐ v23.36: مراقبة حالة ملء الشاشة
      ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach(evt => {
        document.addEventListener(evt, () => this.updateFullscreenState());
      });
      this.updateFullscreenState();

      // ⭐ v23: ترحيل البيانات (shiaka_ → samx_)
      this.migrateFromShaka();

      // ⭐ v23.25: تحميل البيانات وفتح بوابة _dataLoaded فورا لكافة العمليات والمزامنة
      this.load();
      await this.initUsers();
      await this.restoreSession();
      this.loadSettingsFromStorage();
      this.applyAllSettings();
      // ⭐ v23.3: تطبيق اللغة على DOM
      this.applyLanguageAttributes();
      this.checkSetupWizard();
      this.loadBranding();

      this._autoThemeCheck = setInterval(() => this.checkAutoTheme(), 10 * 60 * 1000);

      // ⭐ v24.3.0: تأخير preload الخطوط والشعار برمجياً بعد اكتمال رسم الشاشة الأولى (Non-blocking)
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(() => this.preloadFontsAndAssets(), { timeout: 1500 });
      } else {
        setTimeout(() => this.preloadFontsAndAssets(), 800);
      }

      // ⭐ v23.7: فحص Seed عند بدء التطبيق
      this.checkAndApplySeed();

      // ⭐ v23.8: طلب تخزين دائم (يمنع Chrome Android من مسح البيانات)
      this.requestPersistentStorage();

      this.setupOnlineStatus();
      this.setupPWA();
      this.setupServiceWorker();
      this.setupAutoBackup();
      this.setupAutoLock();
      this.setupNotifications();

      // ⭐ v23.18 / v25.4.8: تهيئة المزامنة السحابية Cloudflare D1 وطابور إعادة المحاولة التلقائية
      this.loadPendingSyncKeys();
      this.startSyncRetryLoop();

      window.addEventListener('online', () => {
        if (this.currentUser && this.hasValidCloudToken()) {
          this.refreshCloudToken({ rememberMe: Boolean(this.rememberMe || this.biometricBinding) }).then(() => {
            if (this.pendingSyncCount > 0) {
              this.syncNow();
            } else {
              this.cloudSyncStatus = 'syncing';
              this.syncFromCloud(false);
            }
          }).catch(() => {});
        } else if (this.currentUser) {
          this.cloudSyncStatus = 'reauth';
          this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
        } else {
          this.checkCloudHealth(false);
        }
      });
      window.addEventListener('offline', () => {
        this.cloudSyncStatus = 'offline';
      });

      if (this.currentUser && this.hasValidCloudToken()) {
        this.refreshCloudToken({ rememberMe: Boolean(this.rememberMe || this.biometricBinding) }).then((refreshRes) => {
          if (refreshRes && refreshRes.unauthorized) {
            return;
          }
          return this.syncFromCloud(false).then(() => {
            if (this.pendingSyncCount > 0 && this._cloudPulledOnce) {
              this.syncToCloud({ immediate: false, reason: 'startupFlush', allowAutoPull: false, notifyOnError: false });
            }
          });
        }).catch(() => {});
      } else if (this.currentUser) {
        this.cloudSyncStatus = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'reauth';
        this.cloudSyncError = 'جلسة محلية — أعد الدخول للمزامنة';
      } else {
        this.checkCloudHealth(false);
      }

      // تشغيل نافذة البصمة التلقائية فقط بعد اكتمال restoreSession وتأكد عدم وجود جلسة نشطة
      bioSupportPromise.then(supported => {
        if (supported && this.biometricBinding && !this.currentUser && !this._skipAutoBiometricOnce) {
          setTimeout(() => {
            if (!this.currentUser && !this._skipAutoBiometricOnce) {
              this.triggerBiometricAuth(true);
            }
          }, 350);
        }
      }).catch(() => {});

      // ⭐ v23.10: Pull-to-Refresh
      this.setupPullToRefresh();
      // ⭐ v23.17: مزامنة ارتفاع الهيدر لمنع قص العناوين
      this.syncHeaderHeight();
      window.addEventListener('resize', () => this.syncHeaderHeight());

      // ⭐ v23 / v25.4.7: حفظ البيانات ومحاولة تفريغ طابور الرفع عند إغلاق/تصغير الصفحة
      window.addEventListener('beforeunload', () => {
        this.persistNow({ skipCloudDebounce: this.pendingSyncCount > 0 });
        if (this.pendingSyncCount > 0 && this.currentUser && this.hasValidCloudToken()) {
          this.syncToCloud({ immediate: false, keepalive: true, notifyOnError: false, allowAutoPull: false, reason: 'beforeunload' });
        }
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          this.persistNow({ skipCloudDebounce: this.pendingSyncCount > 0 });
          if (this.pendingSyncCount > 0 && this.currentUser && this.hasValidCloudToken()) {
            this.syncToCloud({ immediate: false, keepalive: true, notifyOnError: false, allowAutoPull: false, reason: 'visibilityHidden' });
          }
        } else if (document.visibilityState === 'visible') {
          if (this.pendingSyncCount > 0 && this.currentUser && this.hasValidCloudToken() && navigator.onLine) {
            this.syncToCloud({ immediate: false, notifyOnError: false, allowAutoPull: true, reason: 'visibilityVisible' });
          }
        }
      });

      // ⭐ v23.19: حارس أمني للتنقل عبر الهاش (Hash Navigation Guard)
      const hash = window.location.hash.slice(1);
      if (hash && ['dashboard', 'kpi', 'admin', 'monthly', 'yoy', 'analytics', 'leaderboard', 'periodReport', 'branches', 'staff', 'users'].includes(hash)) {
        if (this.canAccessView(hash)) {
          this.currentView = hash;
          if (hash === 'yoy') {
            this.ensureYoYDefaults();
          }
        } else {
          try { history.replaceState(null, '', '#'); } catch (e) {}
        }
      }

      window.addEventListener('hashchange', () => {
        const newHash = window.location.hash.slice(1);
        if (newHash && newHash !== this.currentView) {
          if (this.canAccessView(newHash)) {
            this.openView(newHash);
          } else {
            this.showToast(this.t('toast.permissionDenied', 'غير مصرح لك بالوصول إلى هذه الشاشة ⛔'), 'warning');
            try { history.replaceState(null, '', '#' + (this.currentView || 'welcome')); } catch (e) {}
          }
        }
      });

      nextTick(() => this.refreshCharts());

      // ⭐ v25.4.2: إغلاق موحّد بزر Escape لجميع الألواح والنوافذ والتأكيدات حسب الأولوية
      this._globalKeydownHandler = (e) => {
        if (e.key !== 'Escape') return;
        if (this.isSheetSaving || this.shareGenerating) return;
        if (this.showCloudReauthModal) {
          this.closeCloudReauthModal();
        } else if (this.confirmModal && this.confirmModal.open) {
          this.resolveConfirmModal(false);
        } else if (this.showAppAlertModal) {
          this.closeAlertDialog();
        } else if (this.showImagePreview) {
          this.closeImagePreview();
        } else if (this.showSearchModal) {
          this.closeSearch();
        } else if (this.showReopenDayModal) {
          this.showReopenDayModal = false;
        } else if (this.showStaffQuickEdit) {
          this.closeStaffQuickEdit();
        } else if (this.showBranchSheet) {
          this.closeBranchSheet();
        } else if (this.showStaffSheet) {
          this.closeStaffSheet();
        } else if (this.showUserSheet) {
          this.closeUserSheet();
        } else if (this.alertsDrawerOpen) {
          this.closeAlertsDrawer();
        } else if (this.showSettings) {
          this.showSettings = false;
        } else if (this.showHelpCenter) {
          this.closeHelpCenter();
        } else if (this.showShareModal) {
          this.closeShareModal();
        } else if (this.showBackupModal) {
          this.showBackupModal = false;
        } else if (this.showActivityLog) {
          this.showActivityLog = false;
        } else if (this.showCompareModal) {
          this.showCompareModal = false;
        } else if (this.showImportModal) {
          this.showImportModal = false;
        } else if (this.showBulkImportModal) {
          this.showBulkImportModal = false;
        } else if (this.showSmartTargetModal) {
          this.showSmartTargetModal = false;
        } else if (this.drawerOpen) {
          this.drawerOpen = false;
        } else if (this.showMoreMenu) {
          this.showMoreMenu = false;
        }
      };
      document.addEventListener('keydown', this._globalKeydownHandler);

      // ⭐ v25.3.17: إخفاء الشريط العائم تلقائياً على الجوال والتابلت عند التركيز في حقل إدخال أو فتح لوحة المفاتيح
      const isEditableField = (el) => {
        if (!el || el.nodeType !== 1) return false;
        const tag = String(el.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (tag === 'INPUT') {
          const type = String(el.type || 'text').toLowerCase();
          return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'hidden'].includes(type);
        }
        return Boolean(el.isContentEditable);
      };
      this._dockBlurTimer = null;
      this._dockFocusInHandler = (e) => {
        if (window.innerWidth <= 768 && isEditableField(e.target)) {
          if (this._dockBlurTimer) {
            clearTimeout(this._dockBlurTimer);
            this._dockBlurTimer = null;
          }
          this._dockInputFocused = true;
        }
      };
      this._dockFocusOutHandler = () => {
        if (this._dockBlurTimer) clearTimeout(this._dockBlurTimer);
        this._dockBlurTimer = setTimeout(() => {
          this._dockBlurTimer = null;
          const active = document.activeElement;
          this._dockInputFocused = Boolean(window.innerWidth <= 768 && isEditableField(active));
        }, 120);
      };
      this._dockViewportHandler = () => {
        if (window.innerWidth > 768) {
          this.mobileKeyboardVisible = false;
          this._dockInputFocused = false;
          return;
        }
        if (window.visualViewport) {
          const ratio = window.visualViewport.height / (window.innerHeight || window.visualViewport.height || 1);
          this.mobileKeyboardVisible = ratio < 0.78;
        }
      };
      document.addEventListener('focusin', this._dockFocusInHandler, true);
      document.addEventListener('focusout', this._dockFocusOutHandler, true);
      window.addEventListener('resize', this._dockViewportHandler);
      if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', this._dockViewportHandler);
      }

      // ⭐ تشخيص: فعّل الوصول للتطبيق من Console
      window.__samx = this;
      window.samxApp = this;

      // ⭐ v25.3.12: تفريغ أي تنبيهات استُدعيت قبل اكتمال تهيئة Vue
      if (Array.isArray(window.__samxPendingAlerts) && window.__samxPendingAlerts.length > 0) {
        const queued = window.__samxPendingAlerts.splice(0);
        const lastMsg = queued[queued.length - 1];
        if (lastMsg) {
          if (lastMsg.includes('\n') || lastMsg.length > 90) {
            this.showAlertDialog(lastMsg);
          } else {
            this.showToast(lastMsg, 'warning');
          }
        }
      }

      this.updateDocumentTitle();
      console.log('[SAMX] v' + APP_VERSION + ' mounted ✅');
      console.log('© 2026 SAMX - جميع الحقوق محفوظة');
    } catch (e) {
      console.error('Mount error:', e);
      const loading = document.getElementById('loading-screen');
      if (loading) loading.style.display = 'none';
    }
  },
  beforeUnmount() {
    this.setAlertsBodyScrollLock(false);
    this.setModalBodyScrollLock(false);
    if (this._globalKeydownHandler) {
      document.removeEventListener('keydown', this._globalKeydownHandler);
      this._globalKeydownHandler = null;
    }
    if (this._dockFocusInHandler) {
      document.removeEventListener('focusin', this._dockFocusInHandler, true);
      this._dockFocusInHandler = null;
    }
    if (this._dockFocusOutHandler) {
      document.removeEventListener('focusout', this._dockFocusOutHandler, true);
      this._dockFocusOutHandler = null;
    }
    if (this._dockViewportHandler) {
      window.removeEventListener('resize', this._dockViewportHandler);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', this._dockViewportHandler);
      }
      this._dockViewportHandler = null;
    }
    if (this._dockBlurTimer) {
      clearTimeout(this._dockBlurTimer);
      this._dockBlurTimer = null;
    }
    if (this._autoThemeCheck) {
      clearInterval(this._autoThemeCheck);
      this._autoThemeCheck = null;
    }
    this.stopSyncRetryLoop();
  },
});

const samxMountedApp = appInstance.mount('#app');
window.__samx = samxMountedApp;
window.samxApp = samxMountedApp;


