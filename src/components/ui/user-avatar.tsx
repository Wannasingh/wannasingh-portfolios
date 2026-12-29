import { UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { cn } from "@/lib/utils";

/** A person's picture through the media proxy, or a neutral icon. */
export function UserAvatar({
  src,
  name,
  className,
}: Readonly<{
  src: string | null | undefined;
  name: string;
  className?: string;
}>) {
  return (
    <Avatar className={cn("h-8 w-8 border border-border", className)}>
      {src && (
        <AvatarImage
          src={resolveImageUrl(src)}
          alt={name}
          referrerPolicy="no-referrer"
          className="object-cover"
        />
      )}
      <AvatarFallback className="bg-muted">
        <UserRound
          className="h-1/2 w-1/2 text-muted-foreground"
          aria-label={name}
        />
      </AvatarFallback>
    </Avatar>
  );
}
