import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import type { Experience, Profile } from "@/app/lib/api-client";
import { AboutSection, DEFAULT_BIO } from "@/features/profile/about-section";

vi.mock("next/image", () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element -- test double for next/image
  default: (props: { alt: string }) => <img alt={props.alt} />,
}));

const profile = {
  name: "Custom Test Name",
  role: "Custom Test Role",
  bio_short: "Custom Bio Short",
  avatar_url: "/custom-avatar.jpg",
  email: "test@example.com",
  github_link: "https://github.com/test",
  linkedin_link: "https://linkedin.com/in/test",
} as Profile;

const experiences: Experience[] = [
  { id: "1", period: "2020 - 2022", title: "DBA", description: "DB stuff", type: "work", display_order: 1 },
  { id: "2", period: "2022 - 2024", title: "Frontend Dev", description: "React stuff", type: "work", display_order: 2 },
  { id: "3", period: "2020 - 2024", title: "University Degree", description: "English stuff", type: "education", display_order: 3 },
];

describe("AboutSection", () => {
  it("renders the bio, experience and education from the database", () => {
    render(<AboutSection profile={profile} experiences={experiences} />);
    expect(screen.getByText("Custom Bio Short")).toBeInTheDocument();
    expect(screen.getByText("DBA")).toBeInTheDocument();
    expect(screen.getByText("React stuff")).toBeInTheDocument();
    expect(screen.getByText("University Degree")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Custom Test Name" })).toBeInTheDocument();
  });

  it("falls back to defaults when the profile and CV are missing", () => {
    render(<AboutSection profile={null} experiences={[]} />);
    expect(screen.getByText(DEFAULT_BIO)).toBeInTheDocument();
    expect(screen.getByText("B.A. in International Business English")).toBeInTheDocument();
    expect(screen.queryByText("Experience")).not.toBeInTheDocument();
  });
});
