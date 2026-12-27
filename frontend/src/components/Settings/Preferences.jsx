import React, { useState } from "react";
import {
  Box,
  Typography,
  FormControl,
  FormHelperText,
  FormLabel,
  Select,
  Option,
  Card,
} from "@mui/joy";
import { useColorScheme } from "@mui/joy/styles";
import { useTranslation } from "react-i18next";
import LanguageOutlined from "@mui/icons-material/LanguageOutlined";


const VOICE_LANGUAGES = [
  { code: "", labelKey: "voiceLangBrowserDefault" },
  { code: "en-US", labelKey: "voiceLangEnUS" },
  { code: "en-GB", labelKey: "voiceLangEnGB" },
  { code: "es-ES", labelKey: "voiceLangEsES" },
  { code: "es-MX", labelKey: "voiceLangEsMX" },
  { code: "fr-FR", labelKey: "voiceLangFrFR" },
  { code: "de-DE", labelKey: "voiceLangDeDe" },
  { code: "it-IT", labelKey: "voiceLangItIT" },
  { code: "pt-BR", labelKey: "voiceLangPtBR" },
  { code: "pt-PT", labelKey: "voiceLangPtPT" },
  { code: "zh-CN", labelKey: "voiceLangZhCN" },
  { code: "zh-TW", labelKey: "voiceLangZhTW" },
  { code: "ja-JP", labelKey: "voiceLangJaJP" },
  { code: "ko-KR", labelKey: "voiceLangKoKR" },
  { code: "ru-RU", labelKey: "voiceLangRuRU" },
  { code: "ar-SA", labelKey: "voiceLangArSA" },
  { code: "hi-IN", labelKey: "voiceLangHiIN" },
  { code: "nl-NL", labelKey: "voiceLangNlNL" },
  { code: "pl-PL", labelKey: "voiceLangPlPL" },
  { code: "sv-SE", labelKey: "voiceLangSvSE" },
  { code: "da-DK", labelKey: "voiceLangDaDK" },
  { code: "fi-FI", labelKey: "voiceLangFiFI" },
  { code: "nb-NO", labelKey: "voiceLangNbNO" },
  { code: "tr-TR", labelKey: "voiceLangTrTR" },
  { code: "uk-UA", labelKey: "voiceLangUkUA" },
  { code: "cs-CZ", labelKey: "voiceLangCsCZ" },
  { code: "ro-RO", labelKey: "voiceLangRoRO" },
  { code: "el-GR", labelKey: "voiceLangElGR" },
  { code: "he-IL", labelKey: "voiceLangHeIL" },
  { code: "th-TH", labelKey: "voiceLangThTH" },
  { code: "vi-VN", labelKey: "voiceLangViVN" },
  { code: "id-ID", labelKey: "voiceLangIdID" },
  { code: "ms-MY", labelKey: "voiceLangMsMY" },
  { code: "ca-ES", labelKey: "voiceLangCaES" },
  { code: "gl-ES", labelKey: "voiceLangGlES" },
  { code: "eu-ES", labelKey: "voiceLangEuES" },
];

/* ── Mini-mockup card for theme preview ──────────────────────────────────── */

function ThemePreviewCard({
  bgColor,
  barColor,
  textColor,
  accentDot,
  inputBg,
}) {
  return (
    <Box
      sx={{
        width: "100%",
        aspectRatio: "4 / 3",
        bgcolor: bgColor,
        borderRadius: "sm",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        p: 1.2,
        gap: 0.8,
      }}
    >
      {/* Top bar with pill */}
      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
        <Box
          sx={{
            width: 48,
            height: 12,
            bgcolor: barColor,
            borderRadius: 99,
          }}
        />
      </Box>
      {/* Text lines */}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, flex: 1 }}>
        <Box
          sx={{
            width: "40%",
            height: 5,
            bgcolor: textColor,
            borderRadius: 99,
            opacity: 0.5,
          }}
        />
        <Box
          sx={{
            width: "55%",
            height: 5,
            bgcolor: textColor,
            borderRadius: 99,
            opacity: 0.4,
          }}
        />
        <Box
          sx={{
            width: "45%",
            height: 5,
            bgcolor: textColor,
            borderRadius: 99,
            opacity: 0.4,
          }}
        />
      </Box>
      {/* Bottom input area */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.8 }}>
        <Box
          sx={{
            flex: 1,
            height: 16,
            bgcolor: inputBg,
            borderRadius: "xs",
          }}
        />
        <Box
          sx={{
            width: 10,
            height: 10,
            borderRadius: "50%",
            bgcolor: accentDot,
            flexShrink: 0,
          }}
        />
      </Box>
    </Box>
  );
}

