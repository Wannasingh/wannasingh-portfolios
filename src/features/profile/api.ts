// Profile and CV data. Every page that shows the owner's details reads it from here.

import { db, type Availability, type Experience, type Profile, type Service } from "@/app/lib/api-client";

export const FALLBACK_EMAIL = "wannasingh.khan@gmail.com";

async function rows<T>(query: PromiseLike<{ data: unknown }>): Promise<T[]> {
  const { data } = await query;
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function getProfile(): Promise<Profile | null> {
  const { data } = await db.from("profile").select("*").single().execute();
  return (data as Profile | null) ?? null;
}

export function listExperiences(): Promise<Experience[]> {
  return rows<Experience>(db.from("experiences").select("*").order("display_order", { ascending: true }).execute());
}

export function listAvailability(): Promise<Availability[]> {
  return rows<Availability>(db.from("availability").select("*").order("display_order", { ascending: true }).execute());
}

export function listServices(): Promise<Service[]> {
  return rows<Service>(db.from("services").select("*").order("display_order", { ascending: true }).execute());
}

/** Resolves to null instead of throwing: pages render their fallbacks when the profile is missing. */
export async function getProfileSafe(): Promise<Profile | null> {
  try {
    return await getProfile();
  } catch {
    return null;
  }
}

/** Same for lists: an unavailable table renders as empty. */
export async function safeList<T>(load: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load();
  } catch {
    return [];
  }
}
