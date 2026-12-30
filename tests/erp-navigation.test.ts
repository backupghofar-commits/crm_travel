import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ERP_NAV_GROUPS,
  getAllSearchableRoutes,
  resolveActiveNav,
} from '../src/lib/erp-nav.ts';
import { ErpDashboardAnalytics } from '../src/components/erp-dashboard-analytics.tsx';
import { ErpUserMenu } from '../src/components/erp-user-menu.tsx';

describe('Unified ERP Navigation', () => {
  it('defines the 8 required ERP domains in order', () => {
    assert.deepEqual(
      ERP_NAV_GROUPS.map((g) => g.label),
      [
        'Management',
        'CRM & Sales',
        'Travel Operations',
        'Umrah',
        'Ziarat',
        'Cash Desk',
        'Accounting',
        'Settings',
      ]
    );
  });

  it('maps every route and sub-route exactly once with zero duplicates', () => {
    const routes = getAllSearchableRoutes();
    const seenPaths = new Set<string>();
    for (const r of routes) {
      assert.equal(seenPaths.has(r.path), false, `Duplicate path found in ERP nav: ${r.path}`);
      seenPaths.add(r.path);
    }

    const mustPreserve = [
      '/dashboard',
      '/reports',
      '/storage',
      '/crm',
      '/leads',
      '/invoice',
      '/bookings',
      '/ticket',
      '/ticket/boarding-pass',
      '/ticket/hhr',
      '/ticket/hhr-tickets',
      '/ticket/hhr-booking',
      '/ticket/hhr-passenger',
      '/ticket/hhr-ticket-list',
      '/ticket/hhr-scan',
      '/ticket/hhr-history',
      '/hotel',
      '/vehicle',
      '/vehicle/boarding-pass',
      '/haramain',
      '/haramain/boarding-pass',
      '/visa',
      '/la-b2b',
      '/la-b2b/boarding-pass',
      '/other',
      '/other/boarding-pass',
      '/payment',
      '/payment/pay-in',
      '/payment/pay-out',
      '/remittance',
      '/payment/assistant',
      '/payment/accounting',
      '/payment/profit-loss',
      '/payment/fee-ledger',
      '/payment/accounts',
      '/payment/report',
      '/settings',
    ];
    for (const path of mustPreserve) {
      assert.equal(seenPaths.has(path), true, `Missing preserved route: ${path}`);
    }
  });

  it('resolves legacy and sub-routes to the right ERP domain group', () => {
    assert.equal(resolveActiveNav('dashboard').group.id, 'management');
    assert.equal(resolveActiveNav('storage').group.id, 'management');
    assert.equal(resolveActiveNav('crm').group.id, 'crm-sales');
    assert.equal(resolveActiveNav('leads').group.id, 'crm-sales');
    assert.equal(resolveActiveNav('invoice').group.id, 'crm-sales');
    assert.equal(resolveActiveNav('bookings').group.id, 'travel-ops');
    assert.equal(resolveActiveNav('hotel').group.id, 'travel-ops');
    assert.equal(resolveActiveNav('hhr-scan').group.id, 'travel-ops');
    assert.equal(resolveActiveNav('hhr-scan').subLabel, 'QR Scanner');
    assert.equal(resolveActiveNav('visa').group.id, 'umrah');
    assert.equal(resolveActiveNav('la-b2b').group.id, 'umrah');
    assert.equal(resolveActiveNav('other').group.id, 'ziarat');
    assert.equal(resolveActiveNav('city-tour').group.id, 'ziarat');
    assert.equal(resolveActiveNav('payment').group.id, 'cash-desk');
    assert.equal(resolveActiveNav('pay-in').group.id, 'cash-desk');
    assert.equal(resolveActiveNav('remittance').group.id, 'cash-desk');
    assert.equal(resolveActiveNav('accounting').group.id, 'accounting');
    assert.equal(resolveActiveNav('profit-loss').group.id, 'accounting');
    assert.equal(resolveActiveNav('fee-ledger').group.id, 'accounting');
    assert.equal(resolveActiveNav('accounts').group.id, 'accounting');
    assert.equal(resolveActiveNav('settings').group.id, 'settings');
  });
});

describe('ERP UI Components SSR smoke checks', () => {
  it('renders ErpDashboardAnalytics with real numeric structures and all 8 module cards', () => {
    const html = renderToStaticMarkup(
      React.createElement(ErpDashboardAnalytics, {
        bookings: [
          {
            id: 1,
            reference: 'BK-001',
            service: 'Hotel',
            description: 'Makkah Hotel',
            clientId: 1,
            vendorId: 2,
            currency: 'SAR',
            clientCurrency: 'SAR',
            vendorCurrency: 'SAR',
            sell: '1000',
            hpp: '800',
            clientContractRate: '4300',
            vendorContractRate: '4300',
            invoiceDate: '2026-12-01',
            status: 'Confirmed',
          },
        ],
        allBookings: [],
        payments: [
          {
            id: 10,
            direction: 'in',
            transactionDate: '2026-12-10',
            bookingId: 1,
            amount: '500',
            baseAmount: '2150000',
            currency: 'SAR',
            approvalStatus: 'APPROVED',
          },
        ],
        allPayments: [],
        partiesCount: 4,
        accountsCount: 8,
        documentsCount: 12,
        leadsCount: 3,
        leadsActionCount: 1,
        remittancesCount: 2,
        docAlertsCount: 1,
        docCriticalCount: 0,
        globalDateRange: { preset: 'ALL', label: 'All Dates', from: null, to: null, isFiltered: false },
        dashboardInTotal: 2150000,
        dashboardOutTotal: 500000,
        dashboardReceivable: 'SAR 500.00',
        dashboardPayable: 'SAR 800.00',
        assetBalance: 10000000,
        formatMoney: (v, c = 'IDR') => `${c} ${Number(v).toLocaleString('en-US')}`,
        partyName: () => 'PT Contoh Travel',
        userRole: 'admin',
        onNavigate: () => {},
        onNewBooking: () => {},
        onOpenPayment: () => {},
        onOpenBooking: () => {},
      })
    );

    assert.ok(html.includes('Cash Flow Movement'));
    assert.ok(html.includes('Settlement Progress'));
    assert.ok(html.includes('BK-001'));
    for (const g of ERP_NAV_GROUPS) {
      assert.ok(html.includes(g.label.replace('&', '&amp;')), `Missing module card ${g.label}`);
    }
  });

  it('renders ErpUserMenu with real authenticated identity', () => {
    const html = renderToStaticMarkup(
      React.createElement(ErpUserMenu, {
        currentUser: {
          id: 1,
          uid: 'u1',
          email: 'admin@tamima.test',
          displayName: 'Tamima Admin',
          role: 'admin',
          active: true,
        },
        companyName: 'TAMIMA',
        onOpenSettings: () => {},
        onSignOut: () => {},
      })
    );
    assert.ok(html.includes('TA'));
    assert.ok(html.includes('Tamima Admin'));
  });
});