/* ── Split (Auto) preview card ───────────────────────────────────────────── */

function AutoThemePreviewCard() {
  return (
    <Box
      sx={{
        width: "100%",
        aspectRatio: "4 / 3",
        borderRadius: "sm",
        overflow: "hidden",
        display: "flex",
        position: "relative",
      }}
    >
      {/* Left half – light */}
      <Box
        sx={{
          flex: 1,
          bgcolor: "#ffffff",
          display: "flex",
          flexDirection: "column",
          p: 1.2,
          gap: 0.8,
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <Box
            sx={{ width: 24, height: 12, bgcolor: "#d9d9e3", borderRadius: 99 }}
          />
        </Box>
        <Box
          sx={{ display: "flex", flexDirection: "column", gap: 0.5, flex: 1 }}
        >
          <Box
            sx={{
              width: "60%",
              height: 5,
              bgcolor: "#565869",
              borderRadius: 99,
              opacity: 0.5,
            }}
          />
          <Box
            sx={{
              width: "80%",
              height: 5,
              bgcolor: "#565869",
              borderRadius: 99,
              opacity: 0.4,
            }}
          />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Box
            sx={{ flex: 1, height: 16, bgcolor: "#f7f7f8", borderRadius: "xs" }}
          />
        </Box>
      </Box>
      {/* Right half – dark */}
      <Box
        sx={{
          flex: 1,
          bgcolor: "#343541",
          display: "flex",
          flexDirection: "column",
          p: 1.2,
          gap: 0.8,
        }}
      >
        <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
          <Box
            sx={{ width: 24, height: 12, bgcolor: "#565869", borderRadius: 99 }}
          />
        </Box>
        <Box
          sx={{ display: "flex", flexDirection: "column", gap: 0.5, flex: 1 }}
        >
          <Box
            sx={{
              width: "60%",
              height: 5,
              bgcolor: "#c5c5d2",
              borderRadius: 99,
              opacity: 0.5,
            }}
          />
          <Box
            sx={{
              width: "80%",
              height: 5,
              bgcolor: "#c5c5d2",
              borderRadius: 99,
              opacity: 0.4,
            }}
          />
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Box
            sx={{ flex: 1, height: 16, bgcolor: "#40414f", borderRadius: "xs" }}
          />
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              bgcolor: "#10a37f",
              flexShrink: 0,
            }}
          />
        </Box>
      </Box>
    </Box>
  );
}

/* ── Theme option configs ────────────────────────────────────────────────── */

const THEME_OPTIONS = [
  {
    value: "light",
    labelKey: "themeLight",
    preview: (
      <ThemePreviewCard
        bgColor="#ffffff"
        barColor="#d9d9e3"
        textColor="#565869"
        accentDot="#10a37f"
        inputBg="#f7f7f8"
      />
    ),
  },
  {
    value: "system",
    labelKey: "themeAuto",
    preview: <AutoThemePreviewCard />,
  },
  {
    value: "dark",
    labelKey: "themeDark",
    preview: (
      <ThemePreviewCard
        bgColor="#343541"
        barColor="#565869"
        textColor="#c5c5d2"
        accentDot="#10a37f"
        inputBg="#40414f"
      />
    ),
  },
];

