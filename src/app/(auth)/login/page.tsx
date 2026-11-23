import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifyAccessToken } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import LoginForm from "./LoginForm";

/**
 * 로그인 페이지
 *
 * 이미 인증된 사용자는 ERP 메인 화면으로 이동합니다.
 */
export default async function LoginPage() {
    const cookieStore = await cookies();
    const token = cookieStore.get("access_token")?.value;

    if (token) {
        const payload = await verifyAccessToken(token);

        if (payload) {
            const user = await prisma.users.findUnique({
                where: { user_id: payload.userId },
                select: { is_active: true },
            });

            if (user?.is_active) {
                redirect("/");
            }
        }
    }

    return <LoginForm />;
}