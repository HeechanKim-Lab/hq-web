"use client";
import { createContext, useContext } from "react";

// The user's areas (from hq.config.json), available to every component without passing them down.
const Ctx = createContext({});

export function AreasProvider({ areas, children }) {
  return <Ctx.Provider value={areas || {}}>{children}</Ctx.Provider>;
}

export const useAreas = () => useContext(Ctx);

/** The signature element: a strip of coloured labelling tape, one colour per area. */
export function Tape({ area, children, small }) {
  const areas = useAreas();
  const known = area && Object.hasOwn(areas, area);
  return <span className={`tape ${known ? `a-${area}` : "none"} ${small ? "small" : ""}`}>{children ?? (known ? areas[area].option : "No area")}</span>;
}
