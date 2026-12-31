"use client";
import React, { createContext, useContext } from "react";
import { EMPTY_PLUS_NOW, type PlusNow } from "@/lib/plus-now-types";
import { usePlusNowPoll } from "./use-plus-now";

interface PlusNowState {
  data: PlusNow;
  loaded: boolean;
}

const PlusNowContext = createContext<PlusNowState>({ data: EMPTY_PLUS_NOW, loaded: false });

// One shared, repeated fetch of /api/plus/now for every FTN+ promo on the news site.
export function PlusNowProvider({ children }: { children: React.ReactNode }) {
  const state = usePlusNowPoll();
  return <PlusNowContext.Provider value={state}>{children}</PlusNowContext.Provider>;
}

export function usePlusNow() {
  return useContext(PlusNowContext);
}
