export interface Phonemizer {
  readonly id: string;
  readonly license: string;
  readonly isCopyleftRisk: boolean;
  phonemize(text: string, lang?: 'en-us' | 'en-gb'): Promise<string>;
}
