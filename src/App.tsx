import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Route, Switch } from 'wouter';
import { useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { startEngineSettingsSync } from './indicators/engine/settingsSync';
import { LocaleProvider } from './context/LocaleContext';
import { MarketProvider } from './context/MarketContext';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AccessGate } from './components/auth/AccessGate';
import { AssistantChat } from './components/Assistant/AssistantChat';
import { HomePage } from './pages/HomePage';
import { CoinDetailPage } from './pages/CoinDetailPage';
import { AssetDetailPage } from './pages/AssetDetailPage';
import { DashboardPage } from './pages/DashboardPage';
import { GuidePage } from './pages/GuidePage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { NotFoundPage } from './pages/not-found';

const queryClient = new QueryClient();

/** Engine parametrlərini istifadəçinin server profili ilə sinxronlaşdırır (cihazlar arası) */
function EngineSettingsSyncMount() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  useEffect(() => {
    void startEngineSettingsSync(userId);
    return () => { void startEngineSettingsSync(null); };
  }, [userId]);
  return null;
}

function AuthenticatedApp() {
  // MarketProvider lives INSIDE the auth guard: unauthenticated visitors must
  // not boot the whole market pipeline (WebSocket + kline batches) just to be
  // redirected to /login a frame later.
  return (
    <ProtectedRoute>
      <MarketProvider>
        <EngineSettingsSyncMount />
        <Switch>
          <Route path="/dashboard" component={DashboardPage} />
          <Route path="/guide" component={GuidePage} />
          <Route path="/" component={HomePage} />
          <Route path="/coin/:symbol" component={CoinDetailPage} />
          <Route path="/asset/:type/:symbol" component={AssetDetailPage} />
          <Route component={NotFoundPage} />
        </Switch>
        {/* Söhbət App kökündədir — route dəyişəndə söhbət tarixçəsi itmir */}
        <AssistantChat />
      </MarketProvider>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="crypto-scanner-theme">
      <QueryClientProvider client={queryClient}>
        <AccessGate>
          <AuthProvider>
            <LocaleProvider>
              <Switch>
                <Route path="/login" component={LoginPage} />
                <Route path="/register" component={RegisterPage} />
                <Route path="/verify-email" component={VerifyEmailPage} />
                <Route>
                  <AuthenticatedApp />
                </Route>
              </Switch>
            </LocaleProvider>
          </AuthProvider>
        </AccessGate>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
