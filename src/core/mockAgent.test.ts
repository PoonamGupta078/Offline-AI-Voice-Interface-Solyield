import { describe, expect, it } from 'vitest';
import { MockAgent } from './mockAgent';

describe('MockAgent', () => {
  it('runs deterministic two-turn scenarios for M01, M02, and M03', async () => {
    const agent = new MockAgent();

    const m01t1 = await agent.sendMessage({
      sessionId: 'M01-1',
      message: 'What was yesterday generation?',
    });
    expect(m01t1.response).toContain('PV-1024');
    expect(m01t1.response).toContain('125.4 kWh');

    const m01t2 = await agent.sendMessage({
      sessionId: 'M01-1',
      message: 'What was expected?',
    });
    expect(m01t2.response).toContain('140 kWh');

    const m02t1 = await agent.sendMessage({
      sessionId: 'M02-1',
      message: 'What alarm is displayed?',
    });
    expect(m02t1.response).toContain('alarm 039');

    const m02t2 = await agent.sendMessage({
      sessionId: 'M02-1',
      message: 'Should I restart it?',
    });
    expect(m02t2.response).toContain('Do not restart');

    const m03t1 = await agent.sendMessage({
      sessionId: 'M03-1',
      message: 'What is battery SOC?',
    });
    expect(m03t1.response).toContain('BESS-07');
    expect(m03t1.response).toContain('85% SOC');

    const m03t2 = await agent.sendMessage({
      sessionId: 'M03-1',
      message: 'What is grid meter reading?',
    });
    expect(m03t2.response).toContain('-2.5 kW');
  });

  it('tracks independent sessions, resets cleanly, and rejects blank messages', async () => {
    const agent = new MockAgent();
    await agent.sendMessage({ sessionId: 'M01-a', message: 'Turn 1' });
    const other = await agent.sendMessage({ sessionId: 'M01-b', message: 'Turn 1' });
    expect(other.response).toContain('PV-1024');

    agent.resetSession('M01-a');
    const restarted = await agent.sendMessage({ sessionId: 'M01-a', message: 'Turn 1 again' });
    expect(restarted.response).toContain('PV-1024');

    await expect(agent.sendMessage({ sessionId: 'M01-a', message: '   ' })).rejects.toThrow();
  });
});
