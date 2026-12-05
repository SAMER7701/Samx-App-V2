// ================================================================
//  SAMX — Clean Default Initialization Payload (seed-data.js)
//  Fresh installations start empty and guide the owner through
//  initial account setup + Setup Wizard with zero embedded prod data.
// ================================================================
(function () {
  'use strict';

  window.SAMX_SEED = {
    version: '26.0.0',
    createdAt: null,
    isCleanDefault: true,
    branding: {
      companyName: 'SAMX',
      companyDesc: 'نظام إدارة المبيعات',
      copyrightText: '© 2026 SAMX',
      logoDataURL: null,
      sectorTemplate: 'general',
    },
    data: {
      branches: [],
      staff: [],
      daily: {},
      monthlyTargets: {},
      monthlyHeroesTargets: {},
      attendance: {},
      activityLog: [],
      users: [],
    },
  };
})();
