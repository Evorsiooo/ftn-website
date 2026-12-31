"use client";
import React, { createContext, useContext, useState, useEffect } from "react";

interface SocialLink {
  id: string;
  name: string;
  url: string;
}

interface SiteConfigContextType {
  streamUrl: string;
  webradioEnabled: boolean;
  ftnPlusAccess: "public" | "members_only";
  /** Who can send radio problem reports (Settings > Sign-in). "off" hides the report button. */
  reportsAccess: "public" | "members_only" | "off";
  discordUrl: string;
  socialLinks: SocialLink[];
  /** Ooferr Sports is the main Sports page (Settings > Site). */
  ooferrMainSports: boolean;
  /** False until the saved settings have arrived, for pages that would otherwise flash the default. */
  loaded: boolean;
}

const DEFAULTS: SiteConfigContextType = {
  streamUrl: "https://icecast.ftnmedia.org/live.mp3",
  webradioEnabled: true,
  ftnPlusAccess: "public",
  reportsAccess: "public",
  ooferrMainSports: false,
  loaded: false,
  discordUrl: "https://discord.gg/ftn",
  socialLinks: [
    { id: "sl-discord", name: "Discord Server", url: "https://discord.gg/ftn" },
    { id: "sl-roblox", name: "Roblox Group", url: "https://www.roblox.com" },
    { id: "sl-youtube", name: "YouTube Channel", url: "https://www.youtube.com" },
  ],
};

const SiteConfigContext = createContext<SiteConfigContextType>(DEFAULTS);

export function SiteConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<SiteConfigContextType>(DEFAULTS);

  useEffect(() => {
    fetch("/api/radio/config")
      .then((res) => res.json())
      .then((data: any) => {
        if (!data) return;
        setConfig((prev) => ({
          streamUrl: data.streamUrl || prev.streamUrl,
          webradioEnabled: data.webradioEnabled !== undefined ? data.webradioEnabled : prev.webradioEnabled,
          ftnPlusAccess: data.ftnPlusAccess === "members_only" ? "members_only" : data.ftnPlusAccess === "public" ? "public" : prev.ftnPlusAccess,
          reportsAccess: data.reportsAccess === "members_only" || data.reportsAccess === "off" ? data.reportsAccess : "public",
          discordUrl: data.discordUrl || prev.discordUrl,
          ooferrMainSports: data.ooferrMainSports === true,
          loaded: true,
          socialLinks: Array.isArray(data.socialLinks) && data.socialLinks.length > 0 ? data.socialLinks : prev.socialLinks,
        }));
      })
      .catch(() => setConfig((prev) => ({ ...prev, loaded: true })));
  }, []);

  return <SiteConfigContext.Provider value={config}>{children}</SiteConfigContext.Provider>;
}

export function useSiteConfig() {
  return useContext(SiteConfigContext);
}
