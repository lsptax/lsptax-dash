import "./App.css";
import { useEffect } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation } from "react-router-dom";
import AdminPortal from "./page/AdminPortal";
import LandingPage from "./page/LandingPage";
import { applyThemeForPath, useTheme } from "@/theme/ThemeProvider";

import ProtectedRoute from "./utils/ProtectedRoute";
import LoginPage from "./page/LoginPage";
import NotFoundPage from "./page/NotFoundPage";
import { PortalRouteElements } from "./routes/portalRouteElements";
import PrivacyPolicyPage from "./page/PrivacyPolicyPage";
import TermsOfUsePage from "./page/TermsOfUsePage";
import ClientProtectedRoute from "./utils/ClientProtectedRoute";
import ClientLoginPage from "./page/client/ClientLoginPage";
import ClientPortalLayout from "./page/client/ClientPortalLayout";
import ClientDashboardPage from "./page/client/ClientDashboardPage";
import ClientPropertyPage from "./page/client/ClientPropertyPage";

function ThemeRouteSync() {
  const { pathname } = useLocation();
  const { theme } = useTheme();

  useEffect(() => {
    applyThemeForPath(theme, pathname);
  }, [pathname, theme]);

  return null;
}

function App() {
  return (
    <Router>
      <ThemeRouteSync />
      <a
        href="#main"
        className="sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:m-0 focus:w-auto focus:h-auto focus:overflow-visible focus:bg-primary focus:text-primary-foreground focus:rounded-md"
      >
        Skip to main content
      </a>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsOfUsePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/portal"
          element={
            <ProtectedRoute>
              <AdminPortal />
            </ProtectedRoute>
          }
        >
          {PortalRouteElements()}
        </Route>
        {/* Client portal: separate login and token from the staff /portal */}
        <Route path="/client/login" element={<ClientLoginPage />} />
        <Route
          path="/client"
          element={
            <ClientProtectedRoute>
              <ClientPortalLayout />
            </ClientProtectedRoute>
          }
        >
          <Route index element={<ClientDashboardPage />} />
          <Route path="properties/:id" element={<ClientPropertyPage />} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Router>
  );
}

export default App;
