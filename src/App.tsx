import Workspace from '@/components/workspace';
import { AuthGate } from '@/components/auth-gate';
import { InvoiceEsignPublicPage } from '@/components/invoice-esign-public-page';

export default function App() {
  const isApproveInvoiceRoute =
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/approve-invoice';

  if (isApproveInvoiceRoute) {
    return <InvoiceEsignPublicPage />;
  }

  return (
    <AuthGate>
      {(user) => <Workspace key={user.uid} currentUser={user} />}
    </AuthGate>
  );
}
