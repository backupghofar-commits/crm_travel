import Workspace from '@/components/workspace';
import { AuthGate } from '@/components/auth-gate';
import { InvoiceEsignPublicPage } from '@/components/invoice-esign-public-page';
import { SpeedInsights } from '@vercel/speed-insights/react';

export default function App() {
  const isApproveInvoiceRoute =
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/approve-invoice';

  if (isApproveInvoiceRoute) {
    return (
      <>
        <InvoiceEsignPublicPage />
        <SpeedInsights />
      </>
    );
  }

  return (
    <>
      <AuthGate>
        {(user) => <Workspace key={user.uid} currentUser={user} />}
      </AuthGate>
      <SpeedInsights />
    </>
  );
}
