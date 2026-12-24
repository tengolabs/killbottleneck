import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { loginAddress } from '@/lib/safeNext';

// the full-page spinner — also the Suspense fallback in App.jsx (one copy for both)
export const PageSpinner = () => (
  <div className="fixed inset-0 flex items-center justify-center" data-page-spinner>
    <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 dark:border-slate-700 dark:border-t-slate-200 rounded-full animate-spin"></div>
  </div>
);

// who is not signed in signs in first and then lands where they were going (a link from an e-mail)
export default function ProtectedRoute() {
  const location = useLocation();
  const { isAuthenticated, isLoadingAuth, authChecked, authError, checkUserAuth } = useAuth();

  useEffect(() => {
    if (!authChecked && !isLoadingAuth) {
      checkUserAuth();
    }
  }, [authChecked, isLoadingAuth, checkUserAuth]);

  if (isLoadingAuth || !authChecked) {
    return <PageSpinner />;
  }

  if (authError || !isAuthenticated) {
    return <Navigate to={loginAddress(location)} replace />;
  }

  return <Outlet />;
}
