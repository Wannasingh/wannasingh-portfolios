"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dbAdmin } from '../../lib/admin-client';
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { Service } from '../../lib/api-client';
import { LoadingState } from "@/components/ui/states";
import { AdminPageSkeleton } from "@/features/admin/admin-page-skeleton";

export default function AdminServicesPage() {
    const [services, setServices] = useState<Service[]>([]);
    const [loading, setLoading] = useState(true);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [formData, setFormData] = useState<Partial<Service>>({});
    const router = useRouter();

    useEffect(() => {
        void checkAuth();
        void fetchServices();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    async function checkAuth() {
        const { data: { user } } = await dbAdmin.auth.getUser();
        if (!user) router.push("/admin/login");
    }

    async function fetchServices() {
        const { data, error } = await dbAdmin
            .from("services")
            .select("*")
            .order("display_order", { ascending: true }).execute();

        if (!error) setServices(data || []);
        setLoading(false);
    }

    async function handleDelete(id: string) {
        if (!confirm("คุณแน่ใจหรือไม่?")) return;
        const { error } = await dbAdmin.from("services").delete().eq("id", id).execute();
        if (error) alert("เกิดข้อผิดพลาด: " + error.message);
        else void fetchServices();
    }

    async function handleSave() {
        if (editingId === "new") {
            const { error } = await dbAdmin.from("services").insert([formData]).execute();
            if (error) {
                alert("เกิดข้อผิดพลาด: " + error.message);
                return;
            }
        } else {
            const { error } = await dbAdmin.from("services").update(formData).eq("id", editingId).execute();
            if (error) {
                alert("เกิดข้อผิดพลาด: " + error.message);
                return;
            }
        }
        setEditingId(null);
        setFormData({});
        void fetchServices();
    }

    const iconOptions = ["FaReact", "RiNextjsFill", "IoLogoJavascript", "FaNode", "SiDotnet", "SiOracle"];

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
                    <h1 className="text-4xl font-bold">จัดการ Services</h1>
                    <div className="flex gap-4">
                        <Button
                            onClick={() => {
                                setEditingId("new");
                                setFormData({ title: "", description: "", icon_name: "FaReact", icon_color: "#61DAFB", display_order: services.length + 1, is_active: true });
                            }}
                            className="bg-green-500 hover:bg-green-600 text-white"
                        >
                            + เพิ่มบริการใหม่
                        </Button>
                        <Link href="/admin">
                            <Button className="bg-gray-500 hover:bg-gray-600 text-white">← กลับ</Button>
                        </Link>
                    </div>
                </div>

                {editingId && (
                    <Card className="p-6 mb-8 border-2 border-black">
                        <h2 className="text-2xl font-bold mb-4">{editingId === "new" ? "เพิ่มบริการใหม่" : "แก้ไขบริการ"}</h2>
                        <div className="space-y-4">
                            <div>
                                <label htmlFor="service-title" className="block font-bold mb-2">ชื่อบริการ</label>
                                <input
                                    id="service-title"
                                    type="text"
                                    value={formData.title || ""}
                                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                    className="w-full px-4 py-2 border-2 border-black rounded"
                                />
                            </div>
                            <div>
                                <label htmlFor="service-desc" className="block font-bold mb-2">คำอธิบาย</label>
                                <textarea
                                    id="service-desc"
                                    value={formData.description || ""}
                                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                    className="w-full px-4 py-2 border-2 border-black rounded"
                                    rows={3}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="service-icon" className="block font-bold mb-2">Icon</label>
                                    <select
                                        id="service-icon"
                                        value={formData.icon_name || ""}
                                        onChange={(e) => setFormData({ ...formData, icon_name: e.target.value })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                    >
                                        {iconOptions.map((icon) => (
                                            <option key={icon} value={icon}>{icon}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="service-color" className="block font-bold mb-2">สี Icon (Hex)</label>
                                    <input
                                        id="service-color"
                                        type="text"
                                        value={formData.icon_color || ""}
                                        onChange={(e) => setFormData({ ...formData, icon_color: e.target.value })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                        placeholder="#61DAFB"
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="service-order" className="block font-bold mb-2">ลำดับการแสดง</label>
                                    <input
                                        id="service-order"
                                        type="number"
                                        value={formData.display_order || 0}
                                        onChange={(e) => setFormData({ ...formData, display_order: Number.parseInt(e.target.value) })}
                                        className="w-full px-4 py-2 border-2 border-black rounded"
                                    />
                                </div>
                                <div>
                                    <label className="flex items-center gap-2 mt-8">
                                        <input
                                            type="checkbox"
                                            checked={formData.is_active || false}
                                            onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                                            className="w-5 h-5"
                                        />
                                        <span className="font-bold">เปิดใช้งาน</span>
                                    </label>
                                </div>
                            </div>
                            <div className="flex gap-4">
                                <Button onClick={handleSave} className="bg-blue-500 hover:bg-blue-600 text-white">บันทึก</Button>
                                <Button onClick={() => { setEditingId(null); setFormData({}); }} className="bg-gray-500 hover:bg-gray-600 text-white">ยกเลิก</Button>
                            </div>
                        </div>
                    </Card>
                )}

                <div className="grid gap-4">
                    {services.map((service) => (
                        <Card key={service.id} className="p-6 border-2 border-black">
                            <div className="flex justify-between items-start">
                                <div>
                                    <h3 className="text-xl font-bold mb-2">{service.title}</h3>
                                    <p className="text-gray-600 mb-2">{service.description}</p>
                                    <p className="text-sm text-gray-500">
                                        Icon: {service.icon_name} | สี: {service.icon_color} | ลำดับ: {service.display_order} | Active: {service.is_active ? "✓" : "✗"}
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <Button onClick={() => { setEditingId(service.id); setFormData(service); }} className="bg-yellow-500 hover:bg-yellow-600 text-white">แก้ไข</Button>
                                    <Button onClick={() => handleDelete(service.id)} className="bg-red-500 hover:bg-red-600 text-white">ลบ</Button>
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>
            </div>
        </div>
    );
}
