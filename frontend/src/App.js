import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import config, { isTauri, applyTauriConfig } from "./config";
import ServerSetupPage from "./pages/ServerSetupPage";
import { Box } from "@mui/joy";
import MainMenu from "./components/MainMenu";
import ErrorBoundary from "./components/ErrorBoundary";
import ConversationsPage from "./pages/ConversationsPage";
import AdministrationPage from "./pages/AdministrationPage";
import SettingsPage from "./pages/SettingsPage";
import CommandPalette from "./components/CommandPalette";
import StartPage from "./pages/StartPage";
import { ConnectionsProvider } from "./contexts/ConnectionsContext";
import { SkillsProvider } from "./contexts/SkillsContext";
import { JobsProvider } from "./contexts/JobsContext";
import { SocketProvider } from "./contexts/SocketContext";
import { ConversationsProvider } from "./contexts/ConversationsContext";
import { ToastProvider } from "./contexts/ToastContext";
import { ConfirmProvider } from "./contexts/ConfirmContext";
import "./App.css";

function AppLayout() {
  return (
    <SocketProvider>
      <JobsProvider>
        <ConnectionsProvider>
          <SkillsProvider>
            <ConversationsProvider>
              <CommandPalette />
              <Box
                sx={{
                  width: "100%",
                  height: "100vh",
                  display: "flex",
                  overflow: "hidden",
                }}
              >
                <div className="main-menu-wrapper">
                  <MainMenu />
                </div>
                <ErrorBoundary>
                  <Routes>
                    <Route
                      path="*"
                      element={<Navigate to="/conversations/new" replace />}
                    />
                    <Route path="/start" element={<StartPage />} />
                    <Route
                      path="/conversations/:id"
                      element={<ConversationsPage />}
                    />
                    <Route
                      path="/administration/*"
                      element={<AdministrationPage />}
                    />
                    <Route path="/settings/*" element={<SettingsPage />} />
                  </Routes>
                </ErrorBoundary>
              </Box>
            </ConversationsProvider>
          </SkillsProvider>
        </ConnectionsProvider>
      </JobsProvider>
    </SocketProvider>
  );
}

function App() {
  const [tauriReady, setTauriReady] = useState(!isTauri);
  const [needsServerSetup, setNeedsServerSetup] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    applyTauriConfig().then(() => {
      // Show server setup only if the Tauri store returned an empty URL
      // AND there are no defaults from __RUNTIME_CONFIG__ / config.js.
      // In dev mode, the defaults (localhost:5000) are fine — skip setup.
      if (!config.API_BASE_URL) {
        setNeedsServerSetup(true);
      }
      setTauriReady(true);
    });
  }, []);

  if (!tauriReady) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "100vh",
        }}
      >
        Loading...
      </Box>
    );
  }

  if (needsServerSetup) {
    return <ServerSetupPage />;
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <ConfirmProvider>
          <BrowserRouter>
            <AppLayout />
          </BrowserRouter>
        </ConfirmProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;
