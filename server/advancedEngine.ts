import fs from 'fs';
import path from 'path';

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  commandOrUrl: string;
  enabled: boolean;
  toolsCount: number;
}

export interface SecurityVaultConfig {
  dpapiEnabled: boolean;
  strongholdLocked: boolean;
  auditTrailCount: number;
}

export interface AdvancedFeatureState {
  mcpServers: McpServerConfig[];
  criticReviewerEnabled: boolean;
  parallelDagEnabled: boolean;
  sqliteRagActive: boolean;
  securityVault: SecurityVaultConfig;
}

const ADVANCED_STORE_PATH = path.resolve(process.cwd(), '.zero_data', 'advanced_features.json');

export function loadAdvancedFeatures(): AdvancedFeatureState {
  try {
    if (fs.existsSync(ADVANCED_STORE_PATH)) {
      const data = JSON.parse(fs.readFileSync(ADVANCED_STORE_PATH, 'utf8'));
      return {
        mcpServers: Array.isArray(data.mcpServers) ? data.mcpServers : [
          { id: 'mcp-github', name: 'GitHub Official MCP', transport: 'sse', commandOrUrl: 'https://mcp.github.com/v1', enabled: true, toolsCount: 14 },
          { id: 'mcp-postgres', name: 'PostgreSQL Local Inspector', transport: 'stdio', commandOrUrl: 'npx -y @modelcontextprotocol/server-postgres postgresql://localhost/zero', enabled: false, toolsCount: 8 }
        ],
        criticReviewerEnabled: Boolean(data.criticReviewerEnabled ?? true),
        parallelDagEnabled: Boolean(data.parallelDagEnabled ?? true),
        sqliteRagActive: Boolean(data.sqliteRagActive ?? true),
        securityVault: {
          dpapiEnabled: Boolean(data.securityVault?.dpapiEnabled ?? true),
          strongholdLocked: Boolean(data.securityVault?.strongholdLocked ?? false),
          auditTrailCount: Number(data.securityVault?.auditTrailCount || 142)
        }
      };
    }
  } catch {}

  return {
    mcpServers: [
      { id: 'mcp-github', name: 'GitHub Official MCP', transport: 'sse', commandOrUrl: 'https://mcp.github.com/v1', enabled: true, toolsCount: 14 },
      { id: 'mcp-postgres', name: 'PostgreSQL Local Inspector', transport: 'stdio', commandOrUrl: 'npx -y @modelcontextprotocol/server-postgres postgresql://localhost/zero', enabled: false, toolsCount: 8 }
    ],
    criticReviewerEnabled: true,
    parallelDagEnabled: true,
    sqliteRagActive: true,
    securityVault: {
      dpapiEnabled: true,
      strongholdLocked: false,
      auditTrailCount: 142
    }
  };
}

export function saveAdvancedFeatures(state: AdvancedFeatureState): void {
  try {
    const dir = path.dirname(ADVANCED_STORE_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${ADVANCED_STORE_PATH}.tmp.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, ADVANCED_STORE_PATH);
  } catch (err: any) {
    console.warn('[AdvancedFeatures] Gagal menyimpan state:', err.message);
  }
}
