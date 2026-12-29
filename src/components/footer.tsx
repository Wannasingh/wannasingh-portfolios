"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { db } from "@/app/lib/api-client";
import { LiveClock } from "@/components/live-clock";

interface Socials {
  github: string;
  linkedin: string;
  twitter: string;
  email: string;
}

const DEFAULT_SOCIALS: Socials = {
  github: "https://github.com/wannasingh",
  linkedin: "https://linkedin.com/in/wannasingh",
  twitter: "",
  email: "wannasingh.khan@gmail.com",
};

/** PF-15 redesign: a dashed rule, three quiet columns, then the clock line. */
export default function Footer() {
  const [socials, setSocials] = useState<Socials>(DEFAULT_SOCIALS);

  useEffect(() => {
    db.from("profile")
      .select("github_link, linkedin_link, twitter_link, email")
      .single()
      .then(({ data }) => {
        if (!data) return;
        setSocials({
          github: data.github_link || DEFAULT_SOCIALS.github,
          linkedin: data.linkedin_link || DEFAULT_SOCIALS.linkedin,
          twitter: data.twitter_link || "",
          email: data.email || DEFAULT_SOCIALS.email,
        });
      })
      .catch(() => undefined);
  }, []);

  const links = [
    { name: "GitHub", href: socials.github },
    { name: "LinkedIn", href: socials.linkedin },
    ...(socials.twitter ? [{ name: "X", href: socials.twitter }] : []),
    { name: "Email", href: `mailto:${socials.email}` },
  ];

  return (
    <footer className="mx-auto max-w-2xl px-6 pb-16 text-[13px]">
      <div className="rule-dashed grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_6.5rem] gap-4 py-10">
        <div>
          <p className="mb-2 text-foreground">Site</p>
          <ul className="space-y-0.5 text-muted-foreground">
            {[
              { name: "Work", href: "/portfolio" },
              { name: "Blog", href: "/blog" },
              { name: "About", href: "/about" },
            ].map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-foreground">
                  {l.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-2 text-foreground">Now</p>
          <ul className="space-y-0.5 text-muted-foreground">
            <li>Rust · MariaDB Galera</li>
            <li>Writing on the blog</li>
            <li>
              <Link href="/hire-me" className="hover:text-foreground">
                Open to work
              </Link>
            </li>
          </ul>
        </div>
        <div className="text-right">
          <p className="mb-2 text-foreground">Links</p>
          <ul className="space-y-0.5 text-muted-foreground">
            {links.map((l) => (
              <li key={l.name}>
                <a
                  href={l.href}
                  target={l.href.startsWith("http") ? "_blank" : undefined}
                  rel="noopener noreferrer"
                  className="hover:text-foreground"
                >
                  {l.name}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="rule-dashed flex items-center justify-between pt-8 text-muted-foreground">
        <LiveClock />
        <span>Updated – {new Date().toLocaleDateString("en-GB", { month: "short", year: "numeric" })} ©</span>
      </div>
    </footer>
  );
}
