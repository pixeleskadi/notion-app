import React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
} from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { PageProvider } from "./context/PageContext";
import { SidebarOrgProvider } from "./context/SidebarOrgContext";
import { ToastProvider } from "./context/ToastContext";
import WorkspaceUpdate from "./components/shared/WorkspaceUpdate";
import LoginPage from "./pages/LoginPage";
import HomePage from "./pages/HomePage";
import PageView from "./pages/PageView";
import DatabaseView from "./pages/DatabaseView";
import PublicPageView from "./pages/PublicPageView";
import SettingsPage from "./pages/SettingsPage";
import GoogleCalendarPage from "./pages/GoogleCalendarPage";

import PublicFormPage from "./pages/PublicFormPage";
import InboxPage from "./pages/InboxPage";
import KnowledgeGraphPage from "./pages/KnowledgeGraphPage";

const ProtectedLayout = () => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return (
    <PageProvider>
      <SidebarOrgProvider>
        <Outlet />
      </SidebarOrgProvider>
    </PageProvider>
  );
};

const App = () => {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <WorkspaceUpdate />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<LoginPage key="signup" signup />} />
            <Route path="/forms/:token" element={<PublicFormPage />} />
            <Route path="/public/:id" element={<PublicPageView />} />
            <Route element={<ProtectedLayout />}>
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/home" element={<HomePage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/inbox" element={<InboxPage />} />
              <Route path="/graph" element={<KnowledgeGraphPage />} />
              <Route path="/calendar" element={<GoogleCalendarPage />} />
              <Route path="/pages/:id" element={<PageView />} />
              <Route path="/databases/:id" element={<DatabaseView />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
};

export default App;
