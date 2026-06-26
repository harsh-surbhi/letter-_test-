import { useEffect, useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Sidebar } from './components/Sidebar';
import { LetterGenerationModule } from './components/letters/LetterGenerationModule';
import { useAuth } from './context/AuthContext';
import { QRLetterAccessPage } from './pages/QRLetterAccessPage';

const CENTRAL_LOGIN = 'https://apps.surbhi.net/login';

function getModulePage(page: string): string {
  switch (page) {
    case 'letters-create':
      return 'create';
    case 'letters-create-fresh':
      return 'create-fresh';
    case 'letters-create-template':
      return 'create-template';
    case 'letters-view-templates':
      return 'view-templates';
    case 'letters-upload-pdf':
      return 'upload-pdf';
    case 'letters-view':
      return 'view';
    case 'letters-drafts':
      return 'drafts';
    case 'letters-pending-approval':
      return 'pending-approval';
    case 'letters-admin':
      return 'admin';
    case 'letters-role-assignment':
      return 'role-assignment';
    case 'letters-add-signature':
      return 'add-signature';
    case 'letters-dashboard':
    default:
      return 'dashboard';
  }
}

function App() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { isAuthenticated, isLoading } = useAuth();

  const isQrAccessPage = location.pathname.startsWith('/qr-letter/');
  const currentPage = searchParams.get('page') || 'letters-dashboard';
  const modulePage = useMemo(() => getModulePage(currentPage), [currentPage]);
  const loginUrl = useMemo(() => {
    const next = encodeURIComponent(window.location.href);
    return `${CENTRAL_LOGIN}?next=${next}`;
  }, []);

  useEffect(() => {
    if (isQrAccessPage) return;
    if (searchParams.get('page')) return;
    const params = new URLSearchParams(searchParams);
    params.set('page', 'letters-dashboard');
    setSearchParams(params, { replace: true });
  }, [isQrAccessPage, searchParams, setSearchParams]);

  const handlePageChange = (page: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('page', page);
    if (page !== 'letters-create') {
      params.delete('letterId');
    }
    setSearchParams(params);
  };

  if (isQrAccessPage) {
    return <QRLetterAccessPage />;
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <h1 className="text-2xl font-semibold text-slate-900">Checking Session</h1>
          <p className="mt-3 text-slate-600">Please wait while we verify your login.</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <h1 className="text-2xl font-semibold text-slate-900">Letter Portal Login Required</h1>
          <p className="mt-3 text-slate-600">Your session is not active. Please login to continue.</p>
          <div className="mt-6 flex gap-3">
            <button
              onClick={() => {
                window.location.href = loginUrl;
              }}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              Login To Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex">
      <Sidebar currentPage={currentPage} onPageChange={handlePageChange} />
      <main className="flex-1 min-w-0">
        <LetterGenerationModule page={modulePage} onNavigate={handlePageChange} />
      </main>
    </div>
  );
}

export default App;
