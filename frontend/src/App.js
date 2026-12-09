import React, { useEffect, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import useAuthStore from './store/authStore';
import './styles/global.css';
import { LangProvider, useLang } from './i18n';
import ErrorBoundary from './components/ErrorBoundary';

// Each page is its own chunk: a customer opening /shop/:slug no longer
// downloads the owner dashboard and the admin panel.
const LandingPage    = lazy(() => import('./pages/LandingPage'));
const LoginPage      = lazy(() => import('./pages/LoginPage'));
const RegisterPage   = lazy(() => import('./pages/RegisterPage'));
const ShopPage       = lazy(() => import('./pages/ShopPage'));
const ShopDashboard  = lazy(() => import('./pages/ShopDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const TrackPage      = lazy(() => import('./pages/TrackPage'));
const OrderCardPage  = lazy(() => import('./pages/OrderCardPage'));

const Loader = () => <div className="page-loader"><div className="spinner" /></div>;

// Shown instead of a blank page when something below crashes. A reload also
// fixes the common case of an old tab asking for chunks of a previous deploy.
function AppCrash() {
  const { t } = useLang();
  return (
    <div className="page-loader" role="alert" style={{ flexDirection: 'column', gap: 12, textAlign: 'center', padding: 24 }}>
      <div style={{ fontSize: 48 }}>🍰</div>
      <h2>{t.common.crashTitle}</h2>
      <p style={{ color: 'var(--gray-500)' }}>{t.common.crashText}</p>
      <button className="btn btn-primary" onClick={() => window.location.reload()}>{t.common.reload}</button>
    </div>
  );
}

function PrivateRoute({ children, role }) {
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  if (!initialized) return <Loader />;
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) return <Navigate to="/" replace />;
  return children;
}

function PublicOnlyRoute({ children }) {
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  if (!initialized) return <Loader />;
  if (user) {
    if (user.role === 'admin') return <Navigate to="/admin" replace />;
    if (user.role === 'shop_owner') return <Navigate to="/dashboard" replace />;
    return <Navigate to="/" replace />;
  }
  return children;
}

export default function App() {
  const init = useAuthStore((s) => s.init);
  useEffect(() => { init(); }, [init]);

  return (
    <LangProvider>
      <BrowserRouter>
        <Toaster
          position="top-right"
          toastOptions={{
            style: { fontFamily: 'var(--font-body)', fontSize: '14px', borderRadius: '10px' },
            success: { iconTheme: { primary: '#6b8f71', secondary: '#fff' } },
            error:   { iconTheme: { primary: 'var(--rose)', secondary: '#fff' } },
          }}
        />
        <ErrorBoundary fallback={<AppCrash />}>
        <Suspense fallback={<Loader />}>
        <Routes>
          <Route path="/"           element={<LandingPage />} />
          <Route path="/login"      element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
          <Route path="/register"   element={<PublicOnlyRoute><RegisterPage /></PublicOnlyRoute>} />
          <Route path="/shop/:slug" element={<ShopPage />} />
          <Route path="/order/:token" element={<TrackPage />} />
          <Route path="/print/order/:id" element={<PrivateRoute role="shop_owner"><OrderCardPage /></PrivateRoute>} />
          <Route path="/dashboard/*" element={<PrivateRoute role="shop_owner"><ShopDashboard /></PrivateRoute>} />
          <Route path="/admin/*"    element={<PrivateRoute role="admin"><AdminDashboard /></PrivateRoute>} />
          <Route path="*"           element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </LangProvider>
  );
}
