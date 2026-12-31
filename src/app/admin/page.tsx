"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dbAdmin } from '../lib/admin-client';
import { AdminStats } from "@/features/admin/admin-stats";
import { LoadingState } from "@/components/ui/states";
import { AdminPageSkeleton } from "@/features/admin/admin-page-skeleton";

export default function AdminPage() {
    const [user, setUser] = useState<{ email?: string } | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        void checkUser();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function checkUser() {
        const { data: { user } } = await dbAdmin.auth.getUser();

        if (!user) {
            router.push("/admin/login");
            return;
        }

        // getUser only answers for accounts with the Admin role (PF-15).
        setUser(user);
        setLoading(false);
    }

    if (loading) {
        return (
            <LoadingState label="Loading">
                <AdminPageSkeleton variant="list" />
            </LoadingState>
        );
    }

    return (
        <div className="space-y-8">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
                <p className="text-muted-foreground">
                    Welcome back, {user?.email}. Here is an overview of your portfolio content.
                </p>
            </div>

            <AdminStats />
        </div>
    );
}
