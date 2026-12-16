import "server-only";
import { cookies } from "next/headers";

/** Whether to show Apple Calendar events (default yes). Set by the checkbox on Calendar and Today. */
export async function showApple() {
  return (await cookies()).get("hq_apple")?.value !== "0";
}
