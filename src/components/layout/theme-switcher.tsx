"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";

/** Four swatches; the active one gets a ring. */
export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Colour theme">
      {THEMES.map((t) => {
        const active = mounted && theme === t.id;
        return (
          <Tooltip key={t.id}>
            <TooltipTrigger asChild>
              <button
                role="radio"
                aria-checked={active}
                aria-label={t.label}
                onClick={() => setTheme(t.id)}
                className={cn(
                  "relative h-5 w-5 overflow-hidden rounded-full border border-sidebar-border transition-transform hover:scale-110",
                  active && "ring-1 ring-sidebar-foreground ring-offset-2 ring-offset-sidebar",
                )}
                style={{ background: `linear-gradient(135deg, ${t.swatch[0]} 50%, ${t.swatch[1]} 50%)` }}
              />
            </TooltipTrigger>
            <TooltipContent side="top">{t.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
