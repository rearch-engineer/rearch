import React from "react";
import { useNavigate, useLocation } from "react-router-dom";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import BuildIcon from "@mui/icons-material/Build";
import HubIcon from "@mui/icons-material/Hub";
import Box from "@mui/joy/Box";
import Typography from "@mui/joy/Typography";
import { useTranslation } from "react-i18next";

const SettingsSidebarMenu = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation("Settings");

  const menuItems = [
    {
      label: t("preferences"),
      path: "/settings/preferences",
      icon: <SettingsOutlined />,
    },
  ];

  const toolsItems = [
    { label: t("githubCopilot"), path: "/settings/tools", icon: <BuildIcon /> },
    { label: t("integrations"), path: "/settings/integrations", icon: <HubIcon /> },
  ];

  const renderItem = (item) => (
    <div
      key={item.path}
      className={`conversation-item ${location.pathname === item.path || location.pathname.startsWith(item.path + "/") ? "active" : ""}`}
      onClick={() => navigate(item.path)}
    >
      <div className="conversation-info">
        <div
          className="conversation-title"
          style={{ display: "flex", alignItems: "center", gap: 8 }}
        >
          {item.icon}
          {item.label}
        </div>
      </div>
    </div>
  );

  return (
    <div className="conversations">
      <div className="main-menu-nav-item" onClick={() => navigate("/")}>
        <ChevronLeftIcon sx={{ fontSize: 20, color: "var(--text-tertiary)" }} />
        <span>{t("back")}</span>
      </div>

      <Box className="main-menu-section-title" sx={{ color: "#5E5E5E" }}>
        <Typography level="body-sm" sx={{ color: "inherit" }}>
          {t("settings")}
        </Typography>
      </Box>
      {menuItems.map(renderItem)}

      <Box className="main-menu-section-title" sx={{ color: "#5E5E5E" }}>
        <Typography level="body-sm" sx={{ color: "inherit" }}>
          {t("tools")}
        </Typography>
      </Box>
      {toolsItems.map(renderItem)}
    </div>
  );
};

export default SettingsSidebarMenu;
