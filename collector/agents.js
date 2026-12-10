import './public/fmt.js';
import './public/agents.js';

export const Agents = globalThis.PuddleAgents;
export const { agent, client, canonicalClient, isRun, planAgents, planLabel, planTool } = Agents;
