import { useEffect, useState } from "react";
export function readPref(key: string) {
  try {
    return localStorage.getItem("cloud-agent:" + key);
  } catch {
    return null;
  }
}
export function savePref(key: string, value: string) {
  try {
    localStorage.setItem("cloud-agent:" + key, value);
  } catch {
    /* private browsing */
  }
}
export function useNarrow(query = "(max-width: 940px)") {
  const [small, setSmall] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const change = () => setSmall(mq.matches);
    change();
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, [query]);
  return small;
}
