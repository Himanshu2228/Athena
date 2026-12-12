# Build and Setup Guide

## Prerequisites
- **Node.js**: v22+ (tested on v26.14.0)
- **npm**: v10+ (tested on v11.21.3)
- **Ollama** (optional, for local AI inference): `ollama serve`

## Recommended Build Order
1. **Install `Athena.IDE` dependencies** (provides `@types/node` and `typescript`):
   ```powershell
   cd Athena.IDE
   npm install
   ```
2. **Build `Athena.MCP`** (must be compiled before `athena-chat` loads `Athena.MCP/out/mcpClient.js`):
   ```powershell
   cd ..\Athena.MCP
   npm run build
   npm test
   ```
3. **Build `Athena.IDE/extensions/athena-chat`**:
   ```powershell
   cd ..\Athena.IDE\extensions\athena-chat
   npm run compile
   ```
4. **Build `Athena.Air` and `Athena.Connector`**:
   ```powershell
   cd ..\..\..\Athena.Air
   npm run compile
   cd ..\Athena.Connector
   npm run compile
   ```

## Running Automated Tests
```powershell
cd Athena.MCP
npm test

cd ..
node --test --experimental-strip-types Athena.IDE\extensions\athena-chat\test\athenaCore.test.ts
```
