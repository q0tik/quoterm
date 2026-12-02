// QUOTERM: what a new Claude account starts with in its own .claude.json:
// the person's choices and MCP servers from ~/.claude.json, never the
// account, its tokens or its history. Pure: tested in Node.
//
// The keys follow Orca's claude-profile-state.ts (MIT, Lovecast Inc.; see
// THIRD_PARTY_NOTICES.md), without `apiKeyHelper`: a new account signs in
// with its own subscription, not the first one's key.

const SHARED_KEYS = [
  "installMethod", "autoUpdates", "autoUpdatesProtectedForNative", "theme", "verbose", "preferredNotifChannel",
  "shiftEnterKeyBindingInstalled", "editorMode", "hasUsedBackslashReturn", "autoCompactEnabled", "autoScrollEnabled",
  "showTurnDuration", "externalEditorContext", "showMessageTimestamps", "diffTool", "env", "todoFeatureEnabled",
  "showExpandedTodos", "briefTranscript", "diffSidebarOpen", "messageIdleNotifThresholdMs", "autoConnectIde",
  "autoInstallIdeExtension", "fileCheckpointingEnabled", "terminalProgressBarEnabled", "showStatusInTerminalTab",
  "taskCompleteNotifEnabled", "inputNeededNotifEnabled", "agentPushNotifEnabled", "respectGitignore",
  "claudeInChromeDefaultEnabled", "hasCompletedClaudeInChromeOnboarding", "lspRecommendationDisabled",
  "lspRecommendationNeverPlugins", "copyFullResponse", "copyOnSelect", "leftArrowOpensAgents", "defaultToAgentsView",
  "prStatusFooterEnabled", "remoteControlAtStartup", "autoUploadSessions", "autoAddRemoteControlDaemonWorker",
  "remoteDialogSeen", "workflowSizeGuideline", "favoritePlugins", "preferTmuxOverIterm2", "codeReviewLastEffort",
  "codeReviewLastMaxFindings", "bypassPermissionsModeAccepted", "mcpServers",
];
// Per project: its MCP servers, allowed tools and trust.
const SHARED_PROJECT_KEYS = [
  "allowedTools", "mcpContextUris", "mcpServers", "enabledMcpjsonServers", "disabledMcpjsonServers",
  "hasClaudeMdExternalIncludesApproved", "hasTrustDialogAccepted",
];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const picked = (source, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]));

/** The new account's .claude.json text from ~/.claude.json's, or null when there is nothing to share. */
export function sharedClaudeConfig(fileText) {
  let source;
  try {
    source = JSON.parse(fileText ?? "null");
  } catch {
    return null;
  }
  if (!isObject(source)) return null;
  const out = picked(source, SHARED_KEYS);
  const projects = {};
  for (const [path, entry] of Object.entries(isObject(source.projects) ? source.projects : {})) {
    const kept = isObject(entry) ? picked(entry, SHARED_PROJECT_KEYS) : {};
    if (Object.keys(kept).length > 0) projects[path] = kept;
  }
  if (Object.keys(projects).length > 0) out.projects = projects;
  if (source.hasCompletedOnboarding === true) out.hasCompletedOnboarding = true;
  return Object.keys(out).length > 0 ? `${JSON.stringify(out, null, 2)}\n` : null;
}
