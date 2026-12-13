import { describe, expect, it } from 'vitest';
import { buildVocabularyPrompt, correctGlossaryTerms } from './glossary';
import { applyItn, type ItnOptions } from './itn';

function expectIdempotent(input: string, expected: string, options: ItnOptions = {}): void {
  const first = applyItn(input, options);
  expect(first.text).toBe(expected);
  const second = applyItn(first.text, options);
  expect(second.text).toBe(first.text);
  expect(second.changes).toEqual([]);
}

describe('itn.ts per-rule tests', () => {
  it('collapses spelled acronyms only in technical domains', () => {
    expectIdempotent('Check M P P T two', 'Check MPPT 2', { domain: 'solar' });
    expectIdempotent('Six hundred fifty volts D C', '650 V DC', { domain: 'electrical' });
    expectIdempotent('M P P T and B E S S', 'M P P T and B E S S', { domain: 'general' });
  });

  it('formats equipment identifiers while keeping leading zeros', () => {
    expectIdempotent('I am at site P V one zero two four', 'I am at site PV-1024');
    expectIdempotent('Battery B E S S zero seven', 'Battery BESS-07');
    expectIdempotent('Site S Y zero zero six', 'Site SY-006');
    expectIdempotent('Label S G one one zero C X', 'Label SG110CX');
  });

  it('formats code-context digit runs with leading zeros preserved', () => {
    expectIdempotent('The display shows alarm zero three nine.', 'The display shows alarm 039.');
    expectIdempotent('Ticket #zero zero four two', 'Ticket #0042');
    expectIdempotent('Fault zero zero seven cleared', 'Fault 007 cleared');
  });

  it('converts spoken numbers, decimals, and negative values', () => {
    expectIdempotent('six hundred and fifty', '650');
    expectIdempotent('minus two point five', '-2.5');
    expectIdempotent('one hundred twenty-five point four', '125.4');
    expectIdempotent('zero point nine eight', '0.98');
    expectIdempotent('twelve thousand five hundred', '12500');
  });

  it('converts unit phrases to symbols', () => {
    expectIdempotent('one hundred twenty-five point four kilowatt-hours', '125.4 kWh');
    expectIdempotent('minus two point five kilowatts', '-2.5 kW');
    expectIdempotent('eighty-five percent', '85%');
    expectIdempotent('five point two megawatts peak', '5.2 MWp');
    expectIdempotent('zero point five amperes', '0.5 A');
  });

  it('converts clock times after at/by context', () => {
    expectIdempotent('Inverter three stopped at ten thirty this morning.', 'Inverter 3 stopped at 10:30 this morning.');
    expectIdempotent('Inspect by nine fifteen A M', 'Inspect by 9:15 AM');
    expectIdempotent('Check at eight oh five P M', 'Check at 8:05 PM');
  });

  it('records changes[] for every modification', () => {
    const res = applyItn('On M P P T two, alarm zero three nine reads minus two point five kilowatts.');
    expect(res.text).toBe('On MPPT 2, alarm 039 reads -2.5 kW.');
    expect(res.changes.length).toBeGreaterThanOrEqual(4);
    expect(res.changes.some((c) => c.rule === 'spelled_acronym')).toBe(true);
    expect(res.changes.some((c) => c.rule === 'code_digits')).toBe(true);
    expect(res.changes.some((c) => c.rule === 'negative_number')).toBe(true);
    expect(res.changes.some((c) => c.rule === 'unit_symbol')).toBe(true);
  });
});

