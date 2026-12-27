import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { Box } from "@mui/joy";
import Preferences from "../../components/Settings/Preferences";
import Tools from "../../components/Settings/Tools";
import Integrations from "../../components/Settings/Integrations";
import IntegrationsCallback from "../../components/Settings/IntegrationsCallback";

export default function SettingsPage() {
  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "auto",
        bgcolor: "var(--bg-primary)",
        color: "var(--text-primary)",
      }}
    >
      <Routes>
        <Route
          path="*"
          element={<Navigate to="/settings/preferences" replace />}
        />
        <Route path="/preferences" element={<Preferences />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/integrations" element={<Integrations />} />
        <Route path="/integrations/callback" element={<IntegrationsCallback />} />
      </Routes>
    </Box>
  );
}
