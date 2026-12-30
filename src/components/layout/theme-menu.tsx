"use client";

import { Palette } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { IconButton } from "@/components/layout/icon-button";
import { ThemeSwitcher } from "@/components/layout/theme-switcher";

/** Palette icon that opens the theme swatches. */
export function ThemeMenu() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconButton label="Theme">
          <Palette />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-auto p-3">
        <ThemeSwitcher />
      </PopoverContent>
    </Popover>
  );
}
