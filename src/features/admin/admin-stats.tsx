"use client";

import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FolderGit2, Code2, Briefcase, Layers } from "lucide-react";
import { useEffect, useState } from "react";
import { db } from '@/app/lib/api-client';
import { Skeleton } from "@/components/ui/skeleton";
import { LoadingState } from "@/components/ui/states";

export function AdminStats() {
    const [counts, setCounts] = useState({
        projects: 0,
        skills: 0,
        experiences: 0,
        availability: 0
    });
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        async function fetchCounts() {
            const { count: projectsCount } = await db.from('projects').select('*', { count: 'exact', head: true }).execute();
            const { count: skillsCount } = await db.from('skills').select('*', { count: 'exact', head: true }).execute();
            const { count: expCount } = await db.from('experiences').select('*', { count: 'exact', head: true }).execute();
            const { count: availCount } = await db.from('availability').select('*', { count: 'exact', head: true }).execute();

            setCounts({
                projects: projectsCount || 0,
                skills: skillsCount || 0,
                experiences: expCount || 0,
                availability: availCount || 0
            });
            setLoading(false);
        }
        void fetchCounts();
    }, []);

    const stats = [
        {
            title: "Total Projects",
            value: counts.projects,
            icon: FolderGit2,
            color: "text-orange-500",
            bg: "bg-orange-500/10"
        },
        {
            title: "Total Skills",
            value: counts.skills,
            icon: Code2,
            color: "text-green-500",
            bg: "bg-green-500/10"
        },
        {
            title: "Timeline Entries",
            value: counts.experiences,
            icon: Briefcase,
            color: "text-purple-500",
            bg: "bg-purple-500/10"
        },
        {
            title: "Availability Status",
            value: counts.availability,
            icon: Layers, // or any other icon
            color: "text-pink-500",
            bg: "bg-pink-500/10"
        }
    ];

    if (loading) {
        return (
            <LoadingState label="Loading stats" className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                    <Card key={i}>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-8 w-8 rounded-lg" />
                        </CardHeader>
                        <CardContent>
                            <Skeleton className="h-8 w-16" />
                        </CardContent>
                    </Card>
                ))}
            </LoadingState>
        )
    }

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.map((stat) => (
                <Card key={stat.title}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">
                            {stat.title}
                        </CardTitle>
                        <div className={`p-2 rounded-lg ${stat.bg}`}>
                            <stat.icon className={`h-4 w-4 ${stat.color}`} />
                        </div>
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{stat.value}</div>
                    </CardContent>
                </Card>
            ))}
        </div>
    );
}
