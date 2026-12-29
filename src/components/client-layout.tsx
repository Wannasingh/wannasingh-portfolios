"use client";

import { usePathname } from "next/navigation";
import Header from "@/components/navbar";
import Footer from "@/components/footer";
import { AuthProvider } from "@/contexts/auth-context";

export default function ClientLayout({ children }: Readonly<{ children: React.ReactNode }>) {
   const pathname = usePathname();
   const isAdmin = pathname?.startsWith("/admin");

   return (
      <AuthProvider>
         {/* Only show Public Header if NOT admin */}
         {!isAdmin && <Header />}
         
         {/* Only add padding for fixed header if NOT admin */}
         <main>
            {children}
         </main>

         {/* Only show Public Footer if NOT admin */}
         {!isAdmin && <Footer />}
      </AuthProvider>
   )
}
