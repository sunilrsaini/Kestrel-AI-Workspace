import { MotionConfig } from 'motion/react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { PermissionGate } from './components/common/UIStates';
import { AccessDeniedPage } from './components/common/AccessDeniedPage';
import { LoginPage } from './components/auth/LoginPage';
import { ChatPage } from './components/chat/ChatPage';
import { AdminDashboardPage } from './components/admin/AdminDashboardPage';
import { AdminUsersPage } from './components/admin/AdminUsersPage';
import { AdminDataSourcesPage } from './components/admin/AdminDataSourcesPage';
import { AdminPromptsPage } from './components/admin/AdminPromptsPage';
import { AdminNotificationsPage } from './components/admin/AdminNotificationsPage';
import { AdminFeedbackPage } from './components/admin/AdminFeedbackPage';

function LoginRoute() {
  const { user, loading } = useAuth();
  if (!loading && user) {
    return <Navigate to="/chat" replace />;
  }
  return <LoginPage />;
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <NotificationProvider>
          <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/chat" replace />} />
            <Route path="/login" element={<LoginRoute />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/chat/:conversationId" element={<ChatPage />} />

            <Route
              path="/admin/dashboard"
              element={
                <PermissionGate permission="admin:dashboard">
                  <AdminDashboardPage />
                </PermissionGate>
              }
            />
            <Route
              path="/admin/users"
              element={
                <PermissionGate permission="admin:users">
                  <AdminUsersPage />
                </PermissionGate>
              }
            />
            <Route
              path="/admin/data-sources"
              element={
                <PermissionGate permission="admin:sources">
                  <AdminDataSourcesPage />
                </PermissionGate>
              }
            />
            <Route
              path="/admin/prompts"
              element={
                <PermissionGate permission="admin:prompts">
                  <AdminPromptsPage />
                </PermissionGate>
              }
            />
            <Route
              path="/admin/notifications"
              element={
                <PermissionGate permission="admin:notifications">
                  <AdminNotificationsPage />
                </PermissionGate>
              }
            />
            <Route
              path="/admin/feedback"
              element={
                <PermissionGate permission="admin:feedback">
                  <AdminFeedbackPage />
                </PermissionGate>
              }
            />
            <Route path="/access-denied" element={<AccessDeniedPage />} />
            <Route path="*" element={<Navigate to="/chat" replace />} />
            </Routes>
          </BrowserRouter>
        </NotificationProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
