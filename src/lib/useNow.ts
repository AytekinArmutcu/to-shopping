import { useEffect, useState } from 'react';

/**
 * Die aktuelle Zeit, jede Minute neu.
 *
 * Fuer Anzeigen, die von der Uhr abhaengen, nicht von den Daten: "heute",
 * "gestern", "diese Woche". Ohne diesen Haken stuende nach Mitternacht noch
 * "zuletzt heute 23:50" da, bis zufaellig etwas anderes neu zeichnet.
 */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);

  return now;
}
