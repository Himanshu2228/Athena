export interface McpServerConfig {
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    disabled?: boolean;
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
export declare class McpStdioClient {
    readonly serverName: string;
    private readonly config;
    private child?;
    private nextId;
    private buffer;
    private readonly pending;
    constructor(serverName: string, config: McpServerConfig);
    connect(): Promise<McpToolDef[]>;
    callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
    dispose(): void;
    private notify;
    private request;
    private handleLine;
}
export declare class McpManager {
    private readonly clients;
    private readonly statuses;
    private readonly toolIndex;
    syncFromConfig(config: McpConfigFile): Promise<McpServerStatus[]>;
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
