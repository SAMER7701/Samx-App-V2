// ================================================================
//  SAMX — Synthetic Development Fixtures (Excluded from Production Assets)
//  Clearly synthetic dataset for local automated tests and demos only.
// ================================================================
export function createSyntheticDevFixture() {
  return {
    version: '26.0.0-fixture',
    branches: [
      { id: 'br_demo_north', name: 'Demo North Store', code: 'DEMO-01' },
      { id: 'br_demo_south', name: 'Demo South Store', code: 'DEMO-02' },
    ],
    staff: [
      { id: 'st_demo_1', name: 'Demo Seller A', code: 'D-101', branchId: 'br_demo_north', jobTitle: 'بائع' },
      { id: 'st_demo_2', name: 'Demo Seller B', code: 'D-102', branchId: 'br_demo_north', jobTitle: 'بائع' },
      { id: 'st_demo_3', name: 'Demo Seller C', code: 'D-103', branchId: 'br_demo_north', jobTitle: 'مساعد مدير' },
      { id: 'st_demo_4', name: 'Demo Seller D', code: 'D-201', branchId: 'br_demo_south', jobTitle: 'بائع' },
    ],
    daily: {},
    monthlyTargets: {
      '2026-10|br_demo_north': 90000,
      '2026-10|br_demo_south': 60000,
    },
    monthlyHeroesTargets: {
      '2026-10|br_demo_north': 110000,
      '2026-10|br_demo_south': 75000,
    },
    attendance: {},
    activityLog: [],
    branding: {
      companyName: 'SAMX Demo Corp',
      companyDesc: 'Synthetic Retail Fixture',
      copyrightText: '© 2026 SAMX Demo',
      logoDataURL: null,
      sectorTemplate: 'retail',
    },
  };
}
