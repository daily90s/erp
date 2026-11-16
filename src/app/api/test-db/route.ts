import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
    try {
        const count = await prisma.departments.count();

        return NextResponse.json({
            success: true,
            message: "MySQL 연결 성공",
            departmentCount: count,
        });
    } catch (error) {
        console.error("DB 연결 오류:", error);

        return NextResponse.json(
            { success: false, message: "MySQL 연결 실패" },
            { status: 500 }
        );
    }
}