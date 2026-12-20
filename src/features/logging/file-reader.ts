import {
    constants,
} from "node:fs";

import {
    lstat,
    open,
    opendir,
    realpath,
} from "node:fs/promises";

import path from "node:path";

import {
    promisify,
} from "node:util";

import {
    gunzip,
} from "node:zlib";

import {
    LOG_CATEGORIES,
    LOG_PROCESSES,
    LOG_VIEWER_LIMITS,
} from "./policy";

import type {
    LogCategory,
    LogProcess,
    LogQuery,
} from "./types";

import {
    getLogDateRange,
} from "./validation";

/** 비동기 gzip 압축 해제에 출력 크기 제한을 적용합니다. */
const decompress = promisify(gunzip);

/** 서버에서 확인한 실제 로그 파일 정보 */
export interface LogFile {
    filePath: string;
    name: string;
    key: string;
    process: LogProcess;
    category: LogCategory;
    date: string;
    rotation: number;
    modifiedAt: number;
    compressed: boolean;
}

/** 조회 중 공유하는 파일 및 데이터 처리 제한 */
export interface ScanBudget {
    remainingBytes: number;
    remainingLines: number;
    deadline: number;
    partial: boolean;
    scannedFiles: number;
}

/** 로그 디렉터리 내부에서 반환된 파일의 바이트 범위 */
interface FileContent {
    buffer: Buffer;
    offset: number;
}

/**
 * 파일이나 폴더가 이미 삭제된 경우를 확인합니다.
 * 파일 순환 및 보관 기간 만료 중의 정상적인 삭제와
 * 그 외 읽기 오류를 구분합니다.
 */
function isMissing(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "ENOENT"
    );
}

/**
 * 로그 파일 목록 확인
 *
 * - 프로세스 및 카테고리는 고정된 선택값으로만 구성
 * - UTC 파일명, 순환 번호 및 gzip 확장자 검증
 * - 심볼릭 링크 및 임의 파일 제외
 * - 압축 중 원본과 압축 파일이 동시에 존재하면 원본만 사용
 */
export async function findLogFiles(
    root: string,
    query: LogQuery,
    budget: ScanBudget
): Promise<LogFile[]> {
    const dates = getLogDateRange(query.date).utcDates;

    const processes = query.process === "all"
        ? LOG_PROCESSES
        : [query.process];

    const categories = query.category === "all"
        ? LOG_CATEGORIES
        : [query.category];

    const files = new Map<string, LogFile>();

    let rootPath: string;

    try {
        rootPath = await realpath(root);
    } catch (error) {
        budget.partial = !isMissing(error);

        return [];
    }

    for (const processName of processes) {
        const processPath = path.join(rootPath, processName);

        try {
            if (!(await lstat(processPath)).isDirectory()) {
                budget.partial = true;

                continue;
            }
        } catch (error) {
            if (!isMissing(error)) {
                budget.partial = true;
            }

            continue;
        }

        for (const category of categories) {
            const directory = path.join(processPath, category);

            try {
                if (!(await lstat(directory)).isDirectory()) {
                    budget.partial = true;

                    continue;
                }

                // 로그 루트 외부로 연결되는 경로는 읽지 않습니다.
                if (await realpath(directory) !== directory) {
                    budget.partial = true;

                    continue;
                }

                const directoryHandle = await opendir(directory);

                const pattern = new RegExp(
                    "^" + category +
                    "-(\\d{4}-\\d{2}-\\d{2})\\.jsonl" +
                    "(?:\\.(\\d{1,9}))?(\\.gz)?$"
                );

                let inspected = 0;

                for await (const entry of directoryHandle) {
                    inspected++;

                    // 오래된 파일이 비정상적으로 많아도 탐색을 제한합니다.
                    if (
                        inspected > 4096 ||
                        Date.now() >= budget.deadline
                    ) {
                        budget.partial = true;

                        break;
                    }

                    if (!entry.isFile()) {
                        continue;
                    }

                    const match = pattern.exec(entry.name);

                    if (!match || !dates.includes(match[1])) {
                        continue;
                    }

                    const filePath = path.join(
                        directory,
                        entry.name
                    );

                    const stat = await lstat(filePath).catch(
                        () => null
                    );

                    if (!stat) {
                        budget.partial = true;

                        continue;
                    }

                    if (!stat.isFile()) {
                        continue;
                    }

                    const compressed = Boolean(match[3]);

                    const name = compressed
                        ? entry.name.slice(0, -3)
                        : entry.name;

                    const key = [
                        processName,
                        category,
                        name,
                    ].join("/");

                    const previous = files.get(key);

                    if (previous && compressed) {
                        continue;
                    }

                    // 메모리에 보관하는 파일 후보도 제한합니다.
                    if (
                        !previous &&
                        files.size >= LOG_VIEWER_LIMITS.MAX_FILES * 4
                    ) {
                        budget.partial = true;

                        continue;
                    }

                    files.set(key, {
                        filePath,
                        name,
                        key,
                        process: processName,
                        category,
                        date: match[1],
                        rotation: Number(match[2] ?? 0),
                        modifiedAt: stat.mtimeMs,
                        compressed,
                    });
                }
            } catch (error) {
                if (!isMissing(error)) {
                    budget.partial = true;
                }
            }
        }
    }

    const orderedFiles = Array.from(files.values()).sort(
        (a, b) =>
            b.date.localeCompare(a.date) ||
            b.modifiedAt - a.modifiedAt ||
            b.rotation - a.rotation ||
            a.key.localeCompare(b.key)
    );

    if (orderedFiles.length > LOG_VIEWER_LIMITS.MAX_FILES) {
        budget.partial = true;
    }

    return orderedFiles.slice(
        0,
        LOG_VIEWER_LIMITS.MAX_FILES
    );
}

