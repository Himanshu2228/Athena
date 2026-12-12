export interface McpServerConfig {
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    cwd?: string;
    url?: string;
    headers?: Record<string, string>;
    disabled?: boolean;
}
export type McpSecretResolver = (secretName: string) => Promise<string | undefined> | string | undefined;
export interface McpClient {
    readonly serverName: string;
    connect(): Promise<McpToolDef[]>;
    callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
    dispose(): void;
}
export interface McpConfigFile {
    mcpServers: Record<string, McpServerConfig>;
}
export interface McpToolDef {
    serverName: string;
    name: string;
    namespacedName: string;
    description: string;
    inputSchema: Record<string, unknown>;
}
export interface McpServerStatus {
    name: string;
    command: string;
    args: string[];
    cwd?: string;
    url?: string;
    disabled: boolean;
    status: 'connected' | 'error' | 'disabled';
    error?: string;
    tools: McpToolDef[];
}
export declare function getAthenaMcpRoot(): string;
export declare function getDefaultMcpConfigPath(): string;
export declare function getAntigravityMcpConfigPath(homeDir?: string): string;
export declare function parseMcpConfigJson(raw: string): McpConfigFile;
export declare function loadMcpConfig(configPath?: string): McpConfigFile;
export declare function saveMcpConfig(configPath: string, config: McpConfigFile): void;
export declare function resolveSecretPlaceholders(raw: string, serverName: string, resolver?: McpSecretResolver, resolvedValues?: Set<string>): Promise<string>;
export declare function resolveMcpCwd(configuredCwd: string | undefined, workspaceDir?: string, serverName?: string): string;
export declare class McpStdioClient {
    readonly serverName: string;
    private readonly config;
    private readonly workspaceDir?;
    private readonly onUnexpectedExit?;
    private child?;
    private nextId;
    private buffer;
    private disposed;
    private readonly pending;
    constructor(serverName: string, config: McpServerConfig, workspaceDir?: string | undefined, onUnexpectedExit?: ((err: Error) => void) | undefined);
    connect(): Promise<McpToolDef[]>;
    callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
    dispose(): void;
    private notify;
    private request;
    private handleLine;
}
export declare class McpHttpClient implements McpClient {
    readonly serverName: string;
    private readonly config;
    private readonly secretResolver?;
    private nextId;
    private sessionId?;
    private resolvedHeaders;
    private readonly resolvedSecrets;
    private readonly inFlight;
    private disposed;
    constructor(serverName: string, config: McpServerConfig, secretResolver?: McpSecretResolver | undefined);
    private redactSecrets;
    private initializeSession;
    connect(): Promise<McpToolDef[]>;
    callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
    dispose(): void;
    private postRpc;
    private extractSseMessage;
    private readSseResponse;
}
export declare class McpManager {
    private readonly clients;
    private readonly statuses;
    private readonly toolIndex;
    private workspaceDir?;
    private lastConfig?;
    private syncPromise?;
    private secretResolver?;
    setSecretResolver(resolver?: McpSecretResolver): void;
    getWorkspaceDir(): string | undefined;
    waitUntilReady(): Promise<void>;
    onWorkspaceChanged(workspaceDir?: string): Promise<McpServerStatus[] | undefined>;
    syncFromConfig(config: McpConfigFile, workspaceDir?: string): Promise<McpServerStatus[]>;
    getStatuses(): McpServerStatus[];
    getToolCount(): number;
    getOpenAIToolsSchema(): Array<{
        type: 'function';
        function: {
            name: string;
            description: string;
            parameters: Record<string, unknown>;
        };
    }>;
    hasTool(namespacedName: string): boolean;
    callTool(namespacedName: string, args: Record<string, unknown>): Promise<string>;
    dispose(): void;
}
