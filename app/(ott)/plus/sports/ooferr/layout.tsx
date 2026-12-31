import type { Metadata } from "next";
import { OOFERR_PREVIEW } from "@/lib/og/partner";

export const metadata: Metadata = OOFERR_PREVIEW;

export default function OoferrSportsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