describe('glossary.ts prompt and gated correction', () => {
  it('builds a vocabulary prompt without numbers for technical domains only', () => {
    const prompt = buildVocabularyPrompt('solar');
    expect(prompt).toContain('inverter');
    expect(prompt).toContain('MPPT');
    expect(prompt).not.toMatch(/\d/);
    expect(buildVocabularyPrompt('general')).toBe('');

    const customPrompt = buildVocabularyPrompt('solar', [
      { term: 'pyranometer', definition: 'Irradiance sensor' },
    ]);
    expect(customPrompt).toBe('pyranometer');

    const customItn = applyItn('Check pyranometar reading.', {
      domain: 'solar',
      glossaryEntries: [{ term: 'pyranometer', definition: 'Irradiance sensor' }],
    });
    expect(customItn.text).toBe('Check pyranometer reading.');
    expect(customItn.changes[0].rule).toBe('glossary_correction');
  });

  it('corrects close technical misspellings without touching ordinary words', () => {
    const fixed = correctGlossaryTerms('The invarter shows high iradiance and insulaton fault.', {
      domain: 'solar',
    });
    expect(fixed.text).toBe('The inverter shows high irradiance and insulation fault.');
    expect(fixed.changes.length).toBe(3);

    const safe = correctGlossaryTerms(
      'We are sharing boiling water with a strong inverted cable and multiple inverters.',
      { domain: 'solar' }
    );
    expect(safe.text).toBe(
      'We are sharing boiling water with a strong inverted cable and multiple inverters.'
    );
    expect(safe.changes).toEqual([]);
  });
});

describe('itn.ts negative tests and 28 unseen examples', () => {
  it('leaves negative/ordinary cases completely unchanged', () => {
    const unchanged: Array<[string, ItnOptions?]> = [
      ['The string on my bag is damaged. I need a new one before tomorrow.', { domain: 'general' }],
      ['She packed a string bag for the trip to Goa.', { domain: 'general' }],
      ['Do not restart until a qualified technician clears the fault.', { domain: 'electrical' }],
      ['I need a new one before tomorrow.', { domain: 'solar' }],
      ['A power point slide showed a small percent increase.', { domain: 'solar' }],
      ['We measured voltage in volts and current in amperes.', { domain: 'electrical' }],
      ['PV-1024 stopped at 10:30 with alarm 039 at 650 V DC and -2.5 kW.', { domain: 'solar' }],
      ['Wait by the main gate before going inside.', { domain: 'service' }],
      ['We saw a strong inverted shadow while sharing lunch.', { domain: 'solar' }],
      ['Oh, I think that is fine.', { domain: 'general' }],
    ];

    for (const [text, opts] of unchanged) {
      const res = applyItn(text, opts);
      expect(res.text).toBe(text);
      expect(res.changes).toEqual([]);
    }
  });

  it('handles 18 additional unseen technical and mixed examples idempotently', () => {
    const cases: Array<[string, string, ItnOptions?]> = [
      ['Inverter one output is one kilowatt.', 'Inverter 1 output is 1 kW.'],
      ['String one reads two hundred thirty volts A C.', 'String 1 reads 230 V AC.'],
      ['Battery I N V zero zero nine charging at five kilowatts.', 'Battery INV-009 charging at 5 kW.'],
      ['Grid export dropped by fifteen percent, not fifty percent.', 'Grid export dropped by 15%, not 50%.'],
      ['Frequency is fifty hertz on B E S S zero two.', 'Frequency is 50 Hz on BESS-02.'],
      ['Leakage current is two hundred fifty milliamperes.', 'Leakage current is 250 mA.'],
      ['Offset is minus zero point five percent.', 'Offset is -0.5%.'],
      ['Rated capacity is three point five megawatt-hours.', 'Rated capacity is 3.5 MWh.'],
      ['Array is one hundred kilowatts peak.', 'Array is 100 kWp.'],
      ['Error zero zero four five at seven thirty P M.', 'Error 0045 at 7:30 PM.'],
      ['Code zero eight cleared at twelve o\'clock.', 'Code 08 cleared at 12:00.'],
      ['Wait at platform three for twenty minutes.', 'Wait at platform 3 for 20 minutes.', { domain: 'general' }],
      ['Check by six o\'clock A M.', 'Check by 6:00 AM.'],
      ['The curtailmant reduced generation by twenty percent.', 'The curtailment reduced generation by 20%.'],
      ['Mild deratting on row four.', 'Mild derating on row 4.'],
      ['Platform three, not platform thirteen, in twenty minutes.', 'Platform 3, not platform 13, in 20 minutes.', { domain: 'general' }],
      ['Meter reads minus twelve point seven five kilowatts.', 'Meter reads -12.75 kW.'],
      ['Check T R zero one zero two A before noon.', 'Check TR0102A before noon.'],
    ];

    for (const [input, expected, opts] of cases) {
      expectIdempotent(input, expected, opts);
    }
  });
});
