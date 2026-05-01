import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as fs from "fs";
import * as path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "fatura");

function resolveSafePath(relativePath: string): string {
    const resolved = path.resolve(REPO_ROOT, relativePath);
    if (!resolved.startsWith(REPO_ROOT)) {
        throw new Error("Repo dışına çıkılamaz");
    }
    return resolved;
}

function collectTsFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            files.push(...collectTsFiles(full));
        } else if (entry.name.endsWith(".ts")) {
            files.push(full);
        }
    }
    return files;
}

const server = new McpServer({ name: "fatura-mcp", version: "1.0.0" });

server.registerTool(
    "read_file",
    {
        description:
            "fatura kaynak kodundan bir dosyayı okur. Örnek: src/client.ts, src/types/invoice.types.ts, tests/unit/client.invoice.test.ts",
        inputSchema: {
            path: z
                .string()
                .describe("Repo kökünden göreli yol (ör: src/client.ts)"),
        },
    },
    async ({ path: filePath }) => {
        const resolved = resolveSafePath(filePath);
        const content = fs.readFileSync(resolved, "utf-8");
        return { content: [{ type: "text" as const, text: content }] };
    }
);

server.registerTool(
    "search_source",
    {
        description:
            "fatura kaynak kodunda metin veya sembol arar. Method, tip veya string aramak için kullanılır.",
        inputSchema: {
            query: z.string().describe("Aranacak metin veya sembol"),
            directory: z
                .string()
                .optional()
                .describe(
                    "Arama yapılacak dizin, repo kökünden göreli (varsayılan: src). tests/ de aranabilir."
                ),
        },
    },
    async ({ query, directory }) => {
        const dir = resolveSafePath(directory ?? "src");
        try {
            const { stdout } = await execFileAsync(
                "grep",
                ["-rn", "--include=*.ts", query, dir],
                { encoding: "utf-8" }
            );
            const result = stdout
                .split("\n")
                .map((line) => line.replace(REPO_ROOT + "/", ""))
                .join("\n");
            return {
                content: [{ type: "text" as const, text: result || "Sonuç bulunamadı" }],
            };
        } catch {
            return { content: [{ type: "text" as const, text: "Sonuç bulunamadı" }] };
        }
    }
);

server.registerTool(
    "list_files",
    {
        description:
            "fatura reposundaki TypeScript dosyalarını listeler. Hangi dosyaların mevcut olduğunu keşfetmek için kullanılır.",
        inputSchema: {
            directory: z
                .string()
                .optional()
                .describe(
                    "Listelenecek dizin, repo kökünden göreli (varsayılan: src)"
                ),
        },
    },
    async ({ directory }) => {
        const dir = resolveSafePath(directory ?? "src");
        const files = collectTsFiles(dir);
        const relative = files.map((f) => f.replace(REPO_ROOT + "/", ""));
        return {
            content: [{ type: "text" as const, text: relative.join("\n") }],
        };
    }
);

const transport = new StdioServerTransport();
await server.connect(transport);