export default function Preferences() {
  const { mode: theme, setMode } = useColorScheme();
  const { t, i18n } = useTranslation("Settings");

  const [voiceLanguage, setVoiceLanguage] = useState(() => localStorage.getItem("voice_language") || "");

  const handleLanguageChange = (value) => {
    localStorage.setItem("language", value);
    i18n.changeLanguage(value);
  };

  const handleVoiceLanguageChange = (value) => {
    localStorage.setItem("voice_language", value);
    setVoiceLanguage(value);
  };

  return (
    <Box
      sx={{
        flex: 1,
        p: { xs: 2, sm: 3, md: 4 },
        overflow: "auto",
      }}
    >
      <Box sx={{ maxWidth: 960, mx: "auto" }}>
        <Box sx={{ mb: 4 }}>
          <Typography
            level="h2"
            sx={{
              mb: 1,
              color: "var(--text-primary)",
              fontWeight: 700,
              fontSize: { xs: "1.5rem", md: "1.75rem" },
            }}
          >
            {t("preferences")}
          </Typography>
        </Box>

        {/* ── Appearance ──────────────────────────────────────────────── */}
        <Card variant="outlined" sx={{ width: "100%", mb: 3 }}>
          <Typography level="title-md" sx={{ mb: 1 }}>
            {t("appearance")}
          </Typography>
          <Typography level="body-sm" sx={{ mb: 2, color: "text.secondary" }}>
            {t("colorMode")}
          </Typography>

          <Box
            sx={{
              display: "flex",
              gap: 3,
              flexWrap: "wrap",
            }}
          >
            {THEME_OPTIONS.map((opt) => (
              <Box
                key={opt.value}
                onClick={() => setMode(opt.value)}
                sx={{
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 1,
                  width: { xs: 120, sm: 150 },
                }}
              >
                <Box
                  sx={{
                    width: "100%",
                    borderRadius: "md",
                    overflow: "hidden",
                    border: "3px solid",
                    borderColor:
                      theme === opt.value ? "primary.400" : "transparent",
                    boxShadow:
                      theme === opt.value
                        ? "0 0 0 1px var(--joy-palette-primary-400)"
                        : "none",
                    transition: "border-color 0.15s, box-shadow 0.15s",
                    "&:hover": {
                      borderColor:
                        theme === opt.value ? "primary.400" : "neutral.300",
                    },
                  }}
                >
                  {opt.preview}
                </Box>
                <Typography
                  level="body-sm"
                  sx={{
                    fontWeight: theme === opt.value ? 700 : 400,
                    color:
                      theme === opt.value
                        ? "primary.plainColor"
                        : "text.secondary",
                  }}
                >
                  {t(opt.labelKey)}
                </Typography>
              </Box>
            ))}
          </Box>
        </Card>

        {/* ── Language ─────────────────────────────────────────────────── */}
        <Card variant="outlined" sx={{ width: "100%" }}>
          <Typography level="title-md" sx={{ mb: 1 }}>
            {t("language")}
          </Typography>
          <Typography level="body-sm" sx={{ mb: 2, color: "text.secondary" }}>
            {t("languageDescription")}
          </Typography>

          <Box sx={{ display: "flex", flexDirection: "column", gap: 3 }}>
            <FormControl>
              <FormLabel>{t("language")}</FormLabel>
              <Select
                value={i18n.language}
                onChange={(_, value) => handleLanguageChange(value ?? "en")}
                startDecorator={<LanguageOutlined />}
                sx={{ maxWidth: 320 }}
              >
                <Option value="en">{t("languageEn")}</Option>
                <Option value="es">{t("languageEs")}</Option>
                <Option value="fr">{t("languageFr")}</Option>
                <Option value="nl">{t("languageNl")}</Option>
              </Select>
            </FormControl>

            <FormControl>
              <FormLabel>{t("voiceRecognitionLanguage")}</FormLabel>
              <Select
                value={voiceLanguage}
                onChange={(_, value) => handleVoiceLanguageChange(value ?? "")}
                placeholder={t("selectLanguage")}
                sx={{ maxWidth: 320 }}
              >
                {VOICE_LANGUAGES.map((lang) => (
                  <Option key={lang.code} value={lang.code}>
                    {t(lang.labelKey)}
                    {lang.code ? ` (${lang.code})` : ""}
                  </Option>
                ))}
              </Select>
              <FormHelperText>{t("voiceHelperText")}</FormHelperText>
            </FormControl>
          </Box>
        </Card>
      </Box>
    </Box>
  );
}
