import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  EmptyState,
  ErrorState,
  FeedbackToast,
  PageLoadingState,
  SuccessBanner,
  TableLoadingSkeleton,
  ThemeToggleButton,
  inferToastTone,
} from '../src/components/ui-states.tsx';
import { ErpUserMenu } from '../src/components/erp-user-menu.tsx';
import { ERP_NAV_GROUPS } from '../src/lib/erp-nav.ts';

describe('TAMIMA Design System Tokens & Dual Theme Wiring', () => {
  it('declares Tailwind v4 @custom-variant dark and unified :root/.dark tokens', () => {
    const css = fs.readFileSync('src/index.css', 'utf8');
    const lines = css.split('\n');
    assert.match(lines[0], /@import "tailwindcss";/);
    assert.match(lines[1], /@custom-variant dark \(&:where\(\.dark, \.dark \*\)\);/);
    assert.ok(css.includes('--tamima-orange: #FF5A00;'));
    assert.ok(css.includes('--tamima-navy: #0A1628;'));
    assert.ok(css.includes('--radius-sm: 8px;'));
    assert.ok(css.includes('--shadow-md:'));
    assert.ok(css.includes('.dark {'));
    assert.ok(css.includes('color-scheme: dark;'));
  });

  it('includes non-flicker theme bootstrap in index.html', () => {
    const html = fs.readFileSync('index.html', 'utf8');
    assert.ok(html.includes('tamima_theme'));
    assert.ok(html.includes('bg-[var(--bg)] text-[var(--text)]'));
  });

  it('preserves all 8 ERP navigation domains verbatim', () => {
    assert.equal(ERP_NAV_GROUPS.length, 8);
    assert.deepEqual(
      ERP_NAV_GROUPS.map((g) => g.id),
      ['management', 'crm-sales', 'travel-ops', 'umrah', 'ziarat', 'cash-desk', 'accounting', 'settings']
    );
  });
});

describe('Reusable Feedback States SSR Checks', () => {
  it('renders loading skeletons, empty state, error retry state, and success banner', () => {
    const loadingHtml = renderToStaticMarkup(React.createElement(PageLoadingState));
    assert.ok(loadingHtml.includes('role="status"'));
    assert.ok(loadingHtml.includes('ui-skeleton-metrics'));

    const tableSkHtml = renderToStaticMarkup(React.createElement(TableLoadingSkeleton, { rows: 4 }));
    assert.equal((tableSkHtml.match(/sk-row/g) || []).length, 4);

    const emptyHtml = renderToStaticMarkup(
      React.createElement(EmptyState, {
        title: 'No departures scheduled',
        detail: 'Create a departure to begin tracking seat allocation.',
        action: React.createElement('button', { type: 'button' }, 'Add Departure'),
      })
    );
    assert.ok(emptyHtml.includes('No departures scheduled'));
    assert.ok(emptyHtml.includes('Add Departure'));

    const errorHtml = renderToStaticMarkup(
      React.createElement(ErrorState, {
        title: 'Connection interrupted',
        detail: 'Unable to reach workspace API.',
        onRetry: () => {},
      })
    );
    assert.ok(errorHtml.includes('role="alert"'));
    assert.ok(errorHtml.includes('Try again'));

    const successHtml = renderToStaticMarkup(
      React.createElement(SuccessBanner, {
        title: 'Settings saved',
        detail: 'Company profile updated.',
        onDismiss: () => {},
      })
    );
    assert.ok(successHtml.includes('Settings saved'));
    assert.ok(successHtml.includes('ui-success-banner'));
  });

  it('infers toast tones accurately and renders accessible roles', () => {
    assert.equal(inferToastTone('Data berhasil disimpan'), 'success');
    assert.equal(inferToastTone('Gagal menghubungi server'), 'error');
    assert.equal(inferToastTone('Menampilkan data tersimpan offline'), 'warning');
    assert.equal(inferToastTone('Sinkronisasi dimulai'), 'info');

    const errToast = renderToStaticMarkup(
      React.createElement(FeedbackToast, { message: 'Could not load workspace', onDismiss: () => {} })
    );
    assert.ok(errToast.includes('role="alert"'));
    assert.ok(errToast.includes('toast-error'));

    const okToast = renderToStaticMarkup(
      React.createElement(FeedbackToast, { message: 'Berhasil disimpan!', onDismiss: () => {} })
    );
    assert.ok(okToast.includes('role="status"'));
    assert.ok(okToast.includes('toast-success'));
  });

  it('renders ThemeToggleButton and ErpUserMenu with accessible labels', () => {
    const lightBtn = renderToStaticMarkup(
      React.createElement(ThemeToggleButton, { theme: 'light', onToggle: () => {} })
    );
    assert.ok(lightBtn.includes('Switch to dark theme'));
    assert.ok(lightBtn.includes('aria-pressed="false"'));

    const darkBtn = renderToStaticMarkup(
      React.createElement(ThemeToggleButton, { theme: 'dark', onToggle: () => {} })
    );
    assert.ok(darkBtn.includes('Switch to light theme'));
    assert.ok(darkBtn.includes('aria-pressed="true"'));

    const menuHtml = renderToStaticMarkup(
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
        theme: 'dark',
        onToggleTheme: () => {},
        onOpenSettings: () => {},
        onSignOut: () => {},
      })
    );
    assert.ok(menuHtml.includes('TA'));
    assert.ok(menuHtml.includes('dark:bg-[#0F1E36]'));
  });
});
