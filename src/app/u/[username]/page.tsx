import type { Metadata } from "next";
import UserProfilePage from "@/features/profile/user-profile-page";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${decodeURIComponent(username)}` };
}

export default async function Page({ params }: Props) {
  const { username } = await params;
  return <UserProfilePage username={decodeURIComponent(username)} />;
}
