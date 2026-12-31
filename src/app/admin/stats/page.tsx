"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dbAdmin } from '../../lib/admin-client';
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import Link from "next/link";
import { Stat } from '../../lib/api-client';
import { LoadingState } from "@/components/ui/states";
import { AdminPageSkeleton } from "@/features/admin/admin-page-skeleton";

export default function AdminStatsPage() {
    const [stats, setStats] = useState<Stat[]>([]);
    const [loading, setLoading] = useState(true);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [formData, setFormData] = useState<Partial<Stat>>({});
    const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
    const router = useRouter();

    useEffect(() => {
        void checkAuth();
        void fetchStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function checkAuth() {
        const { data: { user } } = await dbAdmin.auth.getUser();
        if (!user) router.push("/admin/login");
    }

    async function fetchStats() {
        const { data, error } = await dbAdmin
            .from("stats")
            .select("*")
            .order("display_order", { ascending: true }).execute();

        if (!error) setStats(data || []);
        setLoading(false);
    }

    async function handleDelete(id: string) {
        const { error } = await dbAdmin.from("stats").delete().eq("id", id).execute();
        if (!error) {
            void fetchStats();
            setDeleteDialog({ open: false, id: null });
        }
    }

    async function handleSave() {
        if (editingId === "new") {
            const { error } = await dbAdmin.from("stats").insert([formData]).execute();
            if (error) return;
        } else {
            const { error } = await dbAdmin.from("stats").update(formData).eq("id", editingId).execute();
            if (error) return;
        }
        setEditingId(null);
        setFormData({});
        void fetchStats();
    }

    if (loading) {
        return (
            <LoadingState label="Loading">
                <AdminPageSkeleton variant="list" />
            </LoadingState>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 font-mono">
            <div className="container mx-auto px-6 py-12">
                <div className="flex justify-between items-center mb-8">
                    <h1 className="text-4xl font-bold">จัดการ Stats</h1>
                    <div className="flex gap-4">
                        <Button
                            onClick={() => {
                                setEditingId("new");
                                setFormData({ number: "", label: "", color: "text-blue-500", display_order: stats.length + 1, is_active: true });
                            }}
                            className="bg-green-500 hover:bg-green-600 text-white"
                        >
                            + เพิ่มใหม่
                        </Button>
                        <Link href="/admin">
                            <Button className="bg-gray-500 hover:bg-gray-600 text-white">← กลับ</Button>
                        </Link>
                    </div>
                </div>

                {editingId && (
                    <Card className="p-6 mb-8 border-2 border-black">
                        <h2 className="text-2xl font-bold mb-4">{editingId === "new" ? "เพิ่มใหม่" : "แก้ไข"}</h2>
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="stat-number" className="block font-bold mb-2">ตัวเลข</label>
                                    <input
                                        id="stat-number"
                                        type="text"
                                        value={formData.number || ""}
                                        onChange={(e) => setFormData({ ...formData, number: e.target.value })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                        placeholder="10+"
                                    />
                                </div>
                                <div>
                                    <label htmlFor="stat-label" className="block font-bold mb-2">ป้ายกำกับ</label>
                                    <input
                                        id="stat-label"
                                        type="text"
                                        value={formData.label || ""}
                                        onChange={(e) => setFormData({ ...formData, label: e.target.value })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                        placeholder="Technologies"
                                    />
                                </div>
                             </div>
                             <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="stat-color" className="block font-bold mb-2">สี (Tailwind class)</label>
                                    <select
                                        id="stat-color"
                                        value={formData.color || ""}
                                        onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                    >
                                        <option value="text-blue-500">Blue</option>
                                        <option value="text-pink-500">Pink</option>
                                        <option value="text-green-500">Green</option>
                                        <option value="text-purple-500">Purple</option>
                                        <option value="text-orange-500">Orange</option>
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="stat-order" className="block font-bold mb-2">ลำดับ</label>
                                    <input
                                        id="stat-order"
                                        type="number"
                                        value={formData.display_order || 0}
                                        onChange={(e) => setFormData({ ...formData, display_order: Number.parseInt(e.target.value) })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                    />
                                </div>
                        </div>
                            <label className="flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={formData.is_active || false}
                                    onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                                    className="w-5 h-5"
                                />
                                <span className="font-bold">เปิดใช้งาน</span>
                            </label>
                            <div className="flex gap-4">
                                <Button onClick={handleSave} className="bg-blue-500 hover:bg-blue-600 text-white">บันทึก</Button>
                                <Button onClick={() => { setEditingId(null); setFormData({}); }} className="bg-gray-500 hover:bg-gray-600 text-white">ยกเลิก</Button>
                            </div>
                        </div>
                    </Card>
                )}

                <div className="grid gap-4">
                    {stats.map((stat) => (
                        <Card key={stat.id} className="p-6 border-2 border-black">
                            <div className="flex justify-between items-center">
                                <div>
                                    <h3 className="text-xl font-bold mb-2">
                                        <span className={stat.color}>{stat.number}</span> - {stat.label}
                                    </h3>
                                    <p className="text-sm text-gray-500">
                                        ลำดับ: {stat.display_order} | Active: {stat.is_active ? "✓" : "✗"}
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <Button onClick={() => { setEditingId(stat.id); setFormData(stat); }} className="bg-yellow-500 hover:bg-yellow-600 text-white">แก้ไข</Button>
                                    <Button onClick={() => setDeleteDialog({ open: true, id: stat.id })} className="bg-red-500 hover:bg-red-600 text-white">ลบ</Button>
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>

            <Dialog open={deleteDialog.open} onOpenChange={(open) => setDeleteDialog({ open, id: null })}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>ยืนยันการลบ</DialogTitle>
                        <DialogDescription>คุณแน่ใจหรือไม่ที่จะลบรายการนี้? การกระทำนี้ไม่สามารถย้อนกลับได้</DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <Button onClick={() => setDeleteDialog({ open: false, id: null })} className="bg-gray-500 hover:bg-gray-600 text-white">ยกเลิก</Button>
                        <Button onClick={() => deleteDialog.id && handleDelete(deleteDialog.id)} className="bg-red-500 hover:bg-red-600 text-white">ลบ</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
