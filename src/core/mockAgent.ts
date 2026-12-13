import rawScenarios from '../../data/mock_agent/scenarios.json';
import type { AgentAdapter, Domain } from './types';

export interface ScenarioTurn {
  user_example: string;
  response: string;
}

export interface MockScenario {
  id: string;
  domain: Domain;
  turns: ScenarioTurn[];
}

const SCENARIOS = rawScenarios as MockScenario[];

function findScenarioByPrefix(sessionId: string): MockScenario | undefined {
  const upper = sessionId.toUpperCase();
  return SCENARIOS.find(
    (s) => upper === s.id.toUpperCase() || upper.startsWith(`${s.id.toUpperCase()}-`) || upper.startsWith(`${s.id.toUpperCase()}:`)
  );
}

function inferScenarioFromMessage(message: string): MockScenario {
  const lower = message.toLowerCase();
  if (lower.includes('alarm') || lower.includes('restart') || lower.includes('fault')) {
    return SCENARIOS.find((s) => s.id === 'M02') ?? SCENARIOS[0];
  }
  if (lower.includes('battery') || lower.includes('state of charge') || lower.includes('soc') || lower.includes('bess') || lower.includes('grid meter')) {
    return SCENARIOS.find((s) => s.id === 'M03') ?? SCENARIOS[0];
  }
  return SCENARIOS[0];
}

export class MockAgent implements AgentAdapter {
  private sessions = new Map<string, { scenarioId: string; turnIndex: number }>();

  getScenarios(): readonly MockScenario[] {
    return SCENARIOS;
  }

  getSessionState(sessionId: string): { scenarioId: string; turnIndex: number } | undefined {
    return this.sessions.get(sessionId);
  }

  resetSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  async sendMessage(input: {
    sessionId: string;
    message: string;
  }): Promise<{ response: string; sessionId: string }> {
    const { sessionId, message } = input;
    const trimmed = message.trim();
    if (!trimmed) {
      throw new Error('Cannot send an empty message to the agent.');
    }

    let state = this.sessions.get(sessionId);
    if (!state) {
      const matched = findScenarioByPrefix(sessionId) ?? inferScenarioFromMessage(trimmed);
      state = { scenarioId: matched.id, turnIndex: 0 };
      this.sessions.set(sessionId, state);
    }

    const scenario = SCENARIOS.find((s) => s.id === state.scenarioId) ?? SCENARIOS[0];
    if (state.turnIndex >= scenario.turns.length) {
      return {
        sessionId,
        response: `Scenario ${scenario.id} is complete. Reset the session to run it again.`,
      };
    }

    const turn = scenario.turns[state.turnIndex];
    state.turnIndex += 1;

    return {
      sessionId,
      response: turn.response,
    };
  }
}
