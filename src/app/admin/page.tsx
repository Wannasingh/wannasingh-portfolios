"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dbAdmin } from '../lib/admin-client';
import { Loader2 } from "lucide-react";
import { AdminStats } from "@/features/admin/admin-stats";

export default function AdminPage() {
    const [user, setUser] = useState<{ email?: string } | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    useEffect(() => {
        checkUser();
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
            <div className="h-full items-center justify-center flex">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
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
