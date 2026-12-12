/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Athena.IDE. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { McpServerConfig } from './modelsPanel.js';

export type IntegrationType = 'mcp-server' | 'agent-skill' | 'design-resource' | 'standalone-tool' | 'registry';

export interface CatalogIntegration {
	id: string;
	name: string;
	description: string;
	type: IntegrationType;
	location: 'local' | 'remote';
	repoUrl: string;
	docsUrl: string;
	authRequirement: string;
	secretName?: string;
	mcpServerName?: string;
	defaultMcpConfig?: McpServerConfig;
	installHint?: string;
}

export const ATHENA_INTEGRATIONS_CATALOG: ReadonlyArray<CatalogIntegration> = [
	{
		id: 'shadcn',
		name: 'shadcn/ui MCP',
		description: 'Discover, search, and install shadcn/ui components and @magicui registry items via components.json.',
		type: 'mcp-server',
		location: 'local',
		repoUrl: 'https://github.com/shadcn-ui/ui',
		docsUrl: 'https://ui.shadcn.com/docs/mcp',
		authRequirement: 'None (uses workspace components.json; @magicui supported via registries)',
		mcpServerName: 'shadcn',
		defaultMcpConfig: { command: 'npx', args: ['-y', 'shadcn@latest', 'mcp'] },
	},
	{
		id: '21st',
		name: '21st.dev Magic MCP',
		description: 'Search and retrieve modern React/Tailwind UI components from 21st.dev.',
		type: 'mcp-server',
		location: 'remote',
		repoUrl: 'https://github.com/serafimcloud/21st',
		docsUrl: 'https://21st.dev/mcp',
		authRequirement: 'API Key (add in Api Keys with Name tag "21st")',
		secretName: '21st',
		mcpServerName: '21st',
		defaultMcpConfig: {
			url: 'https://21st.dev/api/mcp',
			headers: { 'x-api-key': '${secret:21st}' },
		},
	},
	{
		id: 'context7',
		name: 'Context7 MCP',
		description: 'Retrieve up-to-date, version-specific documentation for React, Tailwind, TypeScript, and other libraries.',
		type: 'mcp-server',
		location: 'remote',
		repoUrl: 'https://github.com/upstash/context7',
		docsUrl: 'https://context7.com/docs',
		authRequirement: 'Optional API Key (add "context7" in Api Keys for higher rate limits)',
		secretName: 'context7',
		mcpServerName: 'context7',
		defaultMcpConfig: {
			url: 'https://mcp.context7.com/mcp',
		},
	},
	{
		id: 'github-readonly',
		name: 'GitHub MCP (Read-Only)',
		description: 'Search repositories, read source code, and inspect issues/PRs with write tools disabled.',
		type: 'mcp-server',
		location: 'remote',
		repoUrl: 'https://github.com/github/github-mcp-server',
		docsUrl: 'https://github.com/github/github-mcp-server',
		authRequirement: 'GitHub PAT (add in Api Keys with Name tag "github")',
		secretName: 'github',
		mcpServerName: 'github',
		defaultMcpConfig: {
			url: 'https://api.githubcopilot.com/mcp/readonly',
			headers: {
				Authorization: 'Bearer ${secret:github}',
				'X-MCP-Readonly': 'true',
			},
		},
	},
	{
		id: 'huggingface',
		name: 'Hugging Face MCP',
		description: 'Search Hugging Face models, datasets, Spaces, and model cards (read-only hub discovery).',
		type: 'mcp-server',
		location: 'remote',
		repoUrl: 'https://github.com/huggingface/hf-mcp-server',
		docsUrl: 'https://huggingface.co/mcp',
		authRequirement: 'Optional HF Token (add "huggingface" in Api Keys for private/rate-limited access)',
		secretName: 'huggingface',
		mcpServerName: 'huggingface',
		defaultMcpConfig: {
			url: 'https://huggingface.co/mcp',
		},
	},
	{
		id: 'magicui-registry',
		name: 'Magic UI Registry',
		description: 'Animated UI components via existing shadcn MCP (@magicui namespace in components.json).',
		type: 'registry',
		location: 'remote',
		repoUrl: 'https://github.com/magicuidesign/magicui',
		docsUrl: 'https://magicui.design/docs',
		authRequirement: 'None for public @magicui registry (configured in components.json)',
		installHint: 'Add "@magicui": "https://magicui.design/r/{name}.json" to workspace components.json',
	},
	{
		id: 'taste-skill',
		name: 'Taste Skill (Frontend Design)',
		description: 'Anti-slop frontend design directives: curated typography, shape consistency, and asymmetric layout guidance.',
		type: 'agent-skill',
		location: 'local',
		repoUrl: 'https://github.com/Leonxlnx/taste-skill',
		docsUrl: 'https://github.com/Leonxlnx/taste-skill',
		authRequirement: 'None (built-in skill rules)',
	},
	{
		id: 'vercel-agent-skills',
		name: 'Vercel Agent Skills',
		description: 'Discover and load reusable SKILL.md instructions from workspace/global .agents/skills via npx skills.',
		type: 'agent-skill',
		location: 'local',
		repoUrl: 'https://github.com/vercel-labs/agent-skills',
		docsUrl: 'https://skills.sh',
		authRequirement: 'None (discovers local SKILL.md; installs via npx skills add)',
		installHint: 'npx skills add vercel-labs/agent-skills --skill <name>',
	},
	{
		id: 'awesome-design-md',
		name: 'Awesome DESIGN.md',
		description: 'Reads workspace DESIGN.md and curated brand design system references into Design Intelligence.',
		type: 'design-resource',
		location: 'local',
		repoUrl: 'https://github.com/VoltAgent/awesome-design-md',
		docsUrl: 'https://github.com/VoltAgent/awesome-design-md',
		authRequirement: 'None (markdown design system specs)',
	},
	{
		id: 'screenshot-to-code',
		name: 'Screenshot to Code',
		description: 'External Python/FastAPI + React app for screenshot/video-to-code; Athena natively supports local image input via Ollama vision.',
		type: 'standalone-tool',
		location: 'local',
		repoUrl: 'https://github.com/abi/screenshot-to-code',
		docsUrl: 'https://github.com/abi/screenshot-to-code',
		authRequirement: 'External service requires OpenAI/Anthropic/Gemini API keys; Athena image drop is local-first.',
	},
];

