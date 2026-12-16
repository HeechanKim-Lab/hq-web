"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export const APPLE_COOKIE = "hq_apple";

/** Show or hide events from your linked calendars (Apple, Google, Outlook). Remembered in this browser (a cookie the server reads). */
export default function AppleToggle({ on }) {
  const router = useRouter();
  const [checked, setChecked] = useState(on);
  const [pending, start] = useTransition();
  return (
    <label className={`apple-toggle ${pending ? "busy" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          const v = e.target.checked;
          setChecked(v);
          document.cookie = `${APPLE_COOKIE}=${v ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
          start(() => router.refresh());
        }}
      />
      <i className="dot apple" aria-hidden="true" />
      My calendars
    </label>
  );
}
