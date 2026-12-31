export const runtime = "edge";
import { redirect } from "next/navigation";
import { OoferrHub } from "@/components/plus/ooferr";
import { ooferrIsMainSports } from "@/lib/partners/ooferr-main";

export default async function OoferrSportsPage() {
  // When the hub is the main Sports page it lives there only.
  if (await ooferrIsMainSports()) redirect("/plus/sports");
  return <OoferrHub />;
}
