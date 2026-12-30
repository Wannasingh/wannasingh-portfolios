"use client";

import { useEffect, useState } from "react";

const formatter = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Bangkok",
});

/** "Bangkok, 19:07 ICT" that ticks; renders a stable placeholder on the server. */
export function LiveClock({ city = "Bangkok" }: Readonly<{ city?: string }>) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <span className="tabular-nums">
      {city}, {now ? formatter.format(now) : "--:--"} ICT
    </span>
  );
}