/**
 * 지정된 위치에서 제한된 바이트만 읽습니다.
 *
 * 동시 로그 추가로 인해 입력 버퍼의 크기가 증가하지 않도록
 * 파일을 열었을 때 확인한 크기만 읽습니다.
 */
async function readBoundedFile(
    file: LogFile,
    limit: number
): Promise<FileContent | null> {
    const before = await lstat(file.filePath);

    if (
        !before.isFile() ||
        await realpath(file.filePath) !== file.filePath
    ) {
        return null;
    }

    const handle = await open(
        file.filePath,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
    );

    try {
        const stat = await handle.stat();

        if (
            !stat.isFile() ||
            stat.ino !== before.ino ||
            stat.dev !== before.dev
        ) {
            return null;
        }

        // 압축 파일은 중간부터 읽으면 해제할 수 없으므로 제외합니다.
        if (file.compressed && stat.size > limit) {
            return null;
        }

        const length = Math.min(stat.size, limit);
        const offset = stat.size - length;

        const buffer = Buffer.alloc(length);

        let position = 0;

        while (position < length) {
            const result = await handle.read(
                buffer,
                position,
                length - position,
                offset + position
            );

            if (result.bytesRead === 0) {
                break;
            }

            position += result.bytesRead;
        }

        if (position !== length) {
            return null;
        }

        return {
            buffer,
            offset,
        };
    } finally {
        await handle.close();
    }
}

/**
 * 일반 파일은 최신 영역부터 조회하고, gzip은 제한된 크기로 해제합니다.
 *
 * 읽기 및 압축 해제 실패가 다른 파일 조회를 방해하지 않도록
 * 일부 결과임을 기록하고 다음 파일로 넘어갑니다.
 */
export async function readLogFile(
    file: LogFile,
    budget: ScanBudget
): Promise<FileContent | null> {
    const limit = Math.min(
        budget.remainingBytes,
        LOG_VIEWER_LIMITS.MAX_FILE_BYTES
    );

    if (
        limit <= 0 ||
        Date.now() >= budget.deadline
    ) {
        budget.partial = true;

        return null;
    }

    let accounted = false;

    try {
        const content = await readBoundedFile(
            file,
            limit
        );

        if (!content) {
            budget.partial = true;

            // 실패한 읽기에도 자원 사용량을 보수적으로 차감합니다.
            budget.remainingBytes -= limit;

            return null;
        }

        budget.scannedFiles++;

        // 압축된 입력과 해제된 출력의 총량을 모두 제한합니다.
        budget.remainingBytes -= content.buffer.length;
        accounted = true;

        if (file.compressed) {
            const outputLimit = Math.min(
                budget.remainingBytes,
                LOG_VIEWER_LIMITS.MAX_FILE_BYTES
            );

            if (outputLimit <= 0) {
                budget.partial = true;

                return null;
            }

            let buffer: Buffer;

            try {
                buffer = await decompress(
                    content.buffer,
                    {
                        maxOutputLength: outputLimit,
                    }
                );
            } catch (error) {
                // 해제 실패도 최대 출력 제한까지 사용한 것으로 간주합니다.
                budget.remainingBytes -= outputLimit;

                throw error;
            }

            budget.remainingBytes -= buffer.length;

            return {
                buffer,
                offset: 0,
            };
        }

        if (content.offset > 0) {
            budget.partial = true;
        }

        return content;
    } catch {
        budget.partial = true;

        if (!accounted) {
            budget.remainingBytes -= limit;
        }

        return null;
    }
}
