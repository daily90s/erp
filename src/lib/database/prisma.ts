import { PrismaClient } from "@/generated/prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import {
    createSqlComment,
    isSqlLoggingEnabled,
    logPrismaQuery,
} from "@/lib/logging/sql-logger";

/**
 * Prisma Client 초기화입니다.
 *
 * 기존 MySQL 연결 및 UTC 정책은 유지합니다.
 * SQL 로깅이 활성화되었을 때만 이벤트 및 SQL 주석을 사용합니다.
 * 프로세스당 클라이언트 생성 시 이벤트를 한 번 등록합니다.
 */
function createPrismaClient() {
    const sqlEnabled = isSqlLoggingEnabled();

    const adapter = new PrismaMariaDb({
        host: process.env.DB_HOST!,
        port: Number(process.env.DB_PORT ?? 3306),
        user: process.env.DB_USER!,
        password: process.env.DB_PASSWORD!,
        database: process.env.DB_NAME!,
        connectionLimit: 5,

        // MySQL 연결 세션의 시간대를 UTC로 통일
        timezone: "+00:00",
    });

    if (!sqlEnabled) {
        return new PrismaClient({ adapter });
    }

    const client = new PrismaClient({
        adapter,
        log: [{ emit: "event", level: "query" }],
        comments: [createSqlComment],
    });

    client.$on("query", logPrismaQuery);

    return client;
}

/** 개발 서버 Hot Reload 시 기존 Prisma Client를 재사용합니다. */
const globalForPrisma = globalThis as unknown as {
    prisma?: PrismaClient;
};

export const prisma: PrismaClient =
    globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}
